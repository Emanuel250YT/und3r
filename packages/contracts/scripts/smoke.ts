/**
 * Testnet smoke run of the pool, through the built package (`dist/`, as the
 * API consumes it):
 *
 *   npm run build -w @und3r/contracts && node scripts/smoke.ts
 *
 * Friendbot funds a throwaway admin, which creates every other account
 * (issuer, treasury, 50 entrants, an outsider) and a self-issued test "USDC"
 * with its Stellar Asset Contract. Then it deploys a pool and runs:
 *
 * - refusals of `create` (size, fee, deadline, a used id);
 * - tournament 2 (100 slots, $10, a deadline): three entries, the deadline
 *   passes, an outsider cancels it and every entry is refunded;
 * - tournament 1 (50 slots, $1): entries, the per-account cap and other
 *   refusals, filling it, settling it (exactly 10% to the treasury) and every
 *   winner claiming with a proof built here.
 *
 * The throwaway secrets are written to `UND3R_SMOKE_KEYS` (default: the OS
 * temp directory), never to the repository. `STELLAR_RPC_URL` overrides the
 * public testnet RPC.
 */
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  rpc,
  scValToNative,
  type xdr,
} from '@stellar/stellar-sdk';
import {
  POOL_WASM_HASH,
  buildPayoutTree,
  decodeConfig,
  decodeTournament,
  deployAssetContract,
  deployPool,
  poolErrorFrom,
  poolOps,
  rpcFor,
  simulateView,
  submitOps,
  verifyPayoutProof,
  type PoolTournament,
} from '@und3r/contracts';

const RPC_URL = process.env.STELLAR_RPC_URL ?? 'https://soroban-testnet.stellar.org';
const PASSPHRASE = Networks.TESTNET;
const UNIT = 10_000_000n;
const ENTRANTS = 50;
/** Accounts per trustline transaction: the source and at most 19 more signatures. */
const BATCH = 18;
/** Parallel transactions (each from its own source account). */
const PARALLEL = 10;

const hashes: Record<string, string> = {};
const log = (message: string) => console.log(`[smoke] ${message}`);
const usdc = (stroops: bigint) =>
  `${stroops / UNIT}.${(stroops % UNIT).toString().padStart(7, '0')}`;

function check(ok: boolean, message: string): void {
  if (!ok) throw new Error(`check failed: ${message}`);
  log(`ok: ${message}`);
}

async function inBatches<T>(items: T[], size: number, run: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(run));
  }
}

