import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Ballot, BallotCard, VoteValue } from '@und3r/core';
import { ArrowLeft, ArrowRight, Heart, PartyPopper, Undo2, X } from 'lucide-react';
import { AnimatePresence, motion, useMotionValue, useTransform, type PanInfo } from 'motion/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { CategoryChip } from '@/components/tournament/bits';
import { ACCENT_STYLES } from '@/components/tournament/category-style';
import { useToast } from '@/components/ui/Toaster';
import {
  Button,
  ButtonLink,
  EmptyState,
  PageLoader,
  ProgressBar,
  cx,
} from '@/components/ui/primitives';
import { VoteCardView } from '@/components/vote/VoteCardView';
import { useI18n } from '@/i18n';
import { ApiError, api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatRelative } from '@/lib/format';

const SWIPE_DISTANCE = 110;

/** Exit direction: 1 = yes (right), -1 = no (left), 0 = skipped (fades up). */
const CARD_VARIANTS = {
  enter: { scale: 0.95, y: 14, opacity: 0.6 },
  center: { scale: 1, y: 0, x: 0, opacity: 1 },
  exit: (dir: number) =>
    dir === 0
      ? { y: -30, opacity: 0, transition: { duration: 0.2 } }
      : { x: dir * 520, rotate: dir * 18, opacity: 0, transition: { duration: 0.28 } },
};

function firstUnvoted(cards: BallotCard[], from = 0): number {
  for (let i = from; i < cards.length; i++) if (!cards[i].vote) return i;
  for (let i = 0; i < from; i++) if (!cards[i].vote) return i;
  return -1;
}

function SwipeCard({
  card,
  onVote,
  exitDir,
}: {
  card: BallotCard;
  onVote: (v: VoteValue) => void;
  exitDir: number;
}) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-240, 240], [-12, 12]);
  const yes = useTransform(x, [20, SWIPE_DISTANCE], [0, 1]);
  const no = useTransform(x, [-SWIPE_DISTANCE, -20], [1, 0]);
  const onDragEnd = (_: unknown, info: PanInfo) => {
    const dx = info.offset.x + info.velocity.x * 0.15;
    if (dx > SWIPE_DISTANCE) onVote('yes');
    else if (dx < -SWIPE_DISTANCE) onVote('no');
  };
  return (
    <motion.div
      className="absolute inset-0 touch-pan-y"
      style={{ x, rotate }}
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.9}
      onDragEnd={onDragEnd}
      custom={exitDir}
      variants={CARD_VARIANTS}
      initial="enter"
      animate="center"
      exit="exit"
      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
    >
      <VoteCardView
        author={card.author}
        title={card.title}
        tags={card.tags}
        media={card.media}
        playable
        className="h-full"
      />
      <motion.div
        aria-hidden
        style={{ opacity: yes }}
        className="pointer-events-none absolute top-20 left-7 grid size-24 rotate-[-12deg] place-items-center rounded-full border-[3px] border-ink bg-mint text-white shadow-[4px_4px_0_0_var(--color-ink)]"
      >
        <Heart className="size-12 fill-white stroke-ink" strokeWidth={2} />
      </motion.div>
      <motion.div
        aria-hidden
        style={{ opacity: no }}
        className="pointer-events-none absolute top-20 right-7 grid size-24 rotate-[12deg] place-items-center rounded-full border-[3px] border-ink bg-rose text-white shadow-[4px_4px_0_0_var(--color-ink)]"
      >
        <X className="size-10" strokeWidth={3} />
      </motion.div>
    </motion.div>
  );
}

function RoundButton({
  label,
  onClick,
  disabled,
  big,
  tone,
  children,
  pressed,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  big?: boolean;
  tone: 'plain' | 'no' | 'yes';
  children: React.ReactNode;
  pressed?: boolean;
}) {
  return (
    <div className="flex flex-col items-center gap-1.5">
      <button
        aria-label={label}
        aria-pressed={pressed}
        onClick={onClick}
        disabled={disabled}
        className={cx(
          'grid place-items-center rounded-full border-[3px] border-ink shadow-[3px_3px_0_0_var(--color-ink)] transition-[translate,box-shadow] duration-100 active:translate-x-[3px] active:translate-y-[3px] active:shadow-none disabled:opacity-40',
          big ? 'size-[74px]' : 'size-[52px]',
          tone === 'plain' && 'bg-white text-ink',
          tone === 'no' && (pressed ? 'bg-rose text-white' : 'bg-white text-rose'),
          tone === 'yes' && (pressed ? 'bg-iris text-white' : 'bg-mint text-white'),
        )}
      >
        {children}
      </button>
      <span className="font-display text-[14px] font-medium text-ink">{label}</span>
    </div>
  );
}

