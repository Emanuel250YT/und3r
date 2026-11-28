import { DomainError } from '@/lib/errors';

/**
 * The API's view of the chain: the pool contract, the token and the wallet
 * helpers. `StellarGateway` talks to Soroban RPC and Horizon; `FakeGateway`
 * is an in-process stand-in with the contract's rules (development and tests).
 *
 * Tournament ids are u64 (bigint) and amounts are stroops (bigint).
 */

export type ChainTournamentStatus = 'open' | 'full' | 'settled' | 'cancelled';

export interface ChainTournament {
  slots: number;
  /** Stroops per entry. */
  entryFee: bigint;
  /** Registration deadline in unix seconds; 0 when none. */
  deadline: bigint;
  entries: number;
  status: ChainTournamentStatus;
  prizePool: bigint;
  claimed: bigint;
  /** Hex payout Merkle root (all zeros before settling). */
  root: string;
}

export interface ChainInfo {
  mode: 'stellar' | 'fake';
  network: 'testnet' | 'public';
  networkPassphrase: string;
  rpcUrl: string;
  contractId: string;
  token: { contractId: string; code: string; issuer: string };
  /** Testnet only: the API hands out test USDC. */
  faucet: boolean;
}

/** A transaction built for the caller's wallet to sign (base64 XDR). */
export interface PreparedTx {
  xdr: string;
  networkPassphrase: string;
}

/** A pool contract call (or a trustline) found in a submitted transaction. */
export type ChainCall =
  | { fn: 'enter'; user: string; id: bigint; count: number }
  | { fn: 'claim'; user: string; id: bigint; amount: bigint }
  | { fn: 'refund'; user: string; id: bigint }
  | { fn: 'cancel'; id: bigint }
  | { fn: 'trustline' };

export interface SubmitResult {
  hash: string;
  calls: ChainCall[];
}

export interface WalletBalance {
  accountExists: boolean;
  hasTrustline: boolean;
  /** The tournament token, in stroops. */
  usdc: bigint;
  /** Native XLM, in stroops. */
  xlm: bigint;
}

export interface CreateTournamentCall {
  id: bigint;
  slots: number;
  entryFee: bigint;
  /** Unix seconds; 0 for no deadline. */
  deadline: bigint;
}

export interface ChainGateway {
  info(): ChainInfo;

  // Admin calls, signed by the API's admin key. Each returns the transaction hash.
  createTournament(call: CreateTournamentCall): Promise<string>;
  settleTournament(call: { id: bigint; root: Buffer }): Promise<string>;
  cancelTournament(call: { id: bigint }): Promise<string>;
  /**
   * Ends registration before the tournament is full with the entries taken (`open` → `full`).
   * `NoEntries` when none, `BelowMinimum` under 80% of the slots.
   */
  closeRegistration(call: { id: bigint }): Promise<string>;

  // Views. `getTournament` is null when the contract does not know the id.
  getTournament(id: bigint): Promise<ChainTournament | null>;
  entriesOf(id: bigint, user: string): Promise<number>;
  isClaimed(id: bigint, user: string): Promise<boolean>;
  isRefunded(id: bigint, user: string): Promise<boolean>;

  // User calls: transactions with the user as source, for their wallet to sign.
  prepareEnter(call: { user: string; id: bigint; count: number }): Promise<PreparedTx>;
  prepareClaim(call: {
    user: string;
    id: bigint;
    amount: bigint;
    proof: Buffer[];
  }): Promise<PreparedTx>;
  prepareRefund(call: { user: string; id: bigint }): Promise<PreparedTx>;
  /** Validates a transaction signed by `caller`, submits it and waits for the result. */
  submit(xdr: string, caller: string): Promise<SubmitResult>;

  // Wallet helpers.
  balance(address: string): Promise<WalletBalance>;
  /** A changeTrust transaction for the token, or null when the trustline exists. */
  prepareTrustline(address: string): Promise<PreparedTx | null>;
  /** Testnet: funds the account if needed and sends test USDC. Returns the payment's hash. */
  faucet(address: string): Promise<string>;
}

/** Pool contract errors about the tournament's phase (`phase_closed`). */
const PHASE_ERRORS = new Set([
  'NotOpen',
  'DeadlinePassed',
  'NotFull',
  'NotSettled',
  'NotCancelled',
  'CannotCancel',
]);
/** Pool contract errors about the slots or the 1% cap (`entry_limit`). */
const LIMIT_ERRORS = new Set(['SlotsExceeded', 'UserCapExceeded']);
/** Registration cannot close under 80% of the slots (`below_minimum`). */
const MINIMUM_ERRORS = new Set(['BelowMinimum']);
/** Registration cannot close early with no entries (`NoEntries`): the admin cancels instead. */
export const NOBODY_ENTERED =
  'nobody entered this tournament: cancel it instead of closing registration';

/** Registration cannot close under the minimum (`BelowMinimum`): the admin cancels instead. */
export const BELOW_MINIMUM =
  'a tournament starts with at least 80% of its slots taken: wait for more entries or cancel it (entries are refunded)';

/** Readable messages for the pool contract errors a caller is expected to act on. */
const POOL_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  NoEntries: NOBODY_ENTERED,
  BelowMinimum: BELOW_MINIMUM,
};

/**
 * The domain error for a pool contract error (`Error(Contract, #code)`, by
 * name): phase errors become `phase_closed`, the caps `entry_limit`, a close
 * under the minimum `below_minimum` and everything else `conflict`. The
 * message carries the contract's name.
 */
export function poolErrorToDomain(name: string): PoolCallError {
  const code = LIMIT_ERRORS.has(name)
    ? 'entry_limit'
    : PHASE_ERRORS.has(name)
      ? 'phase_closed'
      : MINIMUM_ERRORS.has(name)
        ? 'below_minimum'
        : 'conflict';
  return new PoolCallError(code, name);
}

/** A pool contract call that failed with one of the contract's errors. */
export class PoolCallError extends DomainError {
  constructor(
    code: 'entry_limit' | 'phase_closed' | 'below_minimum' | 'conflict',
    /** The contract's error name (`AlreadyExists`, `NotOpen`...). */
    readonly contractError: string,
  ) {
    super(code, POOL_ERROR_MESSAGES[contractError] ?? `contract error: ${contractError}`);
  }
}

/** Token (Stellar Asset Contract) errors raised under a pool call, by `poolErrorFrom` name. */
export function tokenErrorToDomain(name: string): DomainError {
  if (name === 'TokenBalance') return new DomainError('conflict', 'insufficient USDC balance');
  if (name === 'TokenTrustlineMissing' || name === 'TokenAccountMissing') {
    return new DomainError('conflict', 'add the USDC trustline to your account first');
  }
  return new DomainError('conflict', `token error: ${name}`);
}
