import { useState } from 'react';
import { Button } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { formatCount, formatUsd } from '@/lib/format';
import { cachedPrizeTable } from '@/lib/prizes';

const PREVIEW_ROWS = 6;

/**
 * The prize table of a tournament: place, how many players share it, the prize
 * of each. `field` is `prizeField(t)`: the slots while it takes entries, the
 * entries taken once registration closed.
 */
export function PrizeTable({ field, entryFeeUsd }: { field: number; entryFeeUsd: number }) {
  const { m, locale } = useI18n();
  const [all, setAll] = useState(false);
  const table = cachedPrizeTable(field, entryFeeUsd);
  const rows = all ? table.rows : table.rows.slice(0, PREVIEW_ROWS);
  const place = (from: number, to: number) =>
    from === to
      ? `${formatCount(from, locale)}.º`
      : `${formatCount(from, locale)}.º–${formatCount(to, locale)}.º`;

  return (
    <div>
      <div className="overflow-x-auto rounded-(--radius-card) border-[2.5px] border-ink">
        <table className="w-full border-collapse text-left text-[15px] whitespace-nowrap">
          <thead className="border-b-[2.5px] border-ink bg-iris-soft font-display text-[14px] text-ink">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">
                {m.tournament.col.place}
              </th>
              <th scope="col" className="px-3 py-3 text-right font-medium">
                {m.tournament.col.players}
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                {m.tournament.col.prize}
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((row) => (
              <tr key={row.from} className="border-t border-line">
                <th scope="row" className="px-4 py-3 font-medium">
                  {row.from <= 3 ? (
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="grid size-7 place-items-center rounded-full border-2 border-ink font-display text-[12px] font-semibold text-ink"
                        style={{ background: ['#ffc53d', '#dcf1fc', '#ffb88a'][row.from - 1] }}
                      >
                        {row.from}
                      </span>
                      {place(row.from, row.to)}
                    </span>
                  ) : (
                    place(row.from, row.to)
                  )}
                </th>
                <td className="px-3 py-3 text-right text-slate">
                  {formatCount(row.players, locale)}
                </td>
                <td className="px-4 py-3 text-right font-display text-[16px] font-semibold">
                  {formatUsd(row.prize, locale)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.rows.length > PREVIEW_ROWS && (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAll((v) => !v)}>
          {all ? m.tournament.prizesShowLess : m.tournament.prizesShowAll}
        </Button>
      )}
    </div>
  );
}
