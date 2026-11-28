import { useQuery } from '@tanstack/react-query';
import { stroopsToDecimal } from '@und3r/core';
import { Heart, House, Search, Shield, Trophy, Wallet, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { Logo } from '@/components/brand/Logo';
import { SearchBox } from '@/components/search/SearchBox';
import { Avatar, ButtonLink, cx } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { api } from '@/lib/api';
import { displayName, formatUsd } from '@/lib/format';
import { useSession } from '@/lib/session';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

function useNav(): NavItem[] {
  const { m } = useI18n();
  const { user } = useSession();
  const items: NavItem[] = [
    { to: '/', label: m.nav.home, icon: House, end: true },
    { to: '/tournaments', label: m.nav.tournaments, icon: Trophy },
    { to: '/vote', label: m.nav.vote, icon: Heart },
    { to: '/wallet', label: m.nav.wallet, icon: Wallet },
  ];
  if (user?.role === 'admin') items.push({ to: '/admin', label: m.nav.admin, icon: Shield });
  return items;
}

function BalancePill() {
  const { user } = useSession();
  const { locale } = useI18n();
  const balance = useQuery({
    queryKey: ['me', 'balance'],
    queryFn: api.balance,
    enabled: !!user,
    refetchInterval: 30_000,
  });
  if (!user || !balance.data) return null;
  const usd = Number(stroopsToDecimal(balance.data.usdc));
  return (
    <Link
      to="/wallet"
      className="inline-flex h-10 items-center gap-1.5 rounded-full border-[2.5px] border-ink bg-mint pr-3.5 pl-1 font-display text-[15px] font-semibold text-ink shadow-[3px_3px_0_0_var(--color-ink)] transition hover:-translate-y-px active:translate-x-[3px] active:translate-y-[3px] active:shadow-none"
    >
      <span className="grid size-7 place-items-center rounded-full border-2 border-ink bg-white text-[13px] font-bold">
        $
      </span>
      {usd >= 10_000
        ? formatUsd(balance.data.usdc, locale, { compact: true })
        : formatUsd(balance.data.usdc, locale)}
    </Link>
  );
}

function ProfileButton({ size = 38 }: { size?: number }) {
  const { user } = useSession();
  const { m } = useI18n();
  if (!user) {
    return (
      <ButtonLink to="/sign-in" size="sm" variant="dark">
        {m.nav.signIn}
      </ButtonLink>
    );
  }
  return (
    <Link to="/profile" aria-label={m.nav.profile} className="rounded-full">
      <Avatar
        url={user.avatarUrl}
        name={displayName(user)}
        size={size}
        className="border-[2.5px]"
      />
    </Link>
  );
}

/** Desktop: a night-blue rail fixed to the left edge, the logo as drawn on it. */
function Sidebar() {
  const nav = useNav();
  const { m } = useI18n();
  const { user } = useSession();
  return (
    <aside className="night fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r-[3px] border-ink px-5 pt-7 pb-6 lg:flex">
      <Link to="/" className="mb-10 px-2" aria-label="und3r">
        <Logo size={46} />
      </Link>
      <nav className="flex flex-col gap-2">
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cx(
                'flex h-12 items-center gap-3 rounded-full border-[2.5px] px-4 font-display text-[16px] font-medium transition',
                isActive
                  ? 'border-ink bg-iris text-ink shadow-[3px_3px_0_0_#000]'
                  : 'border-transparent text-white/70 hover:text-white',
              )
            }
          >
            <item.icon className="size-[19px]" strokeWidth={2.4} aria-hidden />
            {item.label}
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto">
        {user ? (
          <NavLink
            to="/profile"
            className={({ isActive }) =>
              cx(
                'flex items-center gap-3 rounded-[22px] border-[2.5px] p-2.5 transition',
                isActive
                  ? 'border-ink bg-iris text-ink'
                  : 'border-white/15 text-white hover:border-white/40',
              )
            }
          >
            <Avatar url={user.avatarUrl} name={displayName(user)} size={40} />
            <span className="min-w-0">
              <span className="block truncate font-display text-[15px] font-semibold">
                {displayName(user)}
              </span>
              <span className="block text-[12px] opacity-70">{m.nav.profile}</span>
            </span>
          </NavLink>
        ) : (
          <ButtonLink to="/sign-in" variant="primary" block>
            {m.nav.signIn}
          </ButtonLink>
        )}
      </div>
    </aside>
  );
}

