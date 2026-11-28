/**
 * The platform's fixed rules. The Soroban pool contract enforces the same
 * numbers on-chain (slots, entry fees, the 1% cap per account and the 10%
 * platform fee), so a change here is a contract change too.
 */

/** Tournament sizes: how many entries (slots) a tournament holds. */
export const SLOT_SIZES = [50, 100, 250, 500, 1000, 1500, 2500, 5000, 10000] as const;
export type SlotSize = (typeof SLOT_SIZES)[number];

/** Entry prices in US dollars (paid in USDC). */
export const ENTRY_FEES_USD = [1, 10, 25, 50, 100, 250, 500, 1000] as const;
export type EntryFeeUsd = (typeof ENTRY_FEES_USD)[number];

/** The platform keeps 10% of every tournament's gross pool. */
export const PLATFORM_FEE_BPS = 1000;

/** One account may hold at most 1% of a tournament's slots (never less than one entry). */
export const MAX_ENTRY_SHARE_BPS = 100;

/**
 * A tournament starts only with at least 80% of its slots taken: full (sit &
 * go) or, when registration closes earlier (deadline or admin), with the
 * minimum. Short of it, it is cancelled and every entry refunded.
 */
export const MIN_START_SHARE_BPS = 8000;

/** USDC on Stellar (and every Stellar Asset Contract) has 7 decimals. */
export const TOKEN_DECIMALS = 7;
export const STROOPS_PER_UNIT = 10_000_000n;

/** Default phase lengths for a tournament once its slots are full. */
export const DEFAULT_SUBMISSION_HOURS = 48;
export const DEFAULT_VOTING_HOURS = 48;

/** Cards handed to a voter at a time. */
export const BALLOT_BATCH_SIZE = 30;

export function isSlotSize(value: number): value is SlotSize {
  return (SLOT_SIZES as readonly number[]).includes(value);
}

export function isEntryFeeUsd(value: number): value is EntryFeeUsd {
  return (ENTRY_FEES_USD as readonly number[]).includes(value);
}

/** The most entries one account may buy in a tournament of `slots`. */
export function maxEntriesPerUser(slots: number): number {
  return Math.max(1, Math.floor((slots * MAX_ENTRY_SHARE_BPS) / 10_000));
}

/** The fewest entries a tournament of `slots` starts with (80%, rounded up). */
export function minEntriesToStart(slots: number): number {
  return Math.ceil((slots * MIN_START_SHARE_BPS) / 10_000);
}

/** An entry fee in stroops (the token's smallest unit). */
export function feeStroops(entryFeeUsd: number): bigint {
  return BigInt(entryFeeUsd) * STROOPS_PER_UNIT;
}

export interface PoolSplit {
  gross: bigint;
  platformFee: bigint;
  prizePool: bigint;
}

/** What `entries` paid entries put in, what the platform keeps and what is paid out. */
export function poolSplit(entries: number, entryFeeUsd: number): PoolSplit {
  const gross = BigInt(entries) * feeStroops(entryFeeUsd);
  const platformFee = (gross * BigInt(PLATFORM_FEE_BPS)) / 10_000n;
  return { gross, platformFee, prizePool: gross - platformFee };
}
