import { useQuery } from '@tanstack/react-query';
import { prizeField, type Entry, type TournamentDetail } from '@und3r/core';
import { ArrowLeft, Heart, ImagePlus, Shield, Trophy } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { StageControls } from '@/components/admin/StageControls';
import { MediaView } from '@/components/media/MediaView';
import {
  CategoryArt,
  CategoryChip,
  PhotoStack,
  StartRule,
  StatusPill,
} from '@/components/tournament/bits';
import { EnterPanel } from '@/components/tournament/EnterPanel';
import { PhaseTimeline } from '@/components/tournament/PhaseTimeline';
import { Podium } from '@/components/tournament/Podium';
import { PrizeTable } from '@/components/tournament/PrizeTable';
import {
  Button,
  ButtonLink,
  EmptyState,
  PageLoader,
  ProgressBar,
  Stat,
} from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { useClaim } from '@/lib/actions';
import { api } from '@/lib/api';
import { formatCount, formatDollars, formatUsd } from '@/lib/format';
import { useSession } from '@/lib/session';
import { cachedPrizeTable } from '@/lib/prizes';

function EntryRow({
  entry,
  canSubmit,
  tournamentId,
}: {
  entry: Entry;
  canSubmit: boolean;
  tournamentId: string;
}) {
  const { m, f, locale } = useI18n();
  return (
    <li className="flex items-center gap-3 rounded-(--radius-tile) border-[2.5px] border-ink bg-white p-2.5 pr-3">
      <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-[12px] border-2 border-ink bg-mist text-haze">
        {entry.submission ? (
          <MediaView media={entry.submission.media} alt={entry.submission.title} />
        ) : (
          <ImagePlus className="size-5" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] font-semibold text-slate">
          {f(m.tournament.entryN, { n: entry.number })}
        </p>
        <p className="truncate font-display text-[16px] font-semibold">
          {entry.submission?.title ?? m.tournament.noWorkYet}
        </p>
        {entry.disqualified && (
          <p className="text-[12.5px] font-semibold text-rose">
            {f(m.tournament.disqualified, { reason: entry.disqualifiedReason ?? '' })}
          </p>
        )}
        {entry.rank !== null && (
          <p className="flex gap-2 text-[12.5px] font-semibold text-iris-deep">
            <span>{f(m.tournament.rank, { n: formatCount(entry.rank, locale) })}</span>
            {entry.prize && entry.prize !== '0' && (
              <span className="text-gradient-go">{formatUsd(entry.prize, locale)}</span>
            )}
          </p>
        )}
      </div>
      {canSubmit && (
        <ButtonLink
          to={`/t/${tournamentId}/entries/${entry.id}`}
          size="sm"
          variant={entry.submission ? 'soft' : 'primary'}
        >
          {entry.submission ? m.tournament.replaceWork : m.tournament.uploadWork}
        </ButtonLink>
      )}
    </li>
  );
}

function ActionArea({ data }: { data: TournamentDetail }) {
  const { m, f, locale } = useI18n();
  const { tournament: t, me } = data;
  const claim = useClaim();
  const entries = useQuery({
    queryKey: ['tournament', t.id, 'entries'],
    queryFn: () => api.myEntries(t.id),
    enabled: !!me && me.entries > 0,
  });
  const hasAction =
    t.status === 'open' ||
    t.status === 'finalizing' ||
    t.status === 'cancelled' ||
    (me !== null && (me.entries > 0 || me.claim !== null));
  const canSubmit =
    (t.status === 'open' || t.status === 'submission') &&
    (!t.submissionEndsAt || new Date(t.submissionEndsAt).getTime() > Date.now());

  if (!hasAction) return null;
  return (
    <section className="panel flex flex-col gap-4 p-5">
      {t.status === 'open' && <EnterPanel t={t} me={me} />}

      {t.status === 'voting' && me && me.entries > 0 && (
        <div className="rounded-(--radius-card) border-[2.5px] border-ink bg-iris-soft p-5">
          {me.ballot.assigned > 0 && (
            <p className="font-display text-[15px] font-medium text-ink">
              {f(m.vote.progress, { n: me.ballot.voted, total: me.ballot.assigned })}
            </p>
          )}
          <ButtonLink
            to={`/t/${t.id}/vote`}
            variant="go"
            size="lg"
            block
            className={me.ballot.assigned > 0 ? 'mt-3' : undefined}
          >
            <Heart className="size-5 fill-current" />
            {m.tournament.voteCta}
          </ButtonLink>
        </div>
      )}

      {t.status === 'finalizing' && (
        <p className="rounded-(--radius-card) border-[2.5px] border-ink bg-pastel-lemon p-5 text-[15px] font-semibold">
          {m.tournament.finalizingBody}
        </p>
      )}

      {t.status === 'cancelled' && (
        <p className="rounded-(--radius-card) border-[2.5px] border-ink bg-rose-soft p-5 text-[15px] font-semibold text-ink">
          {m.tournament.cancelledBody}
        </p>
      )}

      {me?.claim && me.claim.status === 'available' && (
        <div className="rounded-(--radius-card) border-[2.5px] border-ink bg-mint p-5 shadow-[4px_4px_0_0_var(--color-ink)]">
          <p className="font-display text-[15px] font-medium text-ink/75">
            {me.claim.kind === 'prize' ? m.wallet.prize : m.wallet.refund}
          </p>
          <p className="text-[30px] font-display font-semibold">
            {formatUsd(me.claim.amount, locale)}
          </p>
          <Button
            variant="dark"
            block
            className="mt-3"
            busy={claim.isPending}
            onClick={() => claim.mutate({ tournamentId: t.id, amount: me.claim!.amount })}
          >
            {claim.isPending ? m.wallet.claiming : m.wallet.claim}
          </Button>
        </div>
      )}

      {me && me.entries > 0 && (
        <section>
          <h3 className="mb-2 text-[18px] font-semibold">{m.tournament.yourEntries}</h3>
          {entries.isPending ? (
            <PageLoader />
          ) : (
            <ul className="flex flex-col gap-2">
              {entries.data?.items.map((e) => (
                <EntryRow
                  key={e.id}
                  entry={e}
                  canSubmit={canSubmit && !e.disqualified}
                  tournamentId={t.id}
                />
              ))}
            </ul>
          )}
        </section>
      )}
    </section>
  );
}

export function TournamentPage() {
  const { id = '' } = useParams();
  const { m, f, locale } = useI18n();
  const { user } = useSession();
  const detail = useQuery({
    queryKey: ['tournament', id],
    queryFn: () => api.tournament(id),
    refetchInterval: (q) => (q.state.data?.tournament.status === 'open' ? 15_000 : 60_000),
  });

  if (detail.isPending) return <PageLoader />;
  if (!detail.data) {
    return <EmptyState icon={<Trophy className="size-8" />}>{m.tournament.notFound}</EmptyState>;
  }
  const { tournament: t, podium } = detail.data;
  const table = cachedPrizeTable(prizeField(t), t.entryFeeUsd);

  return (
    <div>
      <Link
        to="/tournaments"
        className="mb-3 inline-flex items-center gap-1.5 text-[14px] font-semibold text-slate hover:text-ink"
      >
        <ArrowLeft className="size-4" />
        {m.nav.tournaments}
      </Link>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_380px] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-6 lg:col-start-1 lg:row-start-1">
          <section className="panel overflow-hidden">
            <div className="relative h-44 border-b-[2.5px] border-ink sm:h-56">
              <CategoryArt category={t.category} rays className="absolute inset-0">
                {t.previews.length > 0 && (
                  <PhotoStack
                    items={t.previews}
                    className="absolute inset-x-6 bottom-4 h-[100px] justify-center sm:bottom-5 sm:h-[140px]"
                  />
                )}
              </CategoryArt>
              <div className="absolute inset-x-4 top-4 flex items-start justify-between gap-2">
                <CategoryChip category={t.category} className="bg-white!" />
                <StatusPill status={t.status} />
              </div>
            </div>
            <div className="p-6">
              <h1 className="text-[30px] leading-tight font-semibold sm:text-[40px]">{t.title}</h1>
              <p className="mt-3 text-[13px] font-bold text-slate">{m.tournament.theme}</p>
              <p className="font-display text-[24px] leading-snug font-semibold text-iris-deep sm:text-[28px]">
                «{t.theme}»
              </p>
              {t.description && (
                <p className="mt-3 max-w-2xl text-[15px] text-slate">{t.description}</p>
              )}

              <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label={m.tournament.fee} value={formatDollars(t.entryFeeUsd, locale)} />
                <Stat label={m.tournament.pool} value={formatUsd(t.prizePool, locale)} />
                <Stat
                  label={m.tournament.perUser}
                  value={f(m.tournament.perUserValue, { n: t.maxPerUser })}
                />
                <Stat
                  label={m.tournament.paid}
                  value={f(m.tournament.paidValue, { n: formatCount(table.paidPlaces, locale) })}
                />
              </div>
              <p className="mt-2 text-[12.5px] text-slate">{m.tournament.poolNote}</p>

              <div className="mt-5">
                <div className="mb-2 flex justify-between font-display text-[14px] font-medium">
                  <span className="text-slate">{m.tournament.slots}</span>
                  <span>
                    {f(m.card.slots, {
                      n: formatCount(t.entriesCount, locale),
                      total: formatCount(t.slots, locale),
                    })}
                  </span>
                </div>
                <ProgressBar
                  value={t.entriesCount}
                  max={t.slots}
                  mark={t.status === 'open' ? t.minEntries : undefined}
                  className="h-4"
                />
                {t.status === 'open' && (
                  <>
                    <div className="relative mt-1 h-5" aria-hidden>
                      <span
                        className="absolute -translate-x-1/2 font-display text-[12.5px] font-semibold whitespace-nowrap"
                        style={{ left: `${(t.minEntries / t.slots) * 100}%` }}
                      >
                        {f(m.tournament.minimum, { n: formatCount(t.minEntries, locale) })}
                      </span>
                    </div>
                    <StartRule t={t} className="mt-2" />
                  </>
                )}
              </div>
            </div>
          </section>

          {podium.length > 0 && (
            <section className="panel p-6">
              <div className="mb-5 flex items-center justify-between gap-3">
                <h2 className="text-[24px] font-semibold">{m.tournament.podium}</h2>
                <ButtonLink to={`/t/${t.id}/results`} size="sm" variant="soft">
                  {m.tournament.resultsCta}
                </ButtonLink>
              </div>
              <Podium items={podium} />
            </section>
          )}
        </div>

        <div className="flex flex-col gap-6 lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start 2xl:col-start-3">
          <ActionArea data={detail.data} />
          {user?.role === 'admin' && (
            <section className="panel border-dashed! bg-pastel-lemon! p-6">
              <h2 className="mb-3 flex items-center gap-2 text-[22px] font-semibold">
                <Shield className="size-5" strokeWidth={2.6} />
                {m.admin.stage.title}
              </h2>
              <StageControls t={t} />
            </section>
          )}
          <section className="panel p-6">
            <h2 className="mb-4 text-[22px] font-semibold">{m.tournament.phases}</h2>
            <PhaseTimeline t={t} />
          </section>
        </div>

        <section className="panel min-w-0 p-6 lg:col-start-1 lg:row-start-2 2xl:col-start-2 2xl:row-start-1 2xl:self-start">
          <h2 className="mb-4 text-[24px] font-semibold">{m.tournament.prizes}</h2>
          <PrizeTable field={prizeField(t)} entryFeeUsd={t.entryFeeUsd} />
        </section>
      </div>
    </div>
  );
}
