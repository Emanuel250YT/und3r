import { describe, expect, it } from 'vitest';
import { decimalToStroops, stroopsToDecimal } from '@/money';
import { maxEntriesPerUser, minEntriesToStart, poolSplit, SLOT_SIZES } from '@/rules';

describe('maxEntriesPerUser', () => {
  it('is 1% of the slots, never below one', () => {
    expect([50, 100, 250, 500, 1000, 1500, 2500, 5000, 10000].map(maxEntriesPerUser)).toEqual([
      1, 1, 2, 5, 10, 15, 25, 50, 100,
    ]);
  });
});

describe('minEntriesToStart', () => {
  it('is 80% of the slots, rounded up', () => {
    expect(SLOT_SIZES.map(minEntriesToStart)).toEqual([
      40, 80, 200, 400, 800, 1200, 2000, 4000, 8000,
    ]);
    expect(minEntriesToStart(51)).toBe(41);
  });
});

describe('poolSplit', () => {
  it('keeps 10% for the platform', () => {
    expect(poolSplit(100, 25)).toEqual({
      gross: 2_500n * 10_000_000n,
      platformFee: 250n * 10_000_000n,
      prizePool: 2_250n * 10_000_000n,
    });
  });
});

describe('money', () => {
  it('converts both ways', () => {
    expect(stroopsToDecimal(12_500_000n)).toBe('1.25');
    expect(stroopsToDecimal('90000000000')).toBe('9000');
    expect(stroopsToDecimal(1n)).toBe('0.0000001');
    expect(decimalToStroops('1.25')).toBe(12_500_000n);
    expect(decimalToStroops('9000')).toBe(90_000_000_000n);
    expect(() => decimalToStroops('0.00000001')).toThrow();
  });
});
