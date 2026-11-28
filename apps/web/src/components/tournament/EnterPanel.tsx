import { useQuery } from '@tanstack/react-query';
import { feeStroops, type MyTournamentState, type Tournament } from '@und3r/core';
import { Minus, Plus, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { useEnter } from '@/lib/actions';
import { api } from '@/lib/api';
import { formatDollars } from '@/lib/format';
import { useSession } from '@/lib/session';

/** Buying entries in an open tournament: a stepper capped by free slots and the 1% rule. */
export function EnterPanel({ t, me }: { t: Tournament; me: MyTournamentState | null }) {
  const { m, f } = useI18n();
  const { user } = useSession();
  const { locale } = useI18n();
  const enter = useEnter(t.id);
  const balance = useQuery({ queryKey: ['me', 'balance'], queryFn: api.balance, enabled: !!user });
  const held = me?.entries ?? 0;
  const max = Math.max(0, Math.min(t.maxPerUser - held, t.slots - t.entriesCount));
  const [count, setCount] = useState(1);
  const n = Math.min(Math.max(1, count), Math.max(1, max));

  if (!user) {
    return (
      <div className="rounded-(--radius-card) border-[2.5px] border-ink bg-iris-soft p-5">
        <p className="mb-3 text-[15px] font-semibold">{m.tournament.signInToEnter}</p>
        <ButtonLink to={`/sign-in?next=/t/${t.id}`} variant="dark" block>
          {m.nav.signIn}
        </ButtonLink>
      </div>
    );
  }
  if (t.entriesCount >= t.slots) {
    return (
      <p className="rounded-(--radius-card) border-[2.5px] border-ink bg-iris-soft p-5 text-[15px] font-semibold">
        {m.enter.full}
      </p>
    );
  }
  if (max === 0) {
    return (
      <p className="rounded-(--radius-card) border-[2.5px] border-ink bg-iris-soft p-5 text-[15px] font-semibold">
        {m.enter.capReached}
      </p>
    );
  }

  const total = feeStroops(t.entryFeeUsd) * BigInt(n);
  const short = balance.data ? BigInt(balance.data.usdc) < total : false;

  return (
    <div className="rounded-(--radius-card) border-[2.5px] border-ink bg-iris-soft p-5">
      <h3 className="text-[20px] font-semibold">{m.enter.title}</h3>
      <p className="mt-0.5 text-[13px] text-slate">{f(m.enter.countHint, { n: t.maxPerUser })}</p>
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-[14px] font-semibold text-slate">{m.enter.count}</span>
        <div className="flex items-center gap-1 rounded-full border-[2.5px] border-ink bg-white p-1 shadow-[3px_3px_0_0_var(--color-ink)]">
          <button
            aria-label="−1"
            disabled={n <= 1 || enter.isPending}
            onClick={() => setCount(n - 1)}
            className="grid size-9 place-items-center rounded-full text-ink transition hover:bg-mist disabled:text-haze"
          >
            <Minus className="size-4" strokeWidth={3} />
          </button>
          <output
            className="w-9 text-center text-[17px] font-display font-semibold tabular-nums"
            aria-live="polite"
          >
            {n}
          </output>
          <button
            aria-label="+1"
            disabled={n >= max || enter.isPending}
            onClick={() => setCount(n + 1)}
            className="grid size-9 place-items-center rounded-full text-ink transition hover:bg-mist disabled:text-haze"
          >
            <Plus className="size-4" strokeWidth={3} />
          </button>
        </div>
      </div>
      <div className="mt-3 flex items-baseline justify-between border-t-2 border-dashed border-ink/30 pt-3">
        <span className="text-[14px] font-semibold text-slate">{m.enter.total}</span>
        <span className="text-[22px] font-display font-semibold tabular-nums">
          {formatDollars(t.entryFeeUsd * n, locale)}
        </span>
      </div>
      {short ? (
        <div className="mt-4 rounded-(--radius-tile) border-2 border-ink bg-white p-4 text-[14px]">
          <p className="font-semibold">{m.enter.noFunds}</p>
          <Link to="/wallet" className="mt-1 inline-block font-bold text-iris">
            {m.enter.getFunds}
          </Link>
        </div>
      ) : (
        <Button
          variant="go"
          size="lg"
          block
          className="mt-4"
          busy={enter.isPending}
          onClick={() => enter.mutate(n)}
        >
          {enter.isPending
            ? m.enter.working
            : f(m.enter.cta, { amount: formatDollars(t.entryFeeUsd * n, locale) })}
        </Button>
      )}
      <p className="mt-3 flex items-start gap-2 text-[13px] font-semibold text-slate">
        <ShieldCheck
          className="mt-px size-4 shrink-0 text-iris-deep"
          strokeWidth={2.4}
          aria-hidden
        />
        {m.enter.refundNote}
      </p>
    </div>
  );
}
