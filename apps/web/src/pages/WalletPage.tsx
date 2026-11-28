import { useQuery } from '@tanstack/react-query';
import { stroopsToNumber, type Claim } from '@und3r/core';
import { Check, Copy, Droplets, Gift, RotateCcw, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { PageTitle } from '@/components/layout/AppShell';
import { TournamentCard } from '@/components/tournament/TournamentCard';
import { GRID } from '@/pages/HomePage';
import { Button, EmptyState, PageLoader, SectionHeader } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { useClaim, useFaucet } from '@/lib/actions';
import { api } from '@/lib/api';
import { formatCount, formatUsd, shortAddress } from '@/lib/format';
import { useSession } from '@/lib/session';

function ClaimRow({ claim }: { claim: Claim }) {
  const { m, locale } = useI18n();
  const collect = useClaim();
  const prize = claim.kind === 'prize';
  return (
    <li className="flex items-center gap-3 px-4 py-3.5">
      <span
        className={
          prize
            ? 'grid size-12 shrink-0 place-items-center rounded-2xl border-[2.5px] border-ink bg-mint text-ink'
            : 'grid size-12 shrink-0 place-items-center rounded-2xl border-[2.5px] border-ink bg-rose-soft text-ink'
        }
      >
        {prize ? <Gift className="size-5" /> : <RotateCcw className="size-5" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] font-semibold text-slate">
          {prize ? m.wallet.prize : m.wallet.refund}
        </p>
        <Link
          to={`/t/${claim.tournamentId}`}
          className="block truncate font-display text-[17px] font-semibold hover:text-iris-deep"
        >
          {claim.tournamentTitle}
        </Link>
      </div>
      <span className="text-[16px] font-display font-semibold tabular-nums">
        {formatUsd(claim.amount, locale)}
      </span>
      {claim.status === 'available' ? (
        <Button
          size="sm"
          variant="go"
          busy={collect.isPending}
          onClick={() => collect.mutate({ tournamentId: claim.tournamentId, amount: claim.amount })}
        >
          {m.wallet.claim}
        </Button>
      ) : (
        <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-ok">
          <Check className="size-4" />
          {m.wallet.claimed}
        </span>
      )}
    </li>
  );
}

export function WalletPage() {
  const { m, f, locale } = useI18n();
  const { user, config } = useSession();
  const [copied, setCopied] = useState(false);
  const balance = useQuery({ queryKey: ['me', 'balance'], queryFn: api.balance, enabled: !!user });
  const claims = useQuery({ queryKey: ['me', 'claims'], queryFn: api.claims, enabled: !!user });
  const mine = useQuery({
    queryKey: ['me', 'tournaments', 'all'],
    queryFn: () => api.tournaments({ status: 'all', mine: 1 }),
    enabled: !!user,
  });
  const faucet = useFaucet();

  if (!user) return <Navigate to="/sign-in?next=/wallet" replace />;

  const copy = async () => {
    await navigator.clipboard.writeText(user.address);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div>
      <PageTitle title={m.wallet.title} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_380px] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-6">
          <section className="night relative overflow-hidden rounded-(--radius-panel) border-[3px] border-ink p-6 text-white shadow-[6px_6px_0_0_var(--color-iris)] sm:p-8">
            <div className="relative">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-white/70">
                <Wallet className="size-4" />
                {m.wallet.balance}
              </div>
              {balance.isPending ? (
                <div className="mt-3 h-12 w-48 animate-pulse rounded-xl bg-white/10" />
              ) : (
                <p className="mt-2 font-display text-[52px] leading-none font-semibold tabular-nums sm:text-[64px]">
                  {formatUsd(balance.data?.usdc ?? '0', locale)}
                  <span className="ml-2 text-[18px] font-semibold text-iris">{m.common.token}</span>
                </p>
              )}
              {balance.data && (
                <p className="mt-2 text-[13px] text-white/60">
                  {f(m.wallet.xlm, { n: formatCount(stroopsToNumber(balance.data.xlm), locale) })}
                </p>
              )}
              <div className="mt-6 flex items-center justify-between gap-3 rounded-2xl border-2 border-white/20 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[12px] text-white/60">{m.wallet.address}</p>
                  <p className="truncate font-mono text-[14px]" title={user.address}>
                    {shortAddress(user.address)}
                  </p>
                </div>
                <button
                  onClick={copy}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border-[2.5px] border-ink bg-iris px-4 font-display text-[14px] font-medium text-ink shadow-[3px_3px_0_0_#000] active:translate-x-[3px] active:translate-y-[3px] active:shadow-none"
                >
                  {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                  {copied ? m.common.copied : m.common.copy}
                </button>
              </div>
            </div>
          </section>

          <section>
            <SectionHeader title={m.wallet.claims} />
            {claims.isPending ? (
              <PageLoader />
            ) : claims.data?.items.length ? (
              <ul className="panel divide-y-2 divide-ink/10 overflow-hidden">
                {claims.data.items.map((c) => (
                  <ClaimRow key={`${c.tournamentId}-${c.kind}`} claim={c} />
                ))}
              </ul>
            ) : (
              <EmptyState icon={<Gift className="size-8" />}>{m.wallet.claimsEmpty}</EmptyState>
            )}
          </section>
        </div>

        <div className="flex flex-col gap-6">
          {config?.faucet && (
            <section className="panel p-6">
              <span className="mb-3 grid size-12 place-items-center rounded-2xl border-[2.5px] border-ink bg-pastel-sky text-ink">
                <Droplets className="size-5" />
              </span>
              <h2 className="text-[22px] font-semibold">{m.wallet.faucetTitle}</h2>
              <p className="mt-1 text-[14px] text-slate">
                {balance.data && !balance.data.accountExists
                  ? m.wallet.noAccount
                  : m.wallet.faucetBody}
              </p>
              <Button
                variant="go"
                block
                className="mt-4"
                busy={faucet.isPending}
                onClick={() => faucet.mutate()}
              >
                {faucet.isPending ? m.wallet.faucetWorking : m.wallet.faucetCta}
              </Button>
            </section>
          )}
        </div>
      </div>

      {!!mine.data?.items.length && (
        <section className="mt-8">
          <SectionHeader title={m.wallet.myTournaments} />
          <div className={GRID}>
            {mine.data.items.map((t) => (
              <TournamentCard key={t.id} t={t} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
