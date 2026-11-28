import { describe, expect, it } from 'vitest';
import { paidPlaces, payouts, prizeShape, prizeTable } from '@/prizes';
import { ENTRY_FEES_USD, SLOT_SIZES, feeStroops, poolSplit } from '@/rules';

const USD = 10_000_000n;

describe('prizeTable', () => {
  it('reproduces the published 10,000-entry table at $10', () => {
    const table = prizeTable(10_000, 10);
    expect(table.gross).toBe(100_000n * USD);
    expect(table.platformFee).toBe(10_000n * USD);
    expect(table.prizePool).toBe(90_000n * USD);
    expect(table.paidPlaces).toBe(5_000);
    expect(
      table.rows.map((r) => [
        r.from,
        r.to,
        r.players,
        r.multiplier,
        r.prize / USD,
        r.subtotal / USD,
      ]),
    ).toEqual([
      [1, 1, 1, 800, 8000n, 8000n],
      [2, 2, 1, 450, 4500n, 4500n],
      [3, 3, 1, 300, 3000n, 3000n],
      [4, 4, 1, 250, 2500n, 2500n],
      [5, 5, 1, 200, 2000n, 2000n],
      [6, 10, 5, 40, 400n, 2000n],
      [11, 25, 15, 20, 200n, 3000n],
      [26, 50, 25, 10, 100n, 2500n],
      [51, 100, 50, 5, 50n, 2500n],
      [101, 250, 150, 3, 30n, 4500n],
      [251, 500, 250, 2, 20n, 5000n],
      [501, 1000, 500, 1.5, 15n, 7500n],
      [1001, 2500, 1500, 1.2, 12n, 18000n],
      [2501, 5000, 2500, 1, 10n, 25000n],
    ]);
    expect(table.rows.map((r) => r.poolShare.toFixed(2))).toEqual([
      '8.89',
      '5.00',
      '3.33',
      '2.78',
      '2.22',
      '2.22',
      '3.33',
      '2.78',
      '2.78',
      '5.00',
      '5.56',
      '8.33',
      '20.00',
      '27.78',
    ]);
  });

  it('pays a 50-entry tournament top-heavy', () => {
    const table = prizeTable(50, 1);
    expect(table.paidPlaces).toBe(25);
    expect(table.rows.map((r) => [r.from, r.to, r.multiplier])).toEqual([
      [1, 1, 9.44],
      [2, 2, 5.31],
      [3, 3, 3.54],
      [4, 4, 2.95],
      [5, 5, 2.36],
      [6, 12, 1.2],
      [13, 25, 1],
    ]);
  });

  it.each(SLOT_SIZES.flatMap((slots) => ENTRY_FEES_USD.map((fee) => [slots, fee] as const)))(
    'adds up to the pool for %i slots at $%i',
    (slots, fee) => {
      const table = prizeTable(slots, fee);
      expect(table.rows.reduce((s, r) => s + r.subtotal, 0n)).toBe(table.prizePool);
      expect(table.prizePool).toBe((feeStroops(fee) * BigInt(slots) * 9n) / 10n);
      expect(table.paidPlaces).toBe(slots / 2);
      // every paid place at least gets its entry back in a full tournament
      for (const row of table.rows) expect(row.prize).toBeGreaterThanOrEqual(feeStroops(fee));
    },
  );
});

describe('prizeShape', () => {
  it('works for every field size up to 10,000', () => {
    const problems: string[] = [];
    for (let field = 1; field <= 10_000; field++) {
      const shape = prizeShape(field);
      const w = shape.weights;
      if (w.length !== paidPlaces(field)) problems.push(`${field}: paid ${w.length}`);
      if (w.reduce((a, b) => a + b, 0n) !== shape.total) problems.push(`${field}: total`);
      for (let i = 1; i < w.length; i++) {
        // a better place never pays less; 1st to 6th are strictly ordered
        if (i < 6 ? w[i - 1] <= w[i] : w[i - 1] < w[i]) problems.push(`${field}: rank ${i + 1}`);
      }
      const covered = shape.rows.reduce((n, r) => n + (r.to - r.from + 1), 0);
      if (covered !== w.length) problems.push(`${field}: rows cover ${covered}`);
    }
    expect(problems).toEqual([]);
  });

  it('pays nobody in an empty field and everything to a lone entry', () => {
    expect(payouts(0, 1000n)).toEqual([]);
    expect(payouts(1, 1000n)).toEqual([1000n]);
  });
});

describe('payouts', () => {
  it('always distributes the whole pool, the remainder to 1st', () => {
    for (const field of [2, 3, 7, 49, 50, 333, 1499, 4999]) {
      const pool = poolSplit(1500, 25).prizePool + 7n;
      const amounts = payouts(field, pool);
      expect(amounts.reduce((a, b) => a + b, 0n)).toBe(pool);
      expect(amounts[0]).toBeGreaterThan(amounts[1] ?? 0n);
    }
  });

  it('shares the full pool among a smaller ranked field', () => {
    const pool = poolSplit(100, 10).prizePool;
    const amounts = payouts(80, pool);
    expect(amounts.length).toBe(40);
    expect(amounts.reduce((a, b) => a + b, 0n)).toBe(pool);
  });
});
