import { createHash, randomBytes } from 'node:crypto';
import {
  Account,
  Address,
  BASE_FEE,
  Keypair,
  Operation,
  TransactionBuilder,
  rpc,
  type Asset,
  type xdr,
} from '@stellar/stellar-sdk';
import { POOL_WASM_BASE64, POOL_WASM_HASH } from '@/pool.artifact';
import { poolSpec } from '@/pool';
import { poolErrorFrom } from '@/errors';

/**
 * Talking to a network: an RPC client checked against its passphrase,
 * transaction submission, read-only calls and the deployments. Nothing here
 * keeps keys: callers pass the keypairs they hold.
 */

export interface SubmitResult {
  hash: string;
  ledger: number;
  /** The invoked function's result, for a Soroban transaction. */
  returnValue: xdr.ScVal | undefined;
}

/** A client of the RPC node at `url`, refused unless the node is on `passphrase`. */
export async function rpcFor(url: string, passphrase: string): Promise<rpc.Server> {
  const server = new rpc.Server(url, { allowHttp: url.startsWith('http://'), timeout: 30_000 });
  const network = await server.getNetwork();
  if (network.passphrase !== passphrase) {
    throw new Error(`${url} is on "${network.passphrase}", not "${passphrase}"`);
  }
  return server;
}

const SOROBAN_OPS = new Set(['invokeHostFunction', 'restoreFootprint', 'extendFootprintTtl']);

function isSoroban(op: xdr.Operation): boolean {
  return SOROBAN_OPS.has(op.body.type);
}

/** `message`, with the pool error the failure carries when there is one. */
function failure(message: string, cause: unknown): Error {
  const pool = poolErrorFrom(cause);
  return new Error(pool ? `${message}: ${pool.name} (#${pool.code})` : message, { cause });
}

/**
 * Builds one transaction of `ops` from `source`, prepares it when it is a
 * Soroban one (simulation, footprint, resources), signs it with `source` and
 * `signers`, submits it and waits for it. Throws unless it succeeded; the
 * error names the pool error when there is one and keeps the RPC response
 * as its `cause` (see `poolErrorFrom`).
 *
 * `signers` sign the envelope: the classic operations whose source they are.
 * A Soroban call authorized by an address other than `source` needs that
 * address's auth entry signed, which this does not do.
 */
export async function submitOps(
  server: rpc.Server,
  passphrase: string,
  source: Keypair,
  ops: xdr.Operation[],
  signers: Keypair[] = [],
): Promise<SubmitResult> {
  if (ops.length === 0) throw new Error('submitOps: no operations');
  if (ops.some(isSoroban) && ops.length > 1) {
    throw new Error('submitOps: a Soroban operation must be alone in its transaction');
  }
  const account = await server.getAccount(source.publicKey());
  const builder = new TransactionBuilder(account, {
    fee: (Number(BASE_FEE) * ops.length * 10).toString(),
    networkPassphrase: passphrase,
  }).setTimeout(120);
  for (const op of ops) builder.addOperation(op);
  let tx = builder.build();
  if (isSoroban(ops[0])) {
    try {
      tx = await server.prepareTransaction(tx);
    } catch (err) {
      throw failure(`simulation failed`, err);
    }
  }
  tx.sign(source, ...signers);

  let sent = await server.sendTransaction(tx);
  for (let attempt = 0; sent.status === 'TRY_AGAIN_LATER' && attempt < 10; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    sent = await server.sendTransaction(tx);
  }
  if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
    const code = sent.errorResult?.result?.type ?? sent.status;
    throw failure(`transaction ${sent.hash} refused (${code})`, sent);
  }
  const got = await server.pollTransaction(sent.hash, {
    attempts: 60,
    sleepStrategy: () => 1_000,
  });
  if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw failure(`transaction ${sent.hash} ${got.status}`, got);
  }
  return { hash: sent.hash, ledger: got.ledger, returnValue: got.returnValue };
}

/**
 * Runs a read-only call (a view) by simulating it and answers its result.
 * Nothing is signed or submitted, so the source may be any address, funded
 * or not (a random one when omitted). Throws on a failed simulation (see
 * `poolErrorFrom`).
 */
export async function simulateView(
  server: rpc.Server,
  passphrase: string,
  op: xdr.Operation,
  source?: string,
): Promise<xdr.ScVal> {
  // the simulation reads neither the source account nor its sequence number
  const account = new Account(source ?? Keypair.random().publicKey(), '0');
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: passphrase })
    .setTimeout(30)
    .addOperation(op)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw failure(`simulation failed: ${sim.error}`, sim);
  if (!sim.result) throw new Error('the simulation answered no result');
  return sim.result.retval;
}

export interface DeployedPool {
  contractId: string;
  wasmHash: string;
  /** The ledger the contract was created in: where an indexer starts. */
  ledger: number;
}

/**
 * Uploads the committed wasm (unless the network has it already), checks it
 * hashes to `POOL_WASM_HASH`, and creates a pool with its constructor
 * arguments. The created contract runs exactly `POOL_WASM_HASH`.
 */
export async function deployPool(
  server: rpc.Server,
  passphrase: string,
  deployer: Keypair,
  a: { admin: string; token: string; treasury: string },
): Promise<DeployedPool> {
  const wasm = Buffer.from(POOL_WASM_BASE64, 'base64');
  const local = createHash('sha256').update(wasm).digest('hex');
  if (local !== POOL_WASM_HASH) throw new Error(`the artifact's wasm hashes to ${local}`);
  // the network keeps one copy of each wasm: upload it only when it is missing
  const uploaded = await server
    .getContractWasmByHash(POOL_WASM_HASH, 'hex')
    .then((onChain) => Buffer.from(onChain).equals(wasm))
    .catch(() => false);
  if (!uploaded) {
    const upload = await submitOps(server, passphrase, deployer, [
      Operation.uploadContractWasm({ wasm }),
    ]);
    const value = upload.returnValue;
    const hash =
      value?.type === 'scvBytes' ? Buffer.from(value.bytes.toBytes()).toString('hex') : '';
    if (hash !== POOL_WASM_HASH) throw new Error(`the network installed the wasm as ${hash}`);
  }
  const created = await submitOps(server, passphrase, deployer, [
    Operation.createCustomContract({
      address: new Address(deployer.publicKey()),
      wasmHash: Buffer.from(POOL_WASM_HASH, 'hex'),
      salt: randomBytes(32),
      constructorArgs: poolSpec.funcArgsToScVals('__constructor', a),
    }),
  ]);
  if (!created.returnValue) throw new Error('the contract creation answered no address');
  return {
    contractId: Address.fromScVal(created.returnValue).toString(),
    wasmHash: POOL_WASM_HASH,
    ledger: created.ledger,
  };
}

/**
 * Deploys a classic asset's Stellar Asset Contract (nothing when it exists)
 * and answers its contract id.
 */
export async function deployAssetContract(
  server: rpc.Server,
  passphrase: string,
  payer: Keypair,
  asset: Asset,
): Promise<string> {
  const contractId = asset.contractId(passphrase);
  try {
    await server.getContractInstance(contractId);
    return contractId;
  } catch {
    await submitOps(server, passphrase, payer, [Operation.createStellarAssetContract({ asset })]);
    return contractId;
  }
}
