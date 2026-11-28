import { feeStroops, poolSplit } from '@/rules';

/**
 * Prize structure.
 *
 * The reference is the platform's published table for a full 10,000-entry
 * tournament: the top half of the field is paid, from 800x the entry for 1st
 * down to 1x (the entry back) for 2,501st–5,000th, and the multipliers add up
 * to 90% of the gross, which is the pool after the platform's 10%.
 *
 * Every other field size keeps that shape:
 * - the tier boundaries are fractions of the field (6th–10th is the top 0.1%,
 *   11th–25th the top 0.25%, ..., the last paid tier ends at 50%);
 * - each tier keeps its reference multiplier, and a tier left with no rank
 *   (its boundary falls inside the top five) disappears;
 * - the top five places are always their own rows, and they share whatever
 *   the lower tiers leave of the pool in the reference's 800:450:300:250:200
 *   proportion (in fields of a dozen entries, where that would pay 5th less
 *   than 6th, each top place first gets 6th's prize).
 * For 10,000 entries this reproduces the published table exactly. Smaller
 * fields come out more top-heavy (a 50-entry tournament pays its winner 9.44x).
 *
 * When fewer entries end up ranked than the tournament had slots (entries
 * with no submission or disqualified ones are not ranked), the same shape is
 * built for the ranked field and the whole prize pool is shared by it.
 */

interface ReferenceTier {
  /** The tier's last rank as a share of the field, in 1/10,000ths. */
  endPerTenThousand: number;
  /** The tier's multiplier of the entry fee, in tenths. */
  tenths: number;
}

/** 6th place onwards in the reference table (10,000 entries). */
const REFERENCE_TIERS: readonly ReferenceTier[] = [
  { endPerTenThousand: 10, tenths: 400 }, // 6th–10th: 40x
  { endPerTenThousand: 25, tenths: 200 }, // 11th–25th: 20x
  { endPerTenThousand: 50, tenths: 100 }, // 26th–50th: 10x
  { endPerTenThousand: 100, tenths: 50 }, // 51st–100th: 5x
  { endPerTenThousand: 250, tenths: 30 }, // 101st–250th: 3x
  { endPerTenThousand: 500, tenths: 20 }, // 251st–500th: 2x
  { endPerTenThousand: 1000, tenths: 15 }, // 501st–1,000th: 1.5x
  { endPerTenThousand: 2500, tenths: 12 }, // 1,001st–2,500th: 1.2x
  { endPerTenThousand: 5000, tenths: 10 }, // 2,501st–5,000th: 1x
];

/** 1st to 5th in the reference table: 800x, 450x, 300x, 250x, 200x. */
const TOP_WEIGHTS: readonly bigint[] = [800n, 450n, 300n, 250n, 200n];

/** The prize pool is 90% of the gross: nine tenths of an entry per entry. */
const POOL_TENTHS_PER_ENTRY = 9n;

/**
 * The entries a tournament's prizes are computed on: its slots while it takes
 * entries (the advertised table), the entries it has once registration closed
 * (full, or closed early by an admin).
 */
export function prizeField(t: { status: string; slots: number; entriesCount: number }): number {
  return t.status === 'open' || t.status === 'cancelled' ? t.slots : t.entriesCount;
}

/** How many places are paid in a field of `field` ranked entries. */
export function paidPlaces(field: number): number {
  if (field <= 0) return 0;
  if (field === 1) return 1;
  return Math.floor(field / 2);
}

export interface PrizeShape {
  field: number;
  /** One weight per paid rank, index 0 being 1st place. */
  weights: bigint[];
  /** The sum of `weights`: a rank's share of the pool is weight / total. */
  total: bigint;
  /** The table's rows: 1-based inclusive rank ranges that pay the same. */
  rows: { from: number; to: number }[];
}

