import { useMutation } from '@tanstack/react-query';
import { handleSchema } from '@und3r/core';
import { Camera, FlaskConical, Puzzle } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { LogoMark, Logo } from '@/components/brand/Logo';
import { useToast } from '@/components/ui/Toaster';
import { Avatar, Button, Spinner, cx } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { ApiError, api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { displayName, shortAddress } from '@/lib/format';
import { useSession } from '@/lib/session';
import { POLLAR_KEY, usePollarApi, waitForPollarWallet } from '@/lib/pollar/store';
import { WalletError, listDevWallets, type WalletKind } from '@/lib/wallets';

function safeNext(raw: string | null): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/';
}

function AuthCard({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-[70dvh] max-w-md flex-col justify-center">
      <div className="panel relative overflow-hidden p-7">
        <LogoMark size={190} className="absolute -top-10 -right-12 rotate-12 opacity-10" />
        <div className="relative">{children}</div>
      </div>
    </div>
  );
}

function WalletOption({
  icon,
  title,
  hint,
  onClick,
  busy,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  onClick: () => void;
  busy?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className="press flex w-full items-center gap-3.5 rounded-(--radius-card) border-[2.5px] border-ink bg-white p-4 text-left shadow-[3px_3px_0_0_var(--color-ink)] disabled:opacity-60"
    >
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl border-[2.5px] border-ink bg-iris-soft text-ink">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block font-display text-[17px] font-semibold">{title}</span>
        <span className="block text-[13px] text-slate">{hint}</span>
      </span>
    </button>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
      <path
        fill="#4285F4"
        d="M22.6 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h6a5.1 5.1 0 0 1-2.2 3.4v2.8h3.6c2.1-1.9 3.2-4.8 3.2-8.2z"
      />
      <path
        fill="#34A853"
        d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.9A11 11 0 0 0 12 23z"
      />
      <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7H2.1a11 11 0 0 0 0 10z" />
      <path
        fill="#EA4335"
        d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4z"
      />
    </svg>
  );
}

/** Email code or Google through Pollar: the default way in, no wallet to install. */
function PollarSignIn({ onWallet }: { onWallet: () => Promise<void> }) {
  const { m, f } = useI18n();
  const toast = useToast();
  const pollar = usePollarApi();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState<'send' | 'verify' | 'google' | 'continue' | null>(null);

  const run = async (step: NonNullable<typeof busy>, action: () => Promise<void>) => {
    setBusy(step);
    try {
      await action();
    } catch (err) {
      if (!(err instanceof WalletError && err.message === 'cancelled')) {
        toast.error(errorMessage(err, m));
      }
    } finally {
      setBusy(null);
    }
  };
  const finish = async () => {
    await waitForPollarWallet();
    await onWallet();
  };

  if (!pollar || !pollar.ready) {
    return (
      <p className="flex items-center gap-2 text-[14px] text-slate">
        <Spinner className="size-4" />
        {m.auth.pollarLoading}
      </p>
    );
  }
  if (pollar.unsupported) {
    return (
      <div className="flex flex-col gap-3">
        <p className="rounded-(--radius-tile) bg-rose-soft p-4 text-[14px]">
          {m.auth.pollarUnsupported}
        </p>
        <Button variant="soft" onClick={() => void pollar.logout()}>
          {m.auth.changeEmail}
        </Button>
      </div>
    );
  }
  if (pollar.wallet) {
    return (
      <Button
        variant="go"
        size="lg"
        block
        busy={busy === 'continue'}
        onClick={() => run('continue', onWallet)}
      >
        {f(m.auth.continueAs, { address: shortAddress(pollar.wallet.address) })}
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {sentTo === null ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const to = email.trim();
            void run('send', async () => {
              await pollar.sendEmailCode(to);
              setSentTo(to);
            });
          }}
        >
          <label>
            <span className="label">{m.auth.email}</span>
            <input
              className="field"
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              placeholder={m.auth.emailPlaceholder}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <Button
            type="submit"
            variant="go"
            size="lg"
            block
            busy={busy === 'send'}
            disabled={!!busy}
          >
            {busy === 'send' ? m.auth.sendingCode : m.auth.sendCode}
          </Button>
        </form>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run('verify', async () => {
              await pollar.verifyEmailCode(code.trim());
              await finish();
            });
          }}
        >
          <p className="text-[14px] text-slate">{f(m.auth.codeSent, { email: sentTo })}</p>
          <label>
            <span className="label">{m.auth.code}</span>
            <input
              className="field text-center text-[22px] font-bold tracking-[0.4em]"
              autoComplete="one-time-code"
              inputMode="numeric"
              required
              maxLength={8}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\s/g, ''))}
            />
          </label>
          <Button
            type="submit"
            variant="go"
            size="lg"
            block
            busy={busy === 'verify'}
            disabled={!!busy}
          >
            {busy === 'verify' ? m.auth.verifying : m.auth.verify}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              pollar.cancel();
              setSentTo(null);
              setCode('');
            }}
          >
            {m.auth.changeEmail}
          </Button>
        </form>
      )}
      <Button
        variant="soft"
        size="lg"
        block
        busy={busy === 'google'}
        disabled={!!busy && busy !== 'google'}
        onClick={() =>
          run('google', async () => {
            await pollar.google();
            await finish();
          })
        }
      >
        <GoogleMark />
        {m.auth.google}
      </Button>
    </div>
  );
}

