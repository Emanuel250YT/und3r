import { useQuery } from '@tanstack/react-query';
import type { Tournament } from '@und3r/core';
import { Heart } from 'lucide-react';
import { Link } from 'react-router';
import { LogoMark } from '@/components/brand/Logo';
import { PhotoStack } from '@/components/tournament/bits';
import {
  ACCENT_STYLES,
  categoryCover,
  categoryIcon,
  categoryName,
} from '@/components/tournament/category-style';
import { TournamentCard } from '@/components/tournament/TournamentCard';
import {
  ButtonLink,
  EmptyState,
  PageLoader,
  SeeAll,
  SectionHeader,
  cx,
} from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { api } from '@/lib/api';
import { displayName } from '@/lib/format';
import { useSession } from '@/lib/session';

/** Grids grow with the screen: one column on phones up to five on wide monitors. */
export const GRID =
  'grid gap-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 min-[1900px]:grid-cols-5';

/** First visit: the logo as drawn, on the brand's night blue. */
function Hero() {
  const { m } = useI18n();
  return (
    <section className="night relative mb-10 overflow-hidden rounded-(--radius-panel) border-[3px] border-ink px-6 py-8 text-white shadow-[6px_6px_0_0_var(--color-iris)] sm:px-10 lg:py-12">
      <div className="relative z-10 grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="max-w-2xl">
          <h1 className="text-[38px] leading-[1.05] font-semibold sm:text-[52px] xl:text-[64px]">
            {m.home.helloGuest}
          </h1>
          <p className="mt-4 max-w-xl text-[17px] text-white/75 sm:text-[19px]">{m.home.intro}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <ButtonLink to="/sign-in" variant="primary" size="lg">
              {m.nav.signIn}
            </ButtonLink>
            <ButtonLink to="/tournaments" variant="soft" size="lg">
              {m.nav.tournaments}
            </ButtonLink>
          </div>
        </div>
        <div className="relative mx-auto hidden h-72 w-72 sm:block xl:h-80 xl:w-80">
          <LogoMark size={290} className="absolute inset-0 m-auto animate-(--animate-wiggle)" />
          <span className="absolute top-2 -left-4 grid size-16 rotate-[-14deg] place-items-center rounded-[20px] border-[3px] border-ink bg-mint text-ink shadow-[4px_4px_0_0_#000]">
            <Heart className="size-8 fill-white" strokeWidth={2.4} />
          </span>
        </div>
      </div>
    </section>
  );
}

function VoteNowCard({ t }: { t: Tournament }) {
  const { m, f } = useI18n();
  return (
    <section
      className="panel relative mb-10 overflow-hidden p-6 sm:p-8"
      style={{ background: ACCENT_STYLES[t.category.accent].surface }}
    >
      <div className="rays absolute inset-0 opacity-60" aria-hidden />
      <div className="relative flex items-center gap-6">
        <div className="min-w-0 flex-1">
          <h2 className="text-[26px] leading-tight font-semibold sm:text-[30px]">
            {m.home.voteNow}
          </h2>
          <p className="mt-1 text-[15.5px] font-semibold text-ink/75">
            {f(m.home.voteNowBody, { title: t.title, left: t.submissionsCount })}
          </p>
          <ButtonLink to={`/t/${t.id}/vote`} variant="go" size="lg" className="mt-5">
            <Heart className="size-5 fill-white" strokeWidth={2.4} />
            {m.home.voteNowCta}
          </ButtonLink>
        </div>
        {t.previews.length > 0 && (
          <PhotoStack items={t.previews} className="hidden h-[150px] shrink-0 sm:flex" />
        )}
      </div>
    </section>
  );
}

