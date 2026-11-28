import { prizeField, type Tournament } from '@und3r/core';
import { Link } from 'react-router';
import { CategoryArt, CategoryChip, PhotoStack, StatusPill } from '@/components/tournament/bits';
import { ProgressBar, cx } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { formatCount, formatDollars, formatRelative, formatUsd } from '@/lib/format';
import { cachedPrizeTable } from '@/lib/prizes';

export function TournamentCard({ t, className }: { t: Tournament; className?: string }) {
  const { m, f, locale } = useI18n();
  const table = cachedPrizeTable(prizeField(t), t.entryFeeUsd);
  const deadline =
    t.status === 'voting' ? t.votingEndsAt : t.status === 'submission' ? t.submissionEndsAt : null;
  return (
    <Link to={`/t/${t.id}`} className={cx('group panel press block overflow-hidden', className)}>
      <div className="relative h-36 border-b-[2.5px] border-ink">
        <CategoryArt category={t.category} rays={t.status === 'open'} className="absolute inset-0">
          {t.previews.length > 0 && (
            <PhotoStack
              items={t.previews}
              className="absolute inset-x-5 bottom-3 h-[84px] justify-center"
            />
          )}
        </CategoryArt>
        <div className="absolute inset-x-3 top-3 flex items-start justify-between gap-2">
          <CategoryChip category={t.category} className="bg-white!" />
          <StatusPill status={t.status} />
        </div>
      </div>
      <div className="relative bg-white px-5 pt-4 pb-5">
        <h3 className="line-clamp-1 text-[20px] font-semibold">{t.title}</h3>
        <p className="mt-0.5 line-clamp-1 text-[14px] text-slate">«{t.theme}»</p>
        <dl className="mt-4 grid grid-cols-3 gap-2">
          <div>
            <dt className="text-[12px] text-slate">{m.card.entry}</dt>
            <dd className="font-display text-[18px] font-semibold">
              {formatDollars(t.entryFeeUsd, locale)}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-slate">{m.card.pool}</dt>
            <dd className="font-display text-[18px] font-semibold">
              {formatUsd(t.prizePool, locale, { compact: true })}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-slate">{m.card.first}</dt>
            <dd className="font-display text-[18px] font-semibold text-gradient-go">
              {formatUsd(table.rows[0]?.prize ?? 0n, locale, { compact: true })}
            </dd>
          </div>
        </dl>
        {t.status === 'open' ? (
          <div className="mt-4">
            <ProgressBar value={t.entriesCount} max={t.slots} mark={t.minEntries} />
            <p className="mt-1.5 flex justify-between gap-2 text-[12.5px] font-medium text-slate">
              <span>
                {f(m.card.slots, {
                  n: formatCount(t.entriesCount, locale),
                  total: formatCount(t.slots, locale),
                })}
              </span>
              <span className="text-right">
                {f(m.card.startsWith, { n: formatCount(t.minEntries, locale) })}
              </span>
            </p>
          </div>
        ) : deadline ? (
          <p className="mt-4 text-[12.5px] font-medium text-slate">
            {f(m.card.endsIn, { when: formatRelative(deadline, locale) })}
          </p>
        ) : null}
      </div>
    </Link>
  );
}