export function SignInPage() {
  const { m } = useI18n();
  const { user, signIn, signingIn, config } = useSession();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const devWallets = listDevWallets();

  if (user && !signingIn)
    return (
      <Navigate to={user.handle ? next : `/welcome?next=${encodeURIComponent(next)}`} replace />
    );

  const enter = async (kind: WalletKind, devAddress?: string) => {
    const me = await signIn(kind, devAddress);
    navigate(me.handle ? next : `/welcome?next=${encodeURIComponent(next)}`, { replace: true });
  };
  const go = async (kind: WalletKind, devAddress?: string) => {
    try {
      await enter(kind, devAddress);
    } catch (err) {
      toast.error(errorMessage(err, m));
    }
  };

  const wallets = (
    <div className="flex flex-col gap-3">
      <WalletOption
        icon={<Puzzle className="size-5" />}
        title={m.auth.freighter}
        hint={m.auth.freighterHint}
        onClick={() => go('freighter')}
        busy={signingIn}
      />
      {config?.network === 'testnet' && (
        <>
          {devWallets.map((address) => (
            <WalletOption
              key={address}
              icon={<FlaskConical className="size-5" />}
              title={`${m.auth.dev} ${shortAddress(address)}`}
              hint={m.auth.devHint}
              onClick={() => go('dev', address)}
              busy={signingIn}
            />
          ))}
          <WalletOption
            icon={<FlaskConical className="size-5" />}
            title={devWallets.length ? m.auth.devNew : m.auth.dev}
            hint={m.auth.devHint}
            onClick={() => go('dev')}
            busy={signingIn}
          />
        </>
      )}
    </div>
  );

  return (
    <AuthCard>
      <Logo size={30} />
      <h1 className="mt-6 text-[26px] leading-tight font-display font-semibold">
        {POLLAR_KEY ? m.auth.titlePollar : m.auth.title}
      </h1>
      <p className="mt-2 text-[15px] text-slate">{POLLAR_KEY ? m.auth.bodyPollar : m.auth.body}</p>
      <div className="mt-6">
        {POLLAR_KEY ? (
          <>
            <PollarSignIn onWallet={() => enter('pollar')} />
            <details className="mt-6 border-t-2 border-dashed border-ink/20 pt-4">
              <summary className="cursor-pointer font-display text-[16px] font-medium text-slate hover:text-ink">
                {m.auth.otherWallets}
              </summary>
              <div className="mt-3">{wallets}</div>
            </details>
          </>
        ) : (
          wallets
        )}
      </div>
      {signingIn && <p className="mt-4 text-[13.5px] font-semibold text-iris">{m.auth.signing}</p>}
    </AuthCard>
  );
}

