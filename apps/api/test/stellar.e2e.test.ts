/**
 * Opt-in end-to-end tests against Stellar testnet and the pool deployed by
 * `npm run chain:setup` (its `.data/chain.json`, or E2E_CHAIN_FILE):
 *
 *   E2E_STELLAR=testnet npx vitest run test/stellar.e2e.test.ts
 *   E2E_STELLAR=testnet E2E_STELLAR_FULL=1 ...   # also fills 50 slots, settles and claims
 */
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Asset, Horizon, Keypair, Operation } from '@stellar/stellar-sdk';
import { rpcFor, submitOps } from '@und3r/contracts';
import {
  balanceSchema,
  claimListSchema,
  entryListSchema,
  entrySchema,
  poolSplit,
  preparedTxSchema,
  resultsPageSchema,
  submittedTxSchema,
  tournamentDetailSchema,
  tournamentSchema,
} from '@und3r/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { StellarGateway } from '@/chain/stellar-gateway';
import { API_ROOT, loadConfig, type StellarSettings } from '@/config';
import {
  call,
  createCategory,
  createTournament,
  enter,
  fails,
  ok,
  png,
  setup,
  signAndSubmit,
  signIn,
  upload,
  type Signed,
  type TestContext,
} from '@test/helpers';

const enabled = process.env.E2E_STELLAR === 'testnet';
const full = enabled && process.env.E2E_STELLAR_FULL === '1';
const CHAIN_FILE = process.env.E2E_CHAIN_FILE ?? join(API_ROOT, '.data', 'chain.json');
const USDC = 10_000_000n;
const LONG = 15 * 60_000;

let ctx: TestContext;
let settings: StellarSettings;
let dataDir: string;

