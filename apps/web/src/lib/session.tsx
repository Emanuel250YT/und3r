import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppConfig, Me, PreparedTx } from '@und3r/core';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, onUnauthorized, setApiToken } from '@/lib/api';
import { getPollar } from '@/lib/pollar/store';
import {
  WalletError,
  connectDev,
  connectFreighter,
  restoreWallet,
  type Wallet,
  type WalletKind,
} from '@/lib/wallets';

/** The wallet of a fresh sign-in of `kind` (Pollar: the one its login just produced). */
async function connect(kind: WalletKind, devAddress?: string): Promise<Wallet> {
  if (kind === 'dev') return connectDev(devAddress);
  if (kind === 'freighter') return connectFreighter();
  const wallet = getPollar()?.wallet;
  if (!wallet) throw new WalletError('missing', 'no pollar wallet');
  return wallet;
}

const STORAGE_KEY = 'und3r.session';

interface Stored {
  token: string;
  kind: WalletKind;
  user: Me;
}

function readStored(): Stored | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

function writeStored(value: Stored | null) {
  try {
    if (value) localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // storage blocked: the session lasts until reload
  }
}

interface Session {
  config: AppConfig | undefined;
  user: Me | null;
  wallet: Wallet | null;
  signingIn: boolean;
  signIn: (kind: WalletKind, devAddress?: string) => Promise<Me>;
  signOut: () => void;
  setUser: (user: Me) => void;
  /** Signs a prepared transaction with the session's wallet and submits it through the API. */
  signAndSubmit: (tx: PreparedTx) => Promise<string>;
}

const SessionContext = createContext<Session | null>(null);

// Set before the first render so the first queries already carry the token.
const initial = readStored();
setApiToken(initial?.token ?? null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [stored, setStored] = useState<Stored | null>(initial);
  const [signingIn, setSigningIn] = useState(false);

  const config = useQuery({ queryKey: ['config'], queryFn: api.config, staleTime: Infinity });

  const save = useCallback((next: Stored | null) => {
    setApiToken(next?.token ?? null);
    writeStored(next);
    setStored(next);
  }, []);

  const signOut = useCallback(() => {
    if (readStored()?.kind === 'pollar') void getPollar()?.logout();
    save(null);
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] === 'me' });
    void queryClient.invalidateQueries();
  }, [queryClient, save]);

  useEffect(() => {
    onUnauthorized(signOut);
    return () => onUnauthorized(null);
  }, [signOut]);

  // Refresh the profile once per load; a 401 signs out through the handler above.
  useEffect(() => {
    if (!initial) return;
    api
      .me()
      .then((user) => {
        const current = readStored();
        if (current) save({ ...current, user });
      })
      .catch(() => undefined);
  }, [save]);

  const wallet = useMemo(
    () => (stored ? restoreWallet(stored.kind, stored.user.address) : null),
    [stored],
  );

  const signIn = useCallback(
    async (kind: WalletKind, devAddress?: string) => {
      setSigningIn(true);
      try {
        const w = await connect(kind, devAddress);
        const challenge = await api.challenge(w.address);
        const sign = w.signChallenge ?? w.signTransaction;
        const signed = await sign.call(w, challenge.transaction, challenge.networkPassphrase);
        const session = await api.verify(signed);
        save({ token: session.token, kind, user: session.user });
        void queryClient.invalidateQueries();
        return session.user;
      } finally {
        setSigningIn(false);
      }
    },
    [queryClient, save],
  );

  const setUser = useCallback(
    (user: Me) => {
      const current = readStored();
      if (current) save({ ...current, user });
    },
    [save],
  );

  const signAndSubmit = useCallback(
    async (tx: PreparedTx) => {
      if (!wallet) throw new Error('not signed in');
      const signed = await wallet.signTransaction(tx.xdr, tx.networkPassphrase);
      const sent = await api.submitTx(signed);
      return sent.hash;
    },
    [wallet],
  );

  const value = useMemo<Session>(
    () => ({
      config: config.data,
      user: stored?.user ?? null,
      wallet,
      signingIn,
      signIn,
      signOut,
      setUser,
      signAndSubmit,
    }),
    [config.data, stored, wallet, signingIn, signIn, signOut, setUser, signAndSubmit],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession outside SessionProvider');
  return ctx;
}
