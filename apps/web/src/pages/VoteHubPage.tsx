import { useQuery } from '@tanstack/react-query';
import { Heart } from 'lucide-react';
import { Link } from 'react-router';
import { PageTitle } from '@/components/layout/AppShell';
import { CategoryChip, PhotoStack } from '@/components/tournament/bits';
import { ACCENT_STYLES } from '@/components/tournament/category-style';
import { ButtonLink, EmptyState, PageLoader } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { api } from '@/lib/api';
import { formatRelative } from '@/lib/format';
import { useSession } from '@/lib/session';

export function VoteHubPage() {
  const { m, f, locale } = useI18n();
  const { user } = useSession();
  const mine = useQuery({
    queryKey: ['me', 'tournaments', 'live'],
    queryFn: () => api.tournaments({ status: 'live', mine: 1 }),
    enabled: !!user,
  });

  if (!user) {
    return (
      <div>
        <PageTitle title={m.vote.hubTitle} />
        <EmptyState icon={<Heart className="size-8" />}>
          <p className="mb-4">{m.vote.hubIntro}</p>
          <ButtonLink to="/sign-in?next=/vote" variant="dark">
            {m.nav.signIn}
          </ButtonLink>
        </EmptyState>
      </div>
    );
  }
  const voting = mine.data?.items.filter((t) => t.status === 'voting') ?? [];

  return (
    <div>
      <PageTitle title={m.vote.hubTitle} />
      <p className="-mt-3 mb-6 max-w-xl text-[15px] text-slate">{m.vote.hubIntro}</p>
      {mine.isPending ? (
        <PageLoader />
      ) : voting.length === 0 ? (
        <EmptyState icon={<Heart className="size-8" />}>{m.vote.hubEmpty}</EmptyState>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 2xl:grid-cols-3">
          {voting.map((t) => (
            <Link
              key={t.id}
              to={`/t/${t.id}/vote`}
              className="panel press relative overflow-hidden p-6"
              style={{ background: ACCENT_STYLES[t.category.accent].surface }}
            >
              <div className="rays absolute inset-0 opacity-50" aria-hidden />
              <div className="relative">
                <CategoryChip category={t.category} className="bg-white!" />
                <h2 className="mt-3 text-[22px] leading-tight font-display font-semibold">
                  {t.title}
                </h2>
                <p className="text-[14.5px] text-ink/70">«{t.theme}»</p>
                {t.previews.length > 0 && (
                  <PhotoStack items={t.previews} className="my-5 h-[120px]" />
                )}
                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="text-[13px] font-semibold text-ink/70">
                    {t.votingEndsAt
                      ? f(m.vote.endsIn, { when: formatRelative(t.votingEndsAt, locale) })
                      : ''}
                  </span>
                  <span className="inline-flex h-11 items-center gap-2 rounded-full border-[2.5px] border-ink bg-mint px-5 font-display text-[15px] font-semibold shadow-[3px_3px_0_0_var(--color-ink)]">
                    <Heart className="size-4 fill-current" />
                    {m.home.voteNowCta}
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