export function VotePage() {
  const { id = '' } = useParams();
  const { m, f, locale } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ['tournament', id], queryFn: () => api.tournament(id) });
  const ballot = useQuery({
    queryKey: ['tournament', id, 'ballot'],
    queryFn: () => api.ballot(id),
    retry: false,
  });

  const cards = useMemo(() => ballot.data?.cards ?? [], [ballot.data]);
  const [index, setIndex] = useState<number | null>(null);
  const [exitDir, setExitDir] = useState(1);

  // start at the first card without a vote
  useEffect(() => {
    if (index === null && ballot.data) {
      const first = firstUnvoted(ballot.data.cards);
      setIndex(first === -1 ? ballot.data.cards.length : first);
    }
  }, [ballot.data, index]);

  const setBallot = (next: Ballot) => qc.setQueryData(['tournament', id, 'ballot'], next);

  const vote = useMutation({
    mutationFn: ({ entryId, value }: { entryId: string; value: VoteValue }) =>
      api.vote(id, entryId, value),
    onMutate: ({ entryId, value }) => {
      const prev = qc.getQueryData<Ballot>(['tournament', id, 'ballot']);
      if (prev) {
        setBallot({
          ...prev,
          voted: prev.voted + (prev.cards.find((c) => c.entryId === entryId)?.vote ? 0 : 1),
          cards: prev.cards.map((c) => (c.entryId === entryId ? { ...c, vote: value } : c)),
        });
      }
      return { prev };
    },
    onSuccess: (next) => setBallot(next),
    onError: (err, _v, ctx) => {
      if (ctx?.prev) setBallot(ctx.prev);
      toast.error(errorMessage(err, m));
    },
  });

  const more = useMutation({
    mutationFn: () => api.moreBallot(id),
    onSuccess: (next) => {
      setBallot(next);
      const first = firstUnvoted(next.cards);
      setIndex(first === -1 ? next.cards.length : first);
    },
    onError: (err) => toast.error(errorMessage(err, m)),
  });

  const current = index !== null && index < cards.length ? cards[index] : null;

  const advanceAfter = useCallback((from: number, updated: BallotCard[]) => {
    const next = firstUnvoted(updated, from + 1);
    setIndex(next === -1 ? updated.length : next);
  }, []);

  const cast = useCallback(
    (value: VoteValue) => {
      if (!current || index === null) return;
      setExitDir(value === 'yes' ? 1 : -1);
      vote.mutate({ entryId: current.entryId, value });
      const updated = cards.map((c, i) => (i === index ? { ...c, vote: value } : c));
      advanceAfter(index, updated);
    },
    [advanceAfter, cards, current, index, vote],
  );

  const prev = useCallback(() => {
    if (index === null || index === 0) return;
    setExitDir(0);
    setIndex(Math.min(index, cards.length) - 1);
  }, [cards.length, index]);

  const next = useCallback(() => {
    if (index === null || index >= cards.length) return;
    setExitDir(0);
    if (index + 1 < cards.length) setIndex(index + 1);
    else advanceAfter(index, cards);
  }, [advanceAfter, cards, index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight') cast('yes');
      else if (e.key === 'ArrowLeft') cast('no');
      else if (e.key === 'ArrowUp') prev();
      else if (e.key === 'ArrowDown') next();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cast, next, prev]);

  const t = detail.data?.tournament;
  const back = (
    <Link
      to={`/t/${id}`}
      aria-label={m.common.back}
      className="grid size-12 shrink-0 place-items-center rounded-full border-[2.5px] border-ink bg-white shadow-[3px_3px_0_0_var(--color-ink)]"
    >
      <ArrowLeft className="size-5" />
    </Link>
  );

  if (ballot.isPending || detail.isPending) return <PageLoader />;
  if (ballot.error) {
    const code = ballot.error instanceof ApiError ? ballot.error.code : '';
    return (
      <div className="mx-auto max-w-md pt-4">
        {back}
        <div className="mt-6">
          <EmptyState icon={<Heart className="size-8" />}>
            {code === 'not_participant'
              ? m.vote.notParticipant
              : code === 'phase_closed'
                ? m.vote.closed
                : errorMessage(ballot.error, m)}
          </EmptyState>
        </div>
      </div>
    );
  }

  const data = ballot.data!;
  const position = index === null ? 0 : Math.min(index + 1, cards.length);

  const keys: [string, string][] = [
    ['←', m.vote.no],
    ['→', m.vote.yes],
    ['↑', m.vote.prev],
    ['↓', m.vote.next],
  ];

  return (
    <div className="mx-auto grid max-w-md gap-10 lg:max-w-none lg:grid-cols-[minmax(260px,340px)_minmax(0,540px)_minmax(260px,340px)] lg:justify-center lg:pt-4">
      <aside className="hidden flex-col gap-6 lg:flex">
        {t && (
          <section
            className="panel p-6"
            style={{ background: ACCENT_STYLES[t.category.accent].surface }}
          >
            <CategoryChip category={t.category} className="bg-white!" />
            <p className="mt-4 text-[13px] font-bold text-slate">{m.tournament.theme}</p>
            <p className="font-display text-[26px] leading-tight font-semibold">«{t.theme}»</p>
          </section>
        )}
        <section className="panel p-6">
          <p className="font-display text-[44px] leading-none font-semibold tabular-nums">
            {data.voted}
            <span className="text-[24px] text-slate">/{data.assigned}</span>
          </p>
          <ProgressBar value={data.voted} max={Math.max(1, data.assigned)} className="mt-4" />
          {t?.votingEndsAt && (
            <p className="mt-3 text-[14px] font-semibold text-slate">
              {f(m.vote.endsIn, { when: formatRelative(t.votingEndsAt, locale) })}
            </p>
          )}
        </section>
      </aside>

      <div className="flex min-h-[calc(100dvh-2rem)] flex-col lg:min-h-0">
        <header className="flex items-center gap-3 pb-4">
          {back}
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-[18px] font-semibold">{t?.title}</p>
            <p className="text-[12.5px] text-slate">
              {t?.votingEndsAt
                ? f(m.vote.endsIn, { when: formatRelative(t.votingEndsAt, locale) })
                : null}
            </p>
          </div>
          <span className="shrink-0 rounded-full border-[2.5px] border-ink bg-white px-3.5 py-1.5 font-display text-[15px] font-semibold tabular-nums shadow-[3px_3px_0_0_var(--color-ink)]">
            {data.voted}/{data.assigned}
          </span>
        </header>
        <ProgressBar
          value={data.voted}
          max={Math.max(1, data.assigned)}
          className="mb-4 lg:hidden"
        />

        {current ? (
          <>
            <p className="sr-only" aria-live="polite">
              {f(m.vote.progress, { n: position, total: cards.length })}
            </p>
            <div className="relative flex-1" style={{ minHeight: 'min(72dvh, 640px)' }}>
              {index !== null && index + 1 < cards.length && (
                <div className="absolute inset-0 translate-y-3 scale-[0.95] opacity-60" aria-hidden>
                  <VoteCardView
                    author={cards[index + 1].author}
                    title={cards[index + 1].title}
                    tags={cards[index + 1].tags}
                    media={cards[index + 1].media}
                    className="h-full"
                  />
                </div>
              )}
              <AnimatePresence custom={exitDir} initial={false}>
                <SwipeCard key={current.entryId} card={current} onVote={cast} exitDir={exitDir} />
              </AnimatePresence>
            </div>
            <div className="mt-5 flex items-start justify-between px-2">
              <RoundButton label={m.vote.prev} onClick={prev} disabled={!index} tone="plain">
                <Undo2 className="size-5" />
              </RoundButton>
              <RoundButton
                label={m.vote.no}
                onClick={() => cast('no')}
                big
                tone="no"
                pressed={current.vote === 'no'}
              >
                <X className="size-9" strokeWidth={3.2} />
              </RoundButton>
              <RoundButton
                label={m.vote.yes}
                onClick={() => cast('yes')}
                big
                tone="yes"
                pressed={current.vote === 'yes'}
              >
                <Heart className="size-9 fill-white stroke-ink" strokeWidth={2.2} />
              </RoundButton>
              <RoundButton label={m.vote.next} onClick={next} tone="plain">
                <ArrowRight className="size-5" />
              </RoundButton>
            </div>
            <p className="mt-4 hidden text-center text-[13px] font-semibold text-slate sm:block lg:hidden">
              {m.vote.swipeHint}
            </p>
          </>
        ) : (
          <div className="panel mt-4 flex flex-col items-center px-6 py-10 text-center">
            <span className="mb-4 grid size-20 place-items-center rounded-full border-[3px] border-ink bg-mint text-ink shadow-[4px_4px_0_0_var(--color-ink)]">
              <PartyPopper className="size-8" />
            </span>
            <h2 className="text-[22px] font-display font-semibold">{m.vote.doneTitle}</h2>
            <p className="mt-1 text-[15px] text-slate">
              {data.remaining > 0 ? f(m.vote.doneBody, { n: data.remaining }) : m.vote.doneBodyAll}
            </p>
            <div className="mt-6 flex w-full flex-col gap-2.5">
              {data.remaining > 0 && (
                <Button
                  variant="go"
                  size="lg"
                  block
                  busy={more.isPending}
                  onClick={() => more.mutate()}
                >
                  {m.vote.more}
                </Button>
              )}
              {cards.length > 0 && (
                <Button variant="soft" block onClick={() => setIndex(cards.length - 1)}>
                  {m.vote.prev}
                </Button>
              )}
              <ButtonLink to={`/t/${id}`} variant="ghost" block>
                {m.common.back}
              </ButtonLink>
            </div>
          </div>
        )}
      </div>

      <aside className="hidden flex-col gap-6 lg:flex">
        <section className="panel p-6">
          <h2 className="text-[22px] font-semibold">{m.vote.shortcuts}</h2>
          <ul className="mt-4 flex flex-col gap-3">
            {keys.map(([key, label]) => (
              <li
                key={key}
                className="flex items-center gap-3 font-display text-[17px] font-medium"
              >
                <kbd className="grid size-10 place-items-center rounded-xl border-[2.5px] border-ink bg-white font-display text-[18px] shadow-[0_3px_0_0_var(--color-ink)]">
                  {key}
                </kbd>
                {label}
              </li>
            ))}
          </ul>
          <p className="mt-5 text-[14px] font-semibold text-slate">{m.vote.swipeHint}</p>
        </section>
      </aside>
    </div>
  );
}