/** Profile fields shared by the welcome step and the edit page. */
function ProfileForm({ onDone, full }: { onDone: () => void; full?: boolean }) {
  const { m } = useI18n();
  const { user, setUser } = useSession();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [handle, setHandle] = useState(user?.handle ?? '');
  const [name, setName] = useState(user?.displayName ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [taken, setTaken] = useState(false);
  const valid = handleSchema.safeParse(handle).success;

  const save = useMutation({
    mutationFn: () =>
      api.updateMe({
        handle: handle.trim().toLowerCase(),
        ...(full ? { displayName: name.trim() || null, bio: bio.trim() || null } : {}),
      }),
    onSuccess: (me) => {
      setUser(me);
      if (full) toast.ok(m.profile.saved);
      onDone();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'conflict') setTaken(true);
      else toast.error(errorMessage(err, m));
    },
  });

  const avatar = useMutation({
    mutationFn: (file: File) => api.uploadAvatar(file),
    onSuccess: (me) => setUser(me),
    onError: (err) => toast.error(errorMessage(err, m)),
  });

  if (!user) return null;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save.mutate();
      }}
    >
      {full && (
        <div className="flex items-center gap-4">
          <Avatar url={user.avatarUrl} name={displayName(user)} size={72} />
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) avatar.mutate(file);
            }}
          />
          <Button
            variant="soft"
            size="sm"
            busy={avatar.isPending}
            onClick={() => fileInput.current?.click()}
          >
            <Camera className="size-4" />
            {m.profile.changeAvatar}
          </Button>
        </div>
      )}
      <label>
        <span className="label">{m.profile.handle}</span>
        <div className="relative">
          <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 font-semibold text-haze">
            @
          </span>
          <input
            className={cx('field pl-9', taken && 'border-rose')}
            value={handle}
            autoComplete="username"
            autoCapitalize="none"
            maxLength={20}
            onChange={(e) => {
              setHandle(e.target.value.toLowerCase());
              setTaken(false);
            }}
            required
          />
        </div>
        <span
          className={cx(
            'mt-1.5 block text-[12.5px]',
            taken ? 'font-semibold text-rose' : 'text-slate',
          )}
        >
          {taken ? m.auth.handleTaken : m.auth.handleHint}
        </span>
      </label>
      {full && (
        <>
          <label>
            <span className="label">{m.profile.displayName}</span>
            <input
              className="field"
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            <span className="label">{m.profile.bio}</span>
            <textarea
              className="field min-h-24 resize-y"
              value={bio}
              maxLength={280}
              onChange={(e) => setBio(e.target.value)}
            />
          </label>
        </>
      )}
      <Button
        type="submit"
        variant={full ? 'primary' : 'go'}
        size="lg"
        busy={save.isPending}
        disabled={!valid}
      >
        {full ? m.common.save : m.auth.continue}
      </Button>
    </form>
  );
}

export function WelcomePage() {
  const { m } = useI18n();
  const { user } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  if (!user) return <Navigate to="/sign-in" replace />;
  return (
    <AuthCard>
      <h1 className="text-[26px] leading-tight font-display font-semibold">
        {m.auth.welcomeTitle}
      </h1>
      <p className="mt-2 mb-6 text-[15px] text-slate">{m.auth.welcomeBody}</p>
      <ProfileForm onDone={() => navigate(safeNext(params.get('next')), { replace: true })} />
    </AuthCard>
  );
}

export function EditProfilePage() {
  const { m } = useI18n();
  const { user } = useSession();
  const navigate = useNavigate();
  if (!user) return <Navigate to="/sign-in?next=/profile/edit" replace />;
  return (
    <div className="mx-auto max-w-lg">
      <h1 className="mb-5 text-[28px] font-display font-semibold">{m.profile.edit}</h1>
      <div className="panel p-6">
        <ProfileForm full onDone={() => navigate('/profile')} />
      </div>
    </div>
  );
}
