import { useQuery } from '@tanstack/react-query';
import { ACHIEVEMENTS, type Profile } from '@und3r/core';
import { LogOut, Pencil, UserRound } from 'lucide-react';
import { Link, Navigate, useParams } from 'react-router';
import { ACHIEVEMENT_STYLE } from '@/components/badges/achievements';
import { Badge3D } from '@/components/badges/Badge3D';
import { MediaView } from '@/components/media/MediaView';
import {
  Avatar,
  Button,
  ButtonLink,
  EmptyState,
  PageLoader,
  SectionHeader,
  cx,
} from '@/components/ui/primitives';
import { LANGS, useI18n } from '@/i18n';
import { api } from '@/lib/api';
import { displayName, formatCount, formatDay, formatUsd } from '@/lib/format';
import { useSession } from '@/lib/session';

function ProfileView({ profile, own }: { profile: Profile; own: boolean }) {
  const { m, f, locale, lang, setLang } = useI18n();
  const { signOut } = useSession();
  const unlocked = new Map(profile.achievements.map((a) => [a.id, a]));
  const name = displayName(profile.user);
  const tilts = ['-rotate-3', 'rotate-2', '-rotate-1', 'rotate-3'];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="flex min-w-0 flex-col gap-6">
        <section className="panel overflow-hidden">
          <div
            className="relative h-32 border-b-[2.5px] border-ink sm:h-40"
            style={{ background: 'linear-gradient(120deg, #e6e1ff 0%, #d4ecff 60%, #d9f7e9 100%)' }}
            aria-hidden
          >
            <div className="rays absolute inset-0 opacity-50" />
          </div>
          <div className="px-6 pb-6">
            <div className="relative -mt-12 flex flex-wrap items-end justify-between gap-4">
              <Avatar
                url={profile.user.avatarUrl}
                name={name}
                size={108}
                className="border-[3px] shadow-[4px_4px_0_0_var(--color-ink)]"
              />
              {own && (
                <div className="flex gap-2">
                  <ButtonLink to="/profile/edit" size="sm" variant="soft">
                    <Pencil className="size-3.5" />
                    {m.profile.edit}
                  </ButtonLink>
                  <Button size="sm" variant="soft" onClick={signOut}>
                    <LogOut className="size-3.5" />
                    {m.nav.signOut}
                  </Button>
                </div>
              )}
            </div>
            <h1 className="mt-3 text-[32px] leading-tight font-semibold">{name}</h1>
            {profile.user.handle && profile.user.displayName && (
              <p className="text-[15px] font-semibold text-slate">@{profile.user.handle}</p>
            )}
            {profile.bio && <p className="mt-2 max-w-xl text-[15px]">{profile.bio}</p>}
            <p className="mt-1 text-[13px] text-slate">
              {f(m.profile.joined, { date: formatDay(profile.joinedAt, locale) })}
            </p>

            <dl className="mt-5 grid grid-cols-3 gap-3">
              <div className="rounded-(--radius-tile) border-[2.5px] border-ink bg-iris-soft p-3.5">
                <dt className="text-[12.5px] text-slate">{m.profile.tournaments}</dt>
                <dd className="text-[20px] font-display font-semibold">
                  {formatCount(profile.stats.tournaments, locale)}
                </dd>
              </div>
              <div className="rounded-(--radius-tile) border-[2.5px] border-ink bg-iris-soft p-3.5">
                <dt className="text-[12.5px] text-slate">{m.profile.wins}</dt>
                <dd className="text-[20px] font-display font-semibold">
                  {formatCount(profile.stats.wins, locale)}
                </dd>
              </div>
              <div className="rounded-(--radius-tile) border-[2.5px] border-ink bg-iris-soft p-3.5">
                <dt className="text-[12.5px] text-slate">{m.profile.earnings}</dt>
                <dd className="text-[20px] font-display font-semibold text-gradient-go">
                  {formatUsd(profile.stats.earnings, locale, { compact: true })}
                </dd>
              </div>
            </dl>
          </div>
        </section>
      </div>
      <div className="flex min-w-0 flex-col gap-6">
        <section className="panel p-6">
          <SectionHeader title={m.profile.works} />
          {profile.gallery.length === 0 ? (
            <p className="text-[14px] text-slate">{m.profile.worksEmpty}</p>
          ) : (
            <div className="scroll-x -mx-6 px-6 pt-2 pb-4">
              {profile.gallery.map((g, i) => (
                <Link
                  key={g.entryId}
                  to={`/t/${g.tournamentId}`}
                  className={cx(
                    'relative w-40 shrink-0 snap-start transition hover:rotate-0',
                    tilts[i % tilts.length],
                  )}
                >
                  <div className="aspect-[4/5] overflow-hidden rounded-[22px] bg-mist border-[2.5px] border-ink shadow-[3px_3px_0_0_var(--color-ink)]">
                    <MediaView media={g.media} alt={g.title} />
                  </div>
                  {g.rank !== null && (
                    <span className="absolute top-2 left-2 rounded-full border-2 border-ink bg-gold px-2.5 py-0.5 font-display text-[13px] font-medium">
                      {f(m.profile.place, { n: formatCount(g.rank, locale) })}
                    </span>
                  )}
                  <p className="mt-3 truncate px-1 font-display text-[15px] font-semibold">
                    {g.title}
                  </p>
                  <p className="truncate px-1 text-[12px] text-slate">{g.tournamentTitle}</p>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="panel p-6">
          <SectionHeader title={m.profile.achievements} />
          <ul className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-4">
            {ACHIEVEMENTS.map((id) => {
              const style = ACHIEVEMENT_STYLE[id];
              const got = unlocked.has(id);
              const [title, body] = m.achievements[id] ?? [id, ''];
              return (
                <li
                  key={id}
                  className={cx('flex flex-col items-center text-center', !got && 'opacity-70')}
                >
                  <Badge3D
                    shape={style.shape}
                    tone={got ? style.tone : 'locked'}
                    icon={style.icon}
                    size={76}
                  />
                  <p className="mt-3 font-display text-[17px] font-semibold">{title}</p>
                  <p className="text-[12.5px] text-slate">{body}</p>
                </li>
              );
            })}
          </ul>
        </section>

        {own && (
          <section className="panel flex flex-wrap items-center justify-between gap-3 p-6">
            <h2 className="text-[22px] font-semibold">{m.profile.language}</h2>
            <div className="inline-flex rounded-full border-[2.5px] border-ink bg-white p-1">
              {LANGS.map((l) => (
                <button
                  key={l}
                  onClick={() => setLang(l)}
                  aria-pressed={lang === l}
                  className={cx(
                    'h-9 rounded-full px-4 text-[14px] font-semibold',
                    lang === l ? 'bg-iris font-display text-ink' : 'font-display text-slate',
                  )}
                >
                  {l === 'es' ? 'Español' : 'English'}
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export function ProfilePage() {
  const { handle = '' } = useParams();
  const { m } = useI18n();
  const { user } = useSession();
  const profile = useQuery({
    queryKey: ['profile', handle],
    queryFn: () => api.profile(handle),
    retry: false,
  });
  if (profile.isPending) return <PageLoader />;
  if (!profile.data)
    return <EmptyState icon={<UserRound className="size-8" />}>{m.profile.notFound}</EmptyState>;
  return <ProfileView profile={profile.data} own={user?.id === profile.data.user.id} />;
}

/** /profile: the signed-in person's own profile. */
export function MyProfilePage() {
  const { user } = useSession();
  if (!user) return <Navigate to="/sign-in?next=/profile" replace />;
  if (!user.handle) return <Navigate to="/welcome" replace />;
  return <Navigate to={`/u/${user.handle}`} replace />;
}
