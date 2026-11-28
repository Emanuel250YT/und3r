import type { Category, MediaRef, Tournament, TournamentStatus } from '@und3r/core';
import { CircleCheck, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { MediaView } from '@/components/media/MediaView';
import {
  ACCENT_STYLES,
  categoryCover,
  categoryIcon,
  categoryName,
} from '@/components/tournament/category-style';
import { cx } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { formatCount, formatDate } from '@/lib/format';

/**
 * The start rule of an open tournament in one sentence: it starts with at
 * least `minEntries` (80% of the slots), by the deadline when it has one, and
 * entrants get their entry back otherwise.
 */
export function StartRule({ t, className }: { t: Tournament; className?: string }) {
  const { m, f, locale } = useI18n();
  const reached = t.entriesCount >= t.minEntries;
  const vars = {
    min: formatCount(t.minEntries, locale),
    slots: formatCount(t.slots, locale),
    date: t.registrationDeadline ? formatDate(t.registrationDeadline, locale) : '',
  };
  const rule = m.tournament.startRule;
  const text = reached
    ? f(t.registrationDeadline ? rule.reachedDeadline : rule.reached, vars)
    : f(t.registrationDeadline ? rule.deadline : rule.open, vars);
  const Icon = reached ? CircleCheck : ShieldCheck;
  return (
    <p className={cx('flex items-start gap-2 text-[13.5px] font-semibold text-slate', className)}>
      <Icon
        className={cx('mt-px size-4.5 shrink-0', reached ? 'text-ok' : 'text-iris-deep')}
        strokeWidth={2.4}
        aria-hidden
      />
      <span>{text}</span>
    </p>
  );
}

export function CategoryChip({ category, className }: { category: Category; className?: string }) {
  const { m } = useI18n();
  const Icon = categoryIcon(category);
  const style = ACCENT_STYLES[category.accent];
  return (
    <span
      className={cx(
        'inline-flex h-7 items-center gap-1.5 rounded-full border-2 border-ink px-3 font-display text-[13px] font-medium',
        className,
      )}
      style={{ background: style.chip, color: 'var(--color-ink)' }}
    >
      <Icon className="size-3.5" strokeWidth={2.4} style={{ color: style.ink }} aria-hidden />
      {categoryName(category, m)}
    </span>
  );
}

const STATUS_STYLES: Record<TournamentStatus, string> = {
  open: 'bg-mint text-ink',
  submission: 'bg-pastel-sky text-ink',
  voting: 'bg-iris text-ink',
  finalizing: 'bg-gold text-ink',
  finished: 'bg-ink text-white',
  cancelled: 'bg-rose-soft text-ink',
};

export function StatusPill({
  status,
  className,
}: {
  status: TournamentStatus;
  className?: string;
}) {
  const { m } = useI18n();
  return (
    <span
      className={cx(
        'inline-flex h-7 items-center gap-1.5 rounded-full border-2 border-ink px-3 font-display text-[13px] font-medium',
        STATUS_STYLES[status],
        className,
      )}
    >
      {m.status[status]}
    </span>
  );
}

/**
 * A tournament or category cover: the category's photo, darkened under `children` (the works
 * fanned out once they are public). A category without a photo gets a pastel band with its
 * icon as a tilted sticker.
 */
export function CategoryArt({
  category,
  className,
  rays,
  children,
}: {
  category: Category;
  className?: string;
  rays?: boolean;
  children?: ReactNode;
}) {
  const cover = categoryCover(category);
  const style = ACCENT_STYLES[category.accent];
  const covered = Boolean(children);
  if (cover) {
    return (
      <div className={cx('overflow-hidden bg-ink', className ?? 'relative')} aria-hidden>
        <img
          src={cover}
          alt=""
          decoding="async"
          className={cx('absolute inset-0 size-full object-cover', covered && 'opacity-55')}
        />
        {children}
      </div>
    );
  }
  const Icon = categoryIcon(category);
  return (
    <div
      className={cx('overflow-hidden', className ?? 'relative')}
      style={{ background: style.surface }}
      aria-hidden
    >
      {covered ? (
        children
      ) : (
        <>
          {rays && <div className="rays absolute inset-0 opacity-70" />}
          <span
            className="absolute right-[10%] bottom-[-14%] grid aspect-square w-[46%] max-w-40 rotate-[-10deg] place-items-center rounded-[28%] border-[3px] border-ink bg-white shadow-[4px_4px_0_0_var(--color-ink)]"
            style={{ color: style.ink }}
          >
            <Icon className="h-[46%] w-[46%]" strokeWidth={2.2} />
          </span>
          <span className="absolute top-[22%] right-[56%] size-3.5 rounded-full border-2 border-ink bg-white" />
          <span className="absolute top-[42%] right-[66%] size-2 rounded-full bg-ink/70" />
        </>
      )}
    </div>
  );
}

/** Up to four works fanned out like prints on a table; the caller sets the height. */
export function PhotoStack({ items, className }: { items: MediaRef[]; className?: string }) {
  const tilts = ['-rotate-6', 'rotate-3', '-rotate-2', 'rotate-6'];
  return (
    <div className={cx('flex h-28 items-center', className)} aria-hidden>
      {items.slice(0, 4).map((media, i) => (
        <div
          key={`${media.url}-${i}`}
          className={cx(
            'relative aspect-[4/5] h-full shrink-0 overflow-hidden rounded-[16px] bg-mist border-[2.5px] border-ink shadow-[3px_3px_0_0_var(--color-ink)]',
            tilts[i],
            i > 0 && '-ml-4',
            i === 3 && 'max-sm:hidden',
          )}
          style={{ zIndex: 4 - i }}
        >
          <MediaView media={media} alt="" />
        </div>
      ))}
    </div>
  );
}
