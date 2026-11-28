import { contract, Operation, type Address, type xdr } from '@stellar/stellar-sdk';
import { POOL_SPEC } from '@/pool.artifact';

/**
 * The pool contract's interface, through stellar-sdk's `contract.Spec` over
 * the committed artifact's spec: every argument and result is converted by
 * the spec, never encoded by hand.
 */
export const poolSpec = new contract.Spec([...POOL_SPEC]);

/** `Status`, in the order of its `u32` values. */
export const POOL_STATUSES = ['open', 'full', 'settled', 'cancelled'] as const;
export type PoolStatus = (typeof POOL_STATUSES)[number];

/** A tournament's pool as the contract holds it. Amounts are stroops. */
export interface PoolTournament {
  slots: number;
  entryFee: bigint;
  /** Unix seconds; 0n = no deadline. */
  deadline: bigint;
  entries: number;
  status: PoolStatus;
  /** 0n until settled. */
  prizePool: bigint;
  claimed: bigint;
  /** The payouts' Merkle root; 32 zero bytes until settled. */
  root: Buffer;
}

export interface PoolConfig {
  admin: string;
  token: string;
  treasury: string;
  decimals: number;
}

/** One `invokeContract` operation on the pool, its arguments converted by the spec. */
function call(contractId: string, fn: string, args: Record<string, unknown> = {}): xdr.Operation {
  return Operation.invokeContractFunction({
    contract: contractId,
    function: fn,
    args: poolSpec.funcArgsToScVals(fn, args),
  });
}

/** The pool's calls. Views are run with `simulateView`. */
export const poolOps = {
  create: (c: string, a: { id: bigint; slots: number; entryFee: bigint; deadline: bigint }) =>
    call(c, 'create', { id: a.id, slots: a.slots, entry_fee: a.entryFee, deadline: a.deadline }),
  enter: (c: string, a: { user: string; id: bigint; count: number }) =>
    call(c, 'enter', { user: a.user, id: a.id, count: a.count }),
  settle: (c: string, a: { id: bigint; root: Buffer }) =>
    call(c, 'settle', { id: a.id, root: a.root }),
  claim: (c: string, a: { user: string; id: bigint; amount: bigint; proof: Buffer[] }) =>
    call(c, 'claim', { user: a.user, id: a.id, amount: a.amount, proof: a.proof }),
  close: (c: string, a: { id: bigint }) => call(c, 'close', { id: a.id }),
  cancel: (c: string, a: { id: bigint }) => call(c, 'cancel', { id: a.id }),
  refund: (c: string, a: { user: string; id: bigint }) =>
    call(c, 'refund', { user: a.user, id: a.id }),
  setAdmin: (c: string, a: { newAdmin: string }) => call(c, 'set_admin', { new_admin: a.newAdmin }),
  setTreasury: (c: string, a: { treasury: string }) =>
    call(c, 'set_treasury', { treasury: a.treasury }),
  upgrade: (c: string, a: { wasmHash: Buffer }) => call(c, 'upgrade', { wasm_hash: a.wasmHash }),
  // views
  tournament: (c: string, a: { id: bigint }) => call(c, 'tournament', { id: a.id }),
  entriesOf: (c: string, a: { id: bigint; user: string }) =>
    call(c, 'entries_of', { id: a.id, user: a.user }),
  isClaimed: (c: string, a: { id: bigint; user: string }) =>
    call(c, 'is_claimed', { id: a.id, user: a.user }),
  isRefunded: (c: string, a: { id: bigint; user: string }) =>
    call(c, 'is_refunded', { id: a.id, user: a.user }),
  config: (c: string) => call(c, 'config'),
};

interface RawTournament {
  slots: number;
  entry_fee: bigint;
  deadline: bigint;
  entries: number;
  status: number;
  prize_pool: bigint;
  claimed: bigint;
  root: Uint8Array;
}

interface RawConfig {
  admin: Address | string;
  token: Address | string;
  treasury: Address | string;
  decimals: number;
}

/** The result of the `tournament` view. */
export function decodeTournament(v: xdr.ScVal): PoolTournament {
  const raw = poolSpec.funcResToNative('tournament', v) as RawTournament;
  const status = POOL_STATUSES[raw.status];
  if (status === undefined) throw new Error(`unknown pool status ${raw.status}`);
  return {
    slots: Number(raw.slots),
    entryFee: BigInt(raw.entry_fee),
    deadline: BigInt(raw.deadline),
    entries: Number(raw.entries),
    status,
    prizePool: BigInt(raw.prize_pool),
    claimed: BigInt(raw.claimed),
    root: Buffer.from(raw.root),
  };
}

/** The result of the `config` view. */
export function decodeConfig(v: xdr.ScVal): PoolConfig {
  const raw = poolSpec.funcResToNative('config', v) as RawConfig;
  return {
    admin: raw.admin.toString(),
    token: raw.token.toString(),
    treasury: raw.treasury.toString(),
    decimals: Number(raw.decimals),
  };
}