async function main(): Promise<void> {
  const server = await rpcFor(RPC_URL, PASSPHRASE);
  const admin = Keypair.random();
  const issuer = Keypair.random();
  const treasury = Keypair.random();
  const outsider = Keypair.random();
  const entrants = Array.from({ length: ENTRANTS }, () => Keypair.random());
  const keysFile = process.env.UND3R_SMOKE_KEYS ?? join(tmpdir(), `und3r-smoke-${Date.now()}.json`);
  writeFileSync(
    keysFile,
    JSON.stringify(
      {
        admin: admin.secret(),
        issuer: issuer.secret(),
        treasury: treasury.secret(),
        outsider: outsider.secret(),
        entrants: entrants.map((k) => k.secret()),
      },
      null,
      2,
    ),
  );
  log(`throwaway keys in ${keysFile}`);

  // --- accounts and the test USDC ---------------------------------------------------
  await server.fundAddress(admin.publicKey());
  log(`admin ${admin.publicKey()} funded by friendbot`);
  const others = [issuer, treasury, outsider, ...entrants];
  const created = await submitOps(
    server,
    PASSPHRASE,
    admin,
    others.map((k) =>
      Operation.createAccount({ destination: k.publicKey(), startingBalance: '5' }),
    ),
  );
  hashes.createAccounts = created.hash;
  log(`${others.length} accounts created (${created.hash})`);

  const asset = new Asset('USDC', issuer.publicKey());
  const holders = [treasury, outsider, ...entrants];
  for (let i = 0; i < holders.length; i += BATCH) {
    const batch = holders.slice(i, i + BATCH);
    const ops = batch.flatMap((k) => {
      const trust = Operation.changeTrust({ asset, source: k.publicKey() });
      // entrants get 20 USDC; the treasury and the outsider none
      const funded = entrants.includes(k);
      return funded
        ? [trust, Operation.payment({ destination: k.publicKey(), asset, amount: '20' })]
        : [trust];
    });
    const sent = await submitOps(server, PASSPHRASE, issuer, ops, batch);
    hashes[`trustlines${i / BATCH + 1}`] = sent.hash;
  }
  log(`trustlines for ${holders.length} accounts, 20 USDC to each entrant`);

  const token = await deployAssetContract(server, PASSPHRASE, admin, asset);
  log(`test USDC SAC ${token}`);

  // --- the pool -------------------------------------------------------------------------
  const pool = await deployPool(server, PASSPHRASE, admin, {
    admin: admin.publicKey(),
    token,
    treasury: treasury.publicKey(),
  });
  log(`pool ${pool.contractId} (wasm ${pool.wasmHash}, ledger ${pool.ledger})`);
  check(pool.wasmHash === POOL_WASM_HASH, 'the pool runs the committed wasm');
  const config = decodeConfig(
    await simulateView(server, PASSPHRASE, poolOps.config(pool.contractId)),
  );
  check(
    config.admin === admin.publicKey() &&
      config.token === token &&
      config.treasury === treasury.publicKey() &&
      config.decimals === 7,
    'config: admin, token, treasury, 7 decimals',
  );

  const c = pool.contractId;
  const view = async (id: bigint): Promise<PoolTournament> =>
    decodeTournament(await simulateView(server, PASSPHRASE, poolOps.tournament(c, { id })));
  const balance = async (who: string): Promise<bigint> => {
    const op = Operation.invokeContractFunction({
      contract: token,
      function: 'balance',
      args: [new Address(who).toScVal()],
    });
    return BigInt(scValToNative(await simulateView(server, PASSPHRASE, op)) as bigint);
  };
  const send = async (label: string, source: Keypair, op: xdr.Operation) => {
    const sent = await submitOps(server, PASSPHRASE, source, [op]);
    hashes[label] = sent.hash;
    return sent;
  };
  const refused = async (label: string, op: xdr.Operation, source: string, expected: string) => {
    try {
      await simulateView(server, PASSPHRASE, op, source);
    } catch (err) {
      const got = poolErrorFrom(err);
      if (got?.name !== expected) {
        throw new Error(`${label}: expected ${expected}, got ${got?.name ?? 'no contract error'}`, {
          cause: err,
        });
      }
      log(`refused as expected: ${label} -> ${got.name} (#${got.code})`);
      return;
    }
    throw new Error(`${label}: expected ${expected}, the call went through`);
  };

  // --- create ---------------------------------------------------------------------------
  const A = 1n;
  const B = 2n;
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 150);
  await send(
    'createA',
    admin,
    poolOps.create(c, { id: A, slots: 50, entryFee: UNIT, deadline: 0n }),
  );
  await send(
    'createB',
    admin,
    poolOps.create(c, { id: B, slots: 100, entryFee: 10n * UNIT, deadline }),
  );
  log(`tournament 1: 50 slots, $1; tournament 2: 100 slots, $10, deadline ${deadline}`);
  const adminKey = admin.publicKey();
  const fee = (n: bigint) => n * UNIT;
  await refused(
    'create 49 slots',
    poolOps.create(c, { id: 3n, slots: 49, entryFee: UNIT, deadline: 0n }),
    adminKey,
    'InvalidSlots',
  );
  await refused(
    'create a $2 fee',
    poolOps.create(c, { id: 3n, slots: 50, entryFee: fee(2n), deadline: 0n }),
    adminKey,
    'InvalidFee',
  );
  await refused(
    'create a past deadline',
    poolOps.create(c, { id: 3n, slots: 50, entryFee: UNIT, deadline: 1n }),
    adminKey,
    'InvalidDeadline',
  );
  await refused(
    'create a used id',
    poolOps.create(c, { id: A, slots: 100, entryFee: UNIT, deadline: 0n }),
    adminKey,
    'AlreadyExists',
  );

  // --- tournament 2: three entries, then the deadline passes ------------------------------
  const [e0, e1, e2] = entrants;
  await inBatches([e0, e1, e2], PARALLEL, async (k) => {
    await send(
      `enterB-${k.publicKey().slice(0, 6)}`,
      k,
      poolOps.enter(c, { user: k.publicKey(), id: B, count: 1 }),
    );
  });
  check((await view(B)).entries === 3, 'tournament 2 holds 3 entries');
  await refused(
    'a second entry in a 100-slot tournament',
    poolOps.enter(c, { user: e0.publicKey(), id: B, count: 1 }),
    e0.publicKey(),
    'UserCapExceeded',
  );
  await refused(
    'refund before a cancellation',
    poolOps.refund(c, { user: e0.publicKey(), id: B }),
    outsider.publicKey(),
    'NotCancelled',
  );

  // --- tournament 1: entries, the cap, refusals, filling it --------------------------------
  const first = await send(
    'enterA-first',
    e0,
    poolOps.enter(c, { user: e0.publicKey(), id: A, count: 1 }),
  );
  log(`entrant 1 entered tournament 1 (${first.hash})`);
  await refused(
    'a second entry in a 50-slot tournament',
    poolOps.enter(c, { user: e0.publicKey(), id: A, count: 1 }),
    e0.publicKey(),
    'UserCapExceeded',
  );
  await refused(
    'two entries at once',
    poolOps.enter(c, { user: e1.publicKey(), id: A, count: 2 }),
    e1.publicKey(),
    'UserCapExceeded',
  );
  await refused(
    'zero entries',
    poolOps.enter(c, { user: e1.publicKey(), id: A, count: 0 }),
    e1.publicKey(),
    'InvalidCount',
  );
  await refused(
    'an entry without USDC',
    poolOps.enter(c, { user: outsider.publicKey(), id: A, count: 1 }),
    outsider.publicKey(),
    'TokenBalance',
  );
  await refused(
    'settling before it is full',
    poolOps.settle(c, { id: A, root: Buffer.alloc(32, 1) }),
    adminKey,
    'NotFull',
  );
  await refused(
    'claiming before the results',
    poolOps.claim(c, { user: e0.publicKey(), id: A, amount: UNIT, proof: [] }),
    outsider.publicKey(),
    'NotSettled',
  );

  await inBatches(entrants.slice(1), PARALLEL, async (k) => {
    await send(
      `enterA-${k.publicKey().slice(0, 6)}`,
      k,
      poolOps.enter(c, { user: k.publicKey(), id: A, count: 1 }),
    );
  });
  const full = await view(A);
  check(full.status === 'full' && full.entries === 50, 'tournament 1 is full with 50 entries');
  check((await balance(c)) === 50n * UNIT + 30n * UNIT, 'the pool holds 50 + 30 USDC');
  await refused(
    'an entry once full',
    poolOps.enter(c, { user: outsider.publicKey(), id: A, count: 1 }),
    outsider.publicKey(),
    'NotOpen',
  );

  // --- tournament 2: cancelled by anyone past its deadline, refunds -------------------------
  const cancelB = poolOps.cancel(c, { id: B });
  const needsAuth = async () => {
    const account = new Account(outsider.publicKey(), '0');
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
      .setTimeout(30)
      .addOperation(cancelB)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    return (sim.result?.auth.length ?? 0) > 0;
  };
  if (await needsAuth()) log('before the deadline, cancelling tournament 2 needs the admin');
  while (await needsAuth()) await new Promise((resolve) => setTimeout(resolve, 5_000));
  log('past the deadline, cancelling tournament 2 needs no authorization');
  const cancelled = await send('cancelB', outsider, cancelB);
  log(`the outsider cancelled tournament 2 (${cancelled.hash})`);
  check((await view(B)).status === 'cancelled', 'tournament 2 is cancelled');
  await refused('cancelling twice', cancelB, adminKey, 'CannotCancel');
  const before = await balance(e0.publicKey());
  await send(
    'refundB-e0-by-outsider',
    outsider,
    poolOps.refund(c, { user: e0.publicKey(), id: B }),
  );
  await send('refundB-e1', e1, poolOps.refund(c, { user: e1.publicKey(), id: B }));
  await send('refundB-e2', e2, poolOps.refund(c, { user: e2.publicKey(), id: B }));
  check(
    (await balance(e0.publicKey())) === before + 10n * UNIT,
    'the refund paid entrant 1 its $10',
  );
  await refused(
    'a second refund',
    poolOps.refund(c, { user: e0.publicKey(), id: B }),
    outsider.publicKey(),
    'AlreadyRefunded',
  );
  await refused(
    'a refund without entries',
    poolOps.refund(c, { user: entrants[3].publicKey(), id: B }),
    outsider.publicKey(),
    'NothingToRefund',
  );
  check((await balance(c)) === 50n * UNIT, 'after the refunds the pool holds tournament 1 only');

  // --- tournament 1: settle, then every winner claims --------------------------------------
  const prizePool = 45n * UNIT;
  const winners = entrants.slice(0, 25);
  // weights 25..1 (325 in all); the rounding remainder goes to 1st place
  const amounts = winners.map((_, i) => (prizePool * BigInt(25 - i)) / 325n);
  amounts[0] += prizePool - amounts.reduce((a, b) => a + b, 0n);
  const payouts = winners.map((k, i) => ({ user: k.publicKey(), amount: amounts[i] }));
  const tree = buildPayoutTree(A, payouts);
  check(
    payouts.every((p) =>
      verifyPayoutProof(tree.root, tree.leaves.get(p.user)!, tree.proofs.get(p.user)!),
    ),
    `the ${payouts.length} proofs verify locally`,
  );
  const treasuryBefore = await balance(treasury.publicKey());
  const settled = await send('settleA', admin, poolOps.settle(c, { id: A, root: tree.root }));
  log(`tournament 1 settled with root ${tree.root.toString('hex')} (${settled.hash})`);
  const treasuryFee = (await balance(treasury.publicKey())) - treasuryBefore;
  check(
    treasuryFee === 5n * UNIT,
    `the treasury got exactly 10% of 50 USDC (${usdc(treasuryFee)})`,
  );
  const s = await view(A);
  check(
    s.status === 'settled' && s.prizePool === prizePool && s.root.equals(tree.root),
    'pool 45 USDC, root stored',
  );

  const [w0, ...rest] = payouts;
  await refused(
    'a tampered amount',
    poolOps.claim(c, { ...w0, id: A, amount: w0.amount + 1n, proof: tree.proofs.get(w0.user)! }),
    outsider.publicKey(),
    'InvalidProof',
  );
  await send(
    'claimA-by-outsider',
    outsider,
    poolOps.claim(c, { ...w0, id: A, proof: tree.proofs.get(w0.user)! }),
  );
  log(
    `the outsider claimed 1st place for its winner (${usdc(w0.amount)} USDC, ${hashes['claimA-by-outsider']})`,
  );
  await refused(
    'a reused proof',
    poolOps.claim(c, { ...w0, id: A, proof: tree.proofs.get(w0.user)! }),
    outsider.publicKey(),
    'AlreadyClaimed',
  );
  await inBatches(rest, PARALLEL, async (p) => {
    const key = winners.find((k) => k.publicKey() === p.user)!;
    await send(
      `claimA-${p.user.slice(0, 6)}`,
      key,
      poolOps.claim(c, { ...p, id: A, proof: tree.proofs.get(p.user)! }),
    );
  });
  const done = await view(A);
  check(done.claimed === prizePool, 'every winner claimed: 45 USDC paid out');
  check((await balance(c)) === 0n, 'the pool is empty');
  check((await balance(w0.user)) === 19n * UNIT + w0.amount, '1st place holds its prize');

  log('done');
  console.log(
    JSON.stringify(
      {
        network: 'testnet',
        pool: c,
        wasmHash: pool.wasmHash,
        token,
        admin: adminKey,
        treasury: treasury.publicKey(),
        hashes,
      },
      null,
      2,
    ),
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