describe.skipIf(!enabled)('testnet end to end', () => {
  beforeAll(async () => {
    if (!existsSync(CHAIN_FILE)) throw new Error(`run npm run chain:setup first (${CHAIN_FILE})`);
    dataDir = mkdtempSync(join(tmpdir(), 'und3r-e2e-'));
    copyFileSync(CHAIN_FILE, join(dataDir, 'chain.json'));
    const config = loadConfig({ NODE_ENV: 'test', DATA_DIR: dataDir, CHAIN: 'stellar' });
    if (config.chain.mode !== 'stellar') throw new Error('expected the stellar chain config');
    settings = config.chain;
    ctx = await setup({
      dataDir,
      chain: () => StellarGateway.connect(settings),
      ballotBatchSize: 10,
    });
  }, LONG);

  afterAll(async () => {
    await ctx?.close();
    if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  });

  /** Friendbot (via the API), the trustline the wallet signs, then the faucet. */
  async function fundedUser(): Promise<Signed> {
    const user = await signIn(ctx.app);
    const trust = await ok(
      preparedTxSchema,
      call(ctx.app, 'POST', '/v1/faucet/trustline', { token: user.token }),
    );
    await ok(submittedTxSchema, signAndSubmit(ctx.app, user, trust));
    const again = await call(ctx.app, 'POST', '/v1/faucet/trustline', { token: user.token });
    expect(again.json()).toEqual({ xdr: null });
    await ok(submittedTxSchema, call(ctx.app, 'POST', '/v1/faucet', { token: user.token }));
    return user;
  }

  it(
    'signs in, uses the faucet, enters, syncs, is cancelled and refunded',
    async () => {
      const user = await fundedUser();
      const balance = await ok(balanceSchema, call(ctx.app, 'GET', '/v1/me/balance', user));
      expect(balance).toMatchObject({ accountExists: true, hasTrustline: true });
      expect(BigInt(balance.usdc)).toBe(1000n * USDC);

      const category = await createCategory(ctx, { slug: `e2e-${Date.now()}`, mediaType: 'image' });
      const t = await createTournament(ctx, { categoryId: category.id, slots: 50, entryFeeUsd: 1 });
      expect((await ctx.chain.getTournament(BigInt(t.id)))?.status).toBe('open');

      const entries = await enter(ctx.app, user, t.id, 1);
      expect(entries).toHaveLength(1);
      expect(await ctx.chain.entriesOf(BigInt(t.id), user.address)).toBe(1);
      const paid = await ok(balanceSchema, call(ctx.app, 'GET', '/v1/me/balance', user));
      expect(BigInt(paid.usdc)).toBe(999n * USDC);
      // The 1% cap of a 50-slot tournament is one entry.
      await fails(
        call(ctx.app, 'POST', `/v1/tournaments/${t.id}/enter`, {
          token: user.token,
          body: { count: 1 },
        }),
        409,
        'entry_limit',
      );

      const cancelled = await ok(
        tournamentSchema,
        call(ctx.app, 'POST', `/v1/admin/tournaments/${t.id}/cancel`, { token: ctx.admin.token }),
      );
      expect(cancelled.status).toBe('cancelled');
      expect((await ctx.chain.getTournament(BigInt(t.id)))?.status).toBe('cancelled');

      const refund = await ok(
        preparedTxSchema,
        call(ctx.app, 'POST', `/v1/tournaments/${t.id}/claim`, { token: user.token }),
      );
      const { hash } = await ok(submittedTxSchema, signAndSubmit(ctx.app, user, refund));
      const after = await ok(balanceSchema, call(ctx.app, 'GET', '/v1/me/balance', user));
      expect(BigInt(after.usdc)).toBe(1000n * USDC);
      const claims = await ok(claimListSchema, call(ctx.app, 'GET', '/v1/me/claims', user));
      expect(claims.items[0]).toMatchObject({ kind: 'refund', status: 'claimed', txHash: hash });
      await fails(
        call(ctx.app, 'POST', `/v1/tournaments/${t.id}/claim`, { token: user.token }),
        409,
        'conflict',
      );
    },
    LONG,
  );

  it(
    'refuses to close registration on-chain under the minimum; the admin cancels instead',
    async () => {
      const category = await createCategory(ctx, { slug: `e2c-${Date.now()}`, mediaType: 'image' });

      // Nobody entered: the contract refuses to close (NoEntries); the admin cancels instead.
      const empty = await createTournament(ctx, { categoryId: category.id, slots: 50 });
      await expect(ctx.chain.closeRegistration({ id: BigInt(empty.id) })).rejects.toMatchObject({
        code: 'conflict',
        contractError: 'NoEntries',
      });
      await ok(
        tournamentSchema,
        call(ctx.app, 'POST', `/v1/admin/tournaments/${empty.id}/cancel`, {
          token: ctx.admin.token,
        }),
      );

      // One entry of 50 (the minimum is 40): the API refuses before the chain, and the
      // contract refuses too (BelowMinimum).
      const user = await fundedUser();
      const t = await createTournament(ctx, { categoryId: category.id, slots: 50, entryFeeUsd: 1 });
      expect(t.minEntries).toBe(40);
      await enter(ctx.app, user, t.id, 1);
      await fails(
        call(ctx.app, 'POST', `/v1/admin/tournaments/${t.id}/phase`, {
          token: ctx.admin.token,
          body: { to: 'submission' },
        }),
        409,
        'below_minimum',
      );
      await expect(ctx.chain.closeRegistration({ id: BigInt(t.id) })).rejects.toMatchObject({
        code: 'below_minimum',
        contractError: 'BelowMinimum',
      });
      expect((await ctx.chain.getTournament(BigInt(t.id)))?.status).toBe('open');
      const cancelled = await ok(
        tournamentSchema,
        call(ctx.app, 'POST', `/v1/admin/tournaments/${t.id}/cancel`, {
          token: ctx.admin.token,
        }),
      );
      expect(cancelled.status).toBe('cancelled');
      const prepared = await ok(
        preparedTxSchema,
        call(ctx.app, 'POST', `/v1/tournaments/${t.id}/claim`, { token: user.token }),
      );
      await ok(submittedTxSchema, signAndSubmit(ctx.app, user, prepared));
      expect(await ctx.chain.isRefunded(BigInt(t.id), user.address)).toBe(true);
    },
    LONG,
  );

  it.skipIf(!full)(
    'fills 50 slots, settles on-chain and pays every winner',
    async () => {
      const server = await rpcFor(settings.rpcUrl, settings.networkPassphrase);
      const horizon = new Horizon.Server(settings.horizonUrl);
      const passphrase = settings.networkPassphrase;
      const sponsor = Keypair.fromSecret(settings.sponsorSecret!);
      const issuer = Keypair.fromSecret(settings.faucetSecret!);
      const asset = new Asset(settings.token.code, settings.token.issuer);

      // 50 accounts in a few classic transactions: created by the sponsor, trustlines
      // (≤ 19 signers per transaction), 2 USDC each from the issuer.
      const keys = Array.from({ length: 50 }, () => Keypair.random());
      for (let i = 0; i < keys.length; i += 50) {
        await submitOps(
          server,
          passphrase,
          sponsor,
          keys
            .slice(i, i + 50)
            .map((k) =>
              Operation.createAccount({ destination: k.publicKey(), startingBalance: '5' }),
            ),
        );
      }
      for (let i = 0; i < keys.length; i += 19) {
        const chunk = keys.slice(i, i + 19);
        await submitOps(
          server,
          passphrase,
          sponsor,
          chunk.map((k) => Operation.changeTrust({ asset, source: k.publicKey() })),
          chunk,
        );
      }
      await submitOps(
        server,
        passphrase,
        issuer,
        keys.map((k) => Operation.payment({ destination: k.publicKey(), asset, amount: '2' })),
      );
      expect((await horizon.loadAccount(keys[0].publicKey())).balances.length).toBe(2);

      const users: Signed[] = [];
      for (const k of keys) users.push(await signIn(ctx.app, k));
      const category = await createCategory(ctx, { slug: `e2f-${Date.now()}`, mediaType: 'image' });
      const t = await createTournament(ctx, { categoryId: category.id, slots: 50, entryFeeUsd: 1 });

      // Everyone enters (in parallel batches: separate accounts, separate sequences).
      const entryOf = new Map<string, string>();
      for (let i = 0; i < users.length; i += 10) {
        await Promise.all(
          users.slice(i, i + 10).map(async (u) => {
            const [entry] = await enter(ctx.app, u, t.id, 1);
            entryOf.set(u.address, entry.id);
          }),
        );
      }
      expect((await ctx.chain.getTournament(BigInt(t.id)))?.status).toBe('full');
      const d = await ok(tournamentDetailSchema, call(ctx.app, 'GET', `/v1/tournaments/${t.id}`));
      expect(d.tournament.status).toBe('submission');
      // Make sure every row exists even if a sync raced another.
      for (const u of users) {
        await ok(
          entryListSchema,
          call(ctx.app, 'POST', `/v1/tournaments/${t.id}/entries/sync`, { token: u.token }),
        );
      }

      // Ten works, then straight to voting and to the results.
      for (const [i, u] of users.slice(0, 10).entries()) {
        await ok(
          entrySchema,
          upload(
            ctx.app,
            'PUT',
            `/v1/entries/${entryOf.get(u.address)}/submission`,
            u.token,
            {
              title: `Obra ${i}`,
            },
            { data: await png(16, 16, i) },
          ),
        );
      }
      const advance = () =>
        ok(
          tournamentSchema,
          call(ctx.app, 'POST', `/v1/admin/tournaments/${t.id}/advance`, {
            token: ctx.admin.token,
          }),
        );
      expect((await advance()).status).toBe('voting');
      expect((await advance()).status).toBe('finished');
      const settled = await ctx.chain.getTournament(BigInt(t.id));
      expect(settled?.status).toBe('settled');
      const pool = poolSplit(50, 1).prizePool;
      expect(settled?.prizePool).toBe(pool);

      const results = await ok(
        resultsPageSchema,
        call(ctx.app, 'GET', `/v1/tournaments/${t.id}/results`),
      );
      const winners = results.items.filter((r) => BigInt(r.prize) > 0n);
      expect(winners.length).toBe(5);
      await Promise.all(
        winners.map(async (w) => {
          const u = users.find((x) => x.address === w.author.address)!;
          const prepared = await ok(
            preparedTxSchema,
            call(ctx.app, 'POST', `/v1/tournaments/${t.id}/claim`, { token: u.token }),
          );
          await ok(submittedTxSchema, signAndSubmit(ctx.app, u, prepared));
        }),
      );
      const end = await ctx.chain.getTournament(BigInt(t.id));
      expect(end?.claimed).toBe(pool);
      const list = z.object({ items: z.array(z.object({ status: z.string() })) });
      for (const w of winners) {
        const u = users.find((x) => x.address === w.author.address)!;
        const claims = await ok(list, call(ctx.app, 'GET', '/v1/me/claims', u));
        expect(claims.items[0].status).toBe('claimed');
      }
    },
    LONG * 2,
  );
});
