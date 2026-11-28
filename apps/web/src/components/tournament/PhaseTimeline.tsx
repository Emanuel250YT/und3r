import type { Tournament } from '@und3r/core';
import { Check } from 'lucide-react';
import { cx } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { formatCount, formatDate } from '@/lib/format';

const ORDER = ['open', 'submission', 'voting', 'finished'] as const;

function stageIndex(status: Tournament['status']): number {
  if (status === 'finalizing') return 3;
  if (status === 'cancelled') return -1;
  return ORDER.indexOf(status as (typeof ORDER)[number]);
}

/** The four stages, in order; the current one highlighted. */
export function PhaseTimeline({ t }: { t: Tournament }) {
  const { m, f, locale } = useI18n();
  const current = stageIndex(t.status);
  const hint = (stage: (typeof ORDER)[number]) => {
    switch (stage) {
      case 'open':
        return t.registrationDeadline
          ? f(m.tournament.phaseHint.openDeadline, {
              date: formatDate(t.registrationDeadline, locale),
              min: formatCount(t.minEntries, locale),
            })
          : f(m.tournament.phaseHint.open, { min: formatCount(t.minEntries, locale) });
      case 'submission':
        return t.submissionEndsAt
          ? f(m.tournament.until, { date: formatDate(t.submissionEndsAt, locale) })
          : f(m.tournament.phaseHint.submission, { hours: t.submissionHours });
      case 'voting':
        return t.votingEndsAt
          ? f(m.tournament.until, { date: formatDate(t.votingEndsAt, locale) })
          : f(m.tournament.phaseHint.voting, { hours: t.votingHours });
      case 'finished':
        return m.tournament.phaseHint.finished;
    }
  };
  return (
    <ol className="relative grid gap-0">
      {ORDER.map((stage, i) => {
        const done = current > i || t.status === 'finished';
        const active = current === i && t.status !== 'finished';
        return (
          <li key={stage} className="relative flex gap-3 pb-5 last:pb-0">
            {i < ORDER.length - 1 && (
              <span
                aria-hidden
                className={cx(
                  'absolute top-8 bottom-0 left-[14.5px] w-[3px] rounded-full',
                  done ? 'bg-ink' : 'bg-ink/15',
                )}
              />
            )}
            <span
              className={cx(
                'relative z-10 grid size-8 shrink-0 place-items-center rounded-full text-[13px] font-display font-semibold',
                'border-[2.5px]',
                done && 'border-ink bg-mint text-ink',
                active && 'border-ink bg-iris text-ink shadow-[2px_2px_0_0_var(--color-ink)]',
                !done && !active && 'border-ink/25 bg-white text-haze',
              )}
            >
              {done ? <Check className="size-4" strokeWidth={3} /> : i + 1}
            </span>
            <div className="pt-1">
              <div
                className={cx(
                  'font-display text-[16px] font-semibold',
                  !done && !active && 'text-slate',
                )}
              >
                {m.tournament.phase[stage]}
              </div>
              <div className="text-[13px] text-slate">{hint(stage)}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