/** The phone dock: a night-blue pill, the vote action raised in the middle. */
function Dock() {
  const { m } = useI18n();
  const { user } = useSession();
  const item = (to: string, Icon: LucideIcon, label: string, end?: boolean) => (
    <NavLink
      to={to}
      end={end}
      aria-label={label}
      className={({ isActive }) =>
        cx(
          'grid size-11 place-items-center rounded-full transition',
          isActive ? 'bg-white/12 text-iris' : 'text-white/55',
        )
      }
    >
      <Icon className="size-[22px]" strokeWidth={2.4} aria-hidden />
    </NavLink>
  );
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(14px,env(safe-area-inset-bottom))] lg:hidden">
      <div className="night flex h-16 w-full max-w-sm items-center justify-between rounded-full border-[2.5px] border-ink px-3 shadow-(--shadow-dock)">
        {item('/', House, m.nav.home, true)}
        {item('/tournaments', Trophy, m.nav.tournaments)}
        <NavLink
          to="/vote"
          aria-label={m.nav.vote}
          className="-my-5 grid size-[64px] place-items-center rounded-full border-[3px] border-ink bg-iris text-white shadow-[0_5px_0_0_var(--color-ink)] transition active:translate-y-1 active:shadow-none"
        >
          <Heart className="size-7 fill-white stroke-ink" strokeWidth={2.2} aria-hidden />
        </NavLink>
        {item('/wallet', Wallet, m.nav.wallet)}
        <NavLink
          to={user ? '/profile' : '/sign-in'}
          aria-label={m.nav.profile}
          className="grid size-11 place-items-center rounded-full"
        >
          {user ? (
            <Avatar
              url={user.avatarUrl}
              name={displayName(user)}
              size={32}
              className="border-white!"
            />
          ) : (
            <span className="grid size-8 place-items-center rounded-full border-2 border-white/40 font-display text-[13px] font-semibold text-white">
              ?
            </span>
          )}
        </NavLink>
      </div>
    </nav>
  );
}

function TopBar() {
  const { m } = useI18n();
  return (
    <header className="flex items-center justify-between gap-3 pb-5">
      <Link to="/" className="lg:hidden" aria-label="und3r">
        <Logo size={36} />
      </Link>
      <div className="hidden min-w-0 flex-1 lg:block">
        <SearchBox dropdown />
      </div>
      <div className="flex items-center gap-3">
        <Link
          to="/search"
          aria-label={m.search.title}
          className="grid size-10 place-items-center rounded-full border-[2.5px] border-ink bg-white shadow-[3px_3px_0_0_var(--color-ink)] lg:hidden"
        >
          <Search className="size-5" strokeWidth={2.4} />
        </Link>
        <BalancePill />
        <ProfileButton />
      </div>
    </header>
  );
}

export function AppShell() {
  const location = useLocation();
  // the vote deck uses the full height on phones
  const immersive = /^\/t\/[^/]+\/vote$/.test(location.pathname);
  return (
    <div className="min-h-dvh w-full lg:pl-64">
      <Sidebar />
      <main
        className={cx(
          'min-w-0 px-4 pt-4 sm:px-6 lg:px-8 lg:pt-6 2xl:px-12',
          immersive ? 'pb-6' : 'pb-32 lg:pb-14',
        )}
      >
        {!immersive && <TopBar />}
        <Outlet />
      </main>
      {!immersive && <Dock />}
    </div>
  );
}

/** A page's own header: title and an optional back link or action. */
export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[30px] leading-tight font-semibold lg:text-[38px]">{title}</h1>
      {children}
    </div>
  );
}
