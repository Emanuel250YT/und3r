/**
 * Testnet bootstrap: Friendbot-funded admin, treasury, sponsor and issuer
 * accounts, a dev "USDC" asset issued by our issuer and its Stellar Asset
 * Contract, and the pool contract. Writes `.data/chain.json` (git-ignored: it
 * holds the secrets) and prints a summary. Idempotent: whatever already
 * exists (accounts, trustline, SAC, pool) is reused.
 *
 *   npm run chain:setup -w @und3r/api
 *
 * Env: DATA_DIR, RPC_URL, HORIZON_URL, FRIENDBOT_URL, TOKEN_CODE (USDC).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Asset, Horizon, Keypair, Networks, Operation } from '@stellar/stellar-sdk';
import {
  decodeConfig,
  deployAssetContract,
  deployPool,
  poolOps,
  rpcFor,
  simulateView,
  submitOps,
} from '@und3r/contracts';
import { API_ROOT, readChainFile, type ChainFile } from '@/config';

const NETWORK = Networks.TESTNET;
const RPC_URL = process.env.RPC_URL ?? 'https://soroban-testnet.stellar.org';
const HORIZON_URL = process.env.HORIZON_URL ?? 'https://horizon-testnet.stellar.org';
const FRIENDBOT_URL = process.env.FRIENDBOT_URL ?? 'https://friendbot.stellar.org';
const TOKEN_CODE = process.env.TOKEN_CODE ?? 'USDC';
const DATA_DIR = process.env.DATA_DIR ?? join(API_ROOT, '.data');
const CHAIN_FILE = join(DATA_DIR, 'chain.json');
/** The accounts, saved before anything is funded so an interrupted run loses no key. */
const KEYS_FILE = join(DATA_DIR, 'chain-keys.json');

type Role = 'admin' | 'treasury' | 'sponsor' | 'issuer';
type Accounts = Record<Role, { publicKey: string; secret: string }>;

const horizon = new Horizon.Server(HORIZON_URL);

async function accountExists(address: string): Promise<boolean> {
  try {
    await horizon.loadAccount(address);
    return true;
  } catch {
    return false;
  }
}

async function fund(role: Role, address: string): Promise<void> {
  if (await accountExists(address)) {
    console.log(`  ${role}: ${address} (exists)`);
    return;
  }
  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(address)}`);
  if (!res.ok && !(await accountExists(address))) {
    throw new Error(`friendbot could not fund the ${role} (${res.status})`);
  }
  console.log(`  ${role}: ${address} (funded by Friendbot)`);
}

function save(file: ChainFile): void {
  writeFileSync(CHAIN_FILE, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
}

async function main(): Promise<void> {
  mkdirSync(DATA_DIR, { recursive: true });
  const previous = readChainFile(CHAIN_FILE);
  const savedKeys = existsSync(KEYS_FILE)
    ? (JSON.parse(readFileSync(KEYS_FILE, 'utf8')) as Partial<Accounts>)
    : {};
  if (previous && previous.network !== 'testnet') {
    throw new Error(`${CHAIN_FILE} is for ${previous.network}; this script only sets up testnet`);
  }
  const server = await rpcFor(RPC_URL, NETWORK);
  console.log(`testnet via ${RPC_URL}`);

  // 1. Accounts.
  const keep = (role: Role) => {
    const known = previous?.accounts[role] ?? savedKeys[role];
    const keypair = known ? Keypair.fromSecret(known.secret) : Keypair.random();
    return { publicKey: keypair.publicKey(), secret: keypair.secret() };
  };
  const accounts: Accounts = {
    admin: keep('admin'),
    treasury: keep('treasury'),
    sponsor: keep('sponsor'),
    issuer: keep('issuer'),
  };
  writeFileSync(KEYS_FILE, JSON.stringify(accounts, null, 2) + '\n', { mode: 0o600 });
  console.log('accounts');
  for (const role of Object.keys(accounts) as Role[]) await fund(role, accounts[role].publicKey);
  const kp = (role: Role) => Keypair.fromSecret(accounts[role].secret);

  // 2. The dev USDC: our issuer's asset, the treasury's trustline and the SAC.
  const asset = new Asset(TOKEN_CODE, accounts.issuer.publicKey);
  const treasury = await horizon.loadAccount(accounts.treasury.publicKey);
  const trusted = treasury.balances.some(
    (b) =>
      'asset_code' in b &&
      b.asset_code === TOKEN_CODE &&
      b.asset_issuer === accounts.issuer.publicKey,
  );
  if (!trusted) {
    await submitOps(server, NETWORK, kp('treasury'), [Operation.changeTrust({ asset })]);
  }
  console.log(
    `token ${TOKEN_CODE}:${accounts.issuer.publicKey} (treasury trustline ${trusted ? 'exists' : 'added'})`,
  );
  const tokenContractId = await deployAssetContract(server, NETWORK, kp('admin'), asset);
  console.log(`  SAC ${tokenContractId}`);

  const base: Omit<ChainFile, 'contractId' | 'wasmHash'> = {
    network: 'testnet',
    networkPassphrase: NETWORK,
    rpcUrl: RPC_URL,
    horizonUrl: HORIZON_URL,
    token: { contractId: tokenContractId, code: TOKEN_CODE, issuer: accounts.issuer.publicKey },
    accounts,
  };

  // 3. The pool: reused when the recorded one runs with the same admin, token and treasury.
  let contractId = previous?.contractId;
  let wasmHash = previous?.wasmHash;
  if (contractId) {
    try {
      const config = decodeConfig(
        await simulateView(server, NETWORK, poolOps.config(contractId), accounts.admin.publicKey),
      );
      const same =
        config.admin === accounts.admin.publicKey &&
        config.token === tokenContractId &&
        config.treasury === accounts.treasury.publicKey;
      if (!same) contractId = undefined;
    } catch {
      contractId = undefined;
    }
  }
  if (contractId) {
    console.log(`pool ${contractId} (exists)`);
  } else {
    const deployed = await deployPool(server, NETWORK, kp('admin'), {
      admin: accounts.admin.publicKey,
      token: tokenContractId,
      treasury: accounts.treasury.publicKey,
    });
    contractId = deployed.contractId;
    wasmHash = deployed.wasmHash;
    console.log(`pool ${contractId} (deployed at ledger ${deployed.ledger})`);
  }
  save({ ...base, contractId, wasmHash });

  console.log(`\nwrote ${CHAIN_FILE}`);
  console.log(`  CONTRACT_ID=${contractId}`);
  console.log(`  TOKEN_CONTRACT_ID=${tokenContractId}`);
  console.log(`  TOKEN_ISSUER=${accounts.issuer.publicKey}`);
  console.log(`  admin ${accounts.admin.publicKey}, treasury ${accounts.treasury.publicKey}`);
  console.log(`  sponsor ${accounts.sponsor.publicKey}`);
  console.log('secrets stay in chain.json; the API picks it up when CHAIN is unset or "stellar".');
}

main().catch((err) => {
  console.error(err instanceof Error ? (err.stack ?? err.message) : err);
  process.exit(1);
});
