import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Trophy } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { PageTitle } from '@/components/layout/AppShell';
import { MediaView } from '@/components/media/MediaView';
import { Podium } from '@/components/tournament/Podium';
import { Avatar, Button, EmptyState, PageLoader, cx } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { api } from '@/lib/api';
import { displayName, formatCount, formatUsd } from '@/lib/format';
import { useSession } from '@/lib/session';

const PAGE = 50;

export function ResultsPage() {
  const { id = '' } = useParams();
  const { m, locale } = useI18n();
  const { user } = useSession();
  const detail = useQuery({ queryKey: ['tournament', id], queryFn: () => api.tournament(id) });
  const results = useInfiniteQuery({
    queryKey: ['tournament', id, 'results'],
    queryFn: ({ pageParam }) => api.results(id, pageParam, PAGE),
    initialPageParam: 0,
    getNextPageParam: (last) =>
      last.offset + last.items.length < last.total ? last.offset + last.limit : undefined,
    retry: false,
  });

  if (detail.isPending || results.isPending) return <PageLoader />;
  const t = detail.data?.tournament;
  if (!t || results.error) {
    return <EmptyState icon={<Trophy className="size-8" />}>{m.errors.phase_closed}</EmptyState>;
  }
  const rows = results.data.pages.flatMap((p) => p.items);

  return (
    <div>
      <Link
        to={`/t/${id}`}
        className="mb-3 inline-flex items-center gap-1.5 text-[14px] font-semibold text-slate hover:text-ink"
      >
        <ArrowLeft className="size-4" />
        {t.title}
      </Link>
      <PageTitle title={m.results.title} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
        {detail.data!.podium.length > 0 && (
          <section className="panel mb-6 p-6 xl:sticky xl:top-6 xl:mb-0 xl:self-start">
            <Podium items={detail.data!.podium} />
          </section>
        )}
        <div className="min-w-0">
          <ol className="panel min-w-0 divide-y-2 divide-ink/10 overflow-hidden">
            {rows.map((r) => {
              const mine = user && r.author.id === user.id;
              const paid = r.prize !== '0';
              return (
                <li
                  key={r.entryId}
                  className={cx(
                    'flex items-center gap-4 px-4 py-3 sm:px-6',
                    mine && 'bg-iris-soft',
                  )}
                >
                  <span className="w-12 shrink-0 text-right text-[15px] font-display font-semibold tabular-nums text-slate">
                    {formatCount(r.rank, locale)}
                  </span>
                  <div className="size-14 shrink-0 overflow-hidden rounded-[14px] border-2 border-ink bg-mist">
                    <MediaView media={r.media} alt={r.title} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-[17px] font-semibold">{r.title}</p>
                    <Link
                      to={r.author.handle ? `/u/${r.author.handle}` : '#'}
                      className="flex items-center gap-1.5 text-[13px] text-slate hover:text-iris"
                    >
                      <Avatar
                        url={r.author.avatarUrl}
                        name={displayName(r.author)}
                        size={18}
                        className="ring-0!"
                      />
                      <span className="truncate">{displayName(r.author)}</span>
                    </Link>
                  </div>
                  <div className="hidden shrink-0 text-right text-[12.5px] text-slate sm:block">
                    <div>
                      {r.yes} {m.results.yes}
                    </div>
                    <div>
                      {r.no} {m.results.no}
                    </div>
                  </div>
                  <div className="w-24 shrink-0 text-right">
                    {paid ? (
                      <span className="text-[15px] font-display font-semibold text-gradient-go">
                        {formatUsd(r.prize, locale)}
                      </span>
                    ) : (
                      <span className="text-[12.5px] text-haze">{m.results.noPrize}</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          {results.hasNextPage && (
            <div className="mt-4 flex justify-center">
              <Button
                variant="soft"
                busy={results.isFetchingNextPage}
                onClick={() => results.fetchNextPage()}
              >
                {m.results.loadMore}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