/** The prize shape for a field of `field` ranked entries. */
export function prizeShape(field: number): PrizeShape {
  const paid = paidPlaces(field);
  if (paid === 0) return { field, weights: [], total: 0n, rows: [] };
  const top = Math.min(TOP_WEIGHTS.length, paid);
  const topWeight = TOP_WEIGHTS.slice(0, top).reduce((a, b) => a + b, 0n);

  const lower: { from: number; to: number; tenths: bigint }[] = [];
  let last = top;
  for (const tier of REFERENCE_TIERS) {
    const end = Math.min(paid, Math.floor((tier.endPerTenThousand * field) / 10_000));
    if (end > last) {
      lower.push({ from: last + 1, to: end, tenths: BigInt(tier.tenths) });
      last = end;
    }
  }
  if (last !== paid) throw new Error(`prize shape for ${field}: ranks ${last + 1}–${paid} unpaid`);

  const lowerTenths = lower.reduce((sum, t) => sum + BigInt(t.to - t.from + 1) * t.tenths, 0n);
  const poolTenths = POOL_TENTHS_PER_ENTRY * BigInt(field);
  const leftover = poolTenths - lowerTenths;
  if (leftover <= 0n) throw new Error(`prize shape for ${field}: the lower tiers exceed the pool`);

  // Common denominator: tenths of an entry times the top places' weight.
  // In tiny fields (a dozen ranked entries) the plain split would pay 5th less
  // than 6th; then every top place first gets 6th's prize and the rest is
  // split in the same proportion, which keeps the order strict.
  const floor = lower.length > 0 ? lower[0].tenths : 0n;
  const floored = floor > 0n && leftover * TOP_WEIGHTS[top - 1] <= floor * topWeight;
  const spread = floored ? leftover - BigInt(top) * floor : leftover;
  if (spread <= 0n) throw new Error(`prize shape for ${field}: nothing left for the top places`);
  const weights: bigint[] = [];
  const rows: { from: number; to: number }[] = [];
  for (let i = 0; i < top; i++) {
    weights.push((floored ? floor * topWeight : 0n) + spread * TOP_WEIGHTS[i]);
    rows.push({ from: i + 1, to: i + 1 });
  }
  for (const tier of lower) {
    for (let r = tier.from; r <= tier.to; r++) weights.push(tier.tenths * topWeight);
    rows.push({ from: tier.from, to: tier.to });
  }
  return { field, weights, total: poolTenths * topWeight, rows };
}

/**
 * Splits `prizePool` (stroops) among the paid ranks of a field of `field`
 * ranked entries: index 0 is 1st place. Amounts are rounded down and the
 * rounding remainder goes to 1st place, so they always add up to the pool.
 */
export function payouts(field: number, prizePool: bigint): bigint[] {
  const shape = prizeShape(field);
  if (shape.weights.length === 0) return [];
  const amounts = shape.weights.map((w) => (prizePool * w) / shape.total);
  const paid = amounts.reduce((a, b) => a + b, 0n);
  amounts[0] += prizePool - paid;
  return amounts;
}

export interface PrizeRow {
  /** 1-based inclusive rank range. */
  from: number;
  to: number;
  players: number;
  /** Prize per player divided by the entry fee (800 for 800x). */
  multiplier: number;
  /** Prize per player, in stroops. */
  prize: bigint;
  /** prize × players. */
  subtotal: bigint;
  /** Share of the prize pool, in percent (8.89 for 8.89%). */
  poolShare: number;
}

export interface PrizeTable {
  slots: number;
  entryFeeUsd: number;
  gross: bigint;
  platformFee: bigint;
  prizePool: bigint;
  paidPlaces: number;
  rows: PrizeRow[];
}

/** The published prize table of a full tournament. */
export function prizeTable(slots: number, entryFeeUsd: number): PrizeTable {
  const split = poolSplit(slots, entryFeeUsd);
  const fee = feeStroops(entryFeeUsd);
  const shape = prizeShape(slots);
  const amounts = payouts(slots, split.prizePool);
  const rows = shape.rows.map(({ from, to }) => {
    const prize = amounts[from - 1];
    const players = to - from + 1;
    const subtotal = prize * BigInt(players);
    return {
      from,
      to,
      players,
      multiplier: Number((prize * 10_000n) / fee) / 10_000,
      prize,
      subtotal,
      poolShare: split.prizePool === 0n ? 0 : (Number(subtotal) / Number(split.prizePool)) * 100,
    };
  });
  return {
    slots,
    entryFeeUsd,
    gross: split.gross,
    platformFee: split.platformFee,
    prizePool: split.prizePool,
    paidPlaces: shape.weights.length,
    rows,
  };
}

/** The prize of `rank` (1-based) in a ranked field, or 0 when it is not paid. */
export function prizeForRank(amounts: readonly bigint[], rank: number): bigint {
  return amounts[rank - 1] ?? 0n;
}
