import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, type ComponentType } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { AppShell } from '@/components/layout/AppShell';
import { ToastProvider } from '@/components/ui/Toaster';
import { ButtonLink, PageLoader } from '@/components/ui/primitives';
import { I18nProvider, useI18n } from '@/i18n';
import { ApiError } from '@/lib/api';
import { POLLAR_KEY, pollarNetworkFor } from '@/lib/pollar/store';
import { SessionProvider } from '@/lib/session';
import { EditProfilePage, SignInPage, WelcomePage } from '@/pages/AuthPages';
import { HomePage } from '@/pages/HomePage';
import { MyProfilePage, ProfilePage } from '@/pages/ProfilePage';
import { SearchPage } from '@/pages/SearchPage';
import { TournamentPage } from '@/pages/TournamentPage';
import { TournamentsPage } from '@/pages/TournamentsPage';
import { VoteHubPage } from '@/pages/VoteHubPage';
import { VotePage } from '@/pages/VotePage';
import { WalletPage } from '@/pages/WalletPage';

const PollarRoot = lazy(() => import('@/lib/pollar/PollarRoot'));

/** Pages most people never open load on demand. */
function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  const Page = lazy(async () => ({ default: (await load())[name] as ComponentType }));
  return (
    <Suspense fallback={<PageLoader />}>
      <Page />
    </Suspense>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: true,
      // 4xx answers are final; only retry network and server failures
      retry: (count, err) =>
        count < 2 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
    },
  },
});

function NotFound() {
  const { m } = useI18n();
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 text-center">
      <p className="text-[64px] leading-none font-display font-semibold text-iris">404</p>
      <h1 className="text-[22px] font-bold">{m.notFound.title}</h1>
      <ButtonLink to="/" variant="dark">
        {m.notFound.cta}
      </ButtonLink>
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/tournaments', element: <TournamentsPage /> },
      { path: '/t/:id', element: <TournamentPage /> },
      { path: '/t/:id/vote', element: <VotePage /> },
      { path: '/t/:id/results', element: page(() => import('@/pages/ResultsPage'), 'ResultsPage') },
      {
        path: '/t/:id/entries/:entryId',
        element: page(() => import('@/pages/SubmitPage'), 'SubmitPage'),
      },
      { path: '/vote', element: <VoteHubPage /> },
      { path: '/search', element: <SearchPage /> },
      { path: '/wallet', element: <WalletPage /> },
      { path: '/profile', element: <MyProfilePage /> },
      { path: '/profile/edit', element: <EditProfilePage /> },
      { path: '/u/:handle', element: <ProfilePage /> },
      { path: '/sign-in', element: <SignInPage /> },
      { path: '/welcome', element: <WelcomePage /> },
      { path: '/admin', element: page(() => import('@/pages/AdminPage'), 'AdminPage') },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <ToastProvider>
          <SessionProvider>
            <RouterProvider router={router} />
            {POLLAR_KEY && (
              <Suspense fallback={null}>
                <PollarRoot apiKey={POLLAR_KEY} network={pollarNetworkFor(POLLAR_KEY)} />
              </Suspense>
            )}
          </SessionProvider>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