function Categories() {
  const { m } = useI18n();
  const categories = useQuery({
    queryKey: ['categories'],
    queryFn: api.categories,
    staleTime: 300_000,
  });
  if (!categories.data?.items.length) return null;
  return (
    <section className="mb-10">
      <SectionHeader title={m.home.categories} />
      <div className="scroll-x -mx-4 px-4 md:mx-0 md:grid md:grid-cols-4 md:gap-5 md:overflow-visible md:px-0 xl:grid-cols-8">
        {categories.data.items.map((c, i) => {
          const Icon = categoryIcon(c);
          const style = ACCENT_STYLES[c.accent];
          const cover = categoryCover(c);
          return (
            <Link
              key={c.id}
              to={`/tournaments?category=${c.slug}`}
              className="panel press relative h-36 w-36 shrink-0 snap-start overflow-hidden rounded-(--radius-card)! p-4 md:h-40 md:w-auto"
              style={cover ? undefined : { background: style.surface }}
            >
              {cover && (
                <>
                  <img
                    src={cover}
                    alt=""
                    decoding="async"
                    className="absolute inset-0 size-full object-cover"
                  />
                  <span
                    className="absolute inset-0 bg-linear-to-b from-ink/75 via-ink/15 to-transparent"
                    aria-hidden
                  />
                </>
              )}
              <span
                className={cx(
                  'relative z-10 font-display text-[17px] leading-tight font-semibold',
                  cover && 'text-white',
                )}
              >
                {categoryName(c, m)}
              </span>
              <span
                className={cx(
                  'absolute right-3 bottom-3 grid place-items-center border-[2.5px] border-ink bg-white shadow-[3px_3px_0_0_var(--color-ink)]',
                  cover ? 'size-11 rounded-[15px]' : 'size-16 rounded-[20px]',
                  i % 2 ? 'rotate-[7deg]' : 'rotate-[-8deg]',
                )}
                style={{ color: style.ink }}
              >
                <Icon className={cover ? 'size-6' : 'size-8'} strokeWidth={2.2} aria-hidden />
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function TournamentGrid({ items }: { items: Tournament[] }) {
  return (
    <div className={GRID}>
      {items.map((t) => (
        <TournamentCard key={t.id} t={t} />
      ))}
    </div>
  );
}

export function HomePage() {
  const { m, f } = useI18n();
  const { user } = useSession();
  const open = useQuery({
    queryKey: ['tournaments', 'open'],
    queryFn: () => api.tournaments({ status: 'open' }),
  });
  const live = useQuery({
    queryKey: ['tournaments', 'live'],
    queryFn: () => api.tournaments({ status: 'live' }),
  });
  const finished = useQuery({
    queryKey: ['tournaments', 'finished'],
    queryFn: () => api.tournaments({ status: 'finished' }),
  });
  const mine = useQuery({
    queryKey: ['me', 'tournaments', 'live'],
    queryFn: () => api.tournaments({ status: 'live', mine: 1 }),
    enabled: !!user,
  });
  const voting = mine.data?.items.find((t) => t.status === 'voting');

  return (
    <div>
      {user ? (
        <h1 className="mb-7 text-[32px] leading-[1.1] font-semibold lg:text-[42px]">
          {f(m.home.hello, { name: displayName(user) })}
        </h1>
      ) : (
        <Hero />
      )}

      {voting && <VoteNowCard t={voting} />}

      <Categories />

      <section className="mb-12">
        <SectionHeader
          title={m.home.open}
          action={<SeeAll to="/tournaments">{m.common.seeAll}</SeeAll>}
        />
        {open.isPending ? (
          <PageLoader />
        ) : open.data?.items.length ? (
          <TournamentGrid items={open.data.items.slice(0, 10)} />
        ) : (
          <EmptyState>{m.home.emptyOpen}</EmptyState>
        )}
      </section>

      {!!live.data?.items.length && (
        <section className="mb-12">
          <SectionHeader
            title={m.home.live}
            action={<SeeAll to="/tournaments?status=live">{m.common.seeAll}</SeeAll>}
          />
          <TournamentGrid items={live.data.items.slice(0, 5)} />
        </section>
      )}

      {!!finished.data?.items.length && (
        <section className="mb-12">
          <SectionHeader
            title={m.home.finished}
            action={<SeeAll to="/tournaments?status=finished">{m.common.seeAll}</SeeAll>}
          />
          <TournamentGrid items={finished.data.items.slice(0, 5)} />
        </section>
      )}

      {!user && (
        <section className="panel mb-6 p-6 lg:p-10">
          <h2 className="mb-6 text-[26px] font-semibold">{m.home.howTitle}</h2>
          <ol className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
            {m.home.how.map(([title, body], i) => (
              <li key={title} className="flex gap-4">
                <span
                  className={`grid size-12 shrink-0 place-items-center rounded-2xl border-[2.5px] border-ink font-display text-[20px] font-semibold shadow-[3px_3px_0_0_var(--color-ink)] ${['bg-iris', 'bg-pastel-peach', 'bg-mint', 'bg-gold'][i]}`}
                >
                  {i + 1}
                </span>
                <div>
                  <h3 className="text-[19px] font-semibold">{title}</h3>
                  <p className="mt-1 text-[15px] text-slate">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
