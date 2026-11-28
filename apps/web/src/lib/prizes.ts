import { prizeTable, type PrizeTable } from '@und3r/core';

const cache = new Map<string, PrizeTable>();

/** The published prize table of a full tournament, memoised per size and fee. */
export function cachedPrizeTable(slots: number, entryFeeUsd: number): PrizeTable {
  const key = `${slots}:${entryFeeUsd}`;
  let table = cache.get(key);
  if (!table) {
    table = prizeTable(slots, entryFeeUsd);
    cache.set(key, table);
  }
  return table;
}
