/**
 * Upgrades the deployed pool contract (`.data/chain.json`) to the wasm in
 * `@und3r/contracts` (POOL_WASM_BASE64), keeping its storage: tournaments,
 * entries, claims and refunds stay. The pool's admin uploads the wasm and calls
 * `upgrade(wasm_hash)`.
 *
 *   npm run chain:upgrade -w @und3r/api
 *
 * Idempotent: does nothing when the contract already runs POOL_WASM_HASH.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Keypair, Operation } from '@stellar/stellar-sdk';
import {
  POOL_WASM_BASE64,
  POOL_WASM_HASH,
  decodeConfig,
  poolOps,
  rpcFor,
  simulateView,
  submitOps,
} from '@und3r/contracts';
import { API_ROOT, readChainFile } from '@/config';

const DATA_DIR = process.env.DATA_DIR ?? join(API_ROOT, '.data');
const CHAIN_FILE = join(DATA_DIR, 'chain.json');

/** Hex SHA-256 of the wasm the contract runs. */
async function runningWasmHash(
  server: Awaited<ReturnType<typeof rpcFor>>,
  contractId: string,
): Promise<string> {
  const wasm = await server.getContractWasmByContractId(contractId);
  return createHash('sha256').update(wasm).digest('hex');
}

async function main(): Promise<void> {
  const chain = readChainFile(CHAIN_FILE);
  if (!chain) throw new Error(`${CHAIN_FILE} not found: run npm run chain:setup first`);
  const server = await rpcFor(chain.rpcUrl, chain.networkPassphrase);
  const admin = Keypair.fromSecret(chain.accounts.admin.secret);

  const before = await runningWasmHash(server, chain.contractId);
  console.log(`pool ${chain.contractId} runs ${before}`);
  if (before === POOL_WASM_HASH) {
    console.log('already up to date');
    return;
  }

  const upload = await submitOps(server, chain.networkPassphrase, admin, [
    Operation.uploadContractWasm({ wasm: Buffer.from(POOL_WASM_BASE64, 'base64') }),
  ]);
  console.log(`uploaded ${POOL_WASM_HASH} (${upload.hash})`);
  const upgrade = await submitOps(server, chain.networkPassphrase, admin, [
    poolOps.upgrade(chain.contractId, { wasmHash: Buffer.from(POOL_WASM_HASH, 'hex') }),
  ]);
  console.log(`upgraded (${upgrade.hash})`);

  const after = await runningWasmHash(server, chain.contractId);
  if (after !== POOL_WASM_HASH)
    throw new Error(`the contract runs ${after}, not ${POOL_WASM_HASH}`);
  const config = decodeConfig(
    await simulateView(server, chain.networkPassphrase, poolOps.config(chain.contractId)),
  );
  console.log(`storage kept: admin ${config.admin}, token ${config.token}`);
  writeFileSync(
    CHAIN_FILE,
    `${JSON.stringify({ ...chain, wasmHash: POOL_WASM_HASH }, null, 2)}\n`,
    {
      mode: 0o600,
    },
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
