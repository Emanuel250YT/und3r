/**
 * Pollar (https://docs.pollar.xyz): email or Google sign-in with an embedded
 * Stellar wallet, so artists can enter tournaments without installing a
 * wallet. Loaded as its own chunk, only when VITE_POLLAR_PUBLISHABLE_KEY is
 * set (src/app/App.tsx).
 *
 * - The provider sits beside the app, not around it: nothing waits for it, and
 *   its own modals (signature confirmations, recovery) render as overlays.
 * - Transactions: `signTx(xdr, { skipSponsorship: true })`; the und3r API pays
 *   the fees with its sponsor (fee bump), not Pollar.
 * - Sign-in challenges (SEP-10): `stellar.sep10.sign`.
 * - A passkey smart wallet (a C address) cannot sign SEP-10 or classic
 *   transactions: it is reported as unsupported, never used.
 */
import '@pollar/react/styles.css';
import { PollarClient, type AuthState } from '@pollar/core';
import { PollarProvider, usePollar } from '@pollar/react';
import { useEffect, useMemo } from 'react';
import { publishPollar } from '@/lib/pollar/store';
import { WalletError, type Wallet } from '@/lib/wallets';

type Network = 'testnet' | 'mainnet';

const PASSPHRASES: Record<Network, string> = {
  testnet: 'Test SDF Network ; September 2015',
  mainnet: 'Public Global Stellar Network ; September 2015',
};

/**
 * Resolves once Pollar's login reaches a state `done` accepts. An error state
 * rejects, and so does a cancelled login (back to idle after it started).
 */
function waitFor(
  client: PollarClient,
  done: (s: AuthState) => boolean,
  timeoutMs = 180_000,
): Promise<AuthState> {
  return new Promise((resolve, reject) => {
    let off: () => void = () => {};
    let settled = false;
    let started = false;
    const finish = (fn: () => void) => {
      settled = true;
      clearTimeout(timer);
      off();
      fn();
    };
    const timer = setTimeout(
      () => finish(() => reject(new WalletError('unknown', 'timeout'))),
      timeoutMs,
    );
    const check = (s: AuthState) => {
      if (settled) return;
      if (s.step !== 'idle') started = true;
      else if (started) return finish(() => reject(new WalletError('rejected', 'cancelled')));
      if (s.step === 'error') {
        console.warn('[pollar] login failed:', s.errorCode, s.message);
        const reason = /CODE_(INVALID|EXPIRED)/.test(s.errorCode) ? 'code' : 'unknown';
        return finish(() => reject(new WalletError(reason, s.errorCode)));
      }
      if (done(s)) finish(() => resolve(s));
    };
    off = client.onAuthStateChange(check);
  });
}

/** SEP-10 challenge domains, read from the challenge itself (our own API issued it). */
async function challengeDomains(xdr: string, passphrase: string) {
  const { TransactionBuilder } = await import('@stellar/stellar-sdk');
  const tx = TransactionBuilder.fromXDR(xdr, passphrase);
  const ops = 'operations' in tx ? tx.operations : [];
  let homeDomain = '';
  let webAuthDomain = '';
  for (const op of ops) {
    if (op.type !== 'manageData') continue;
    if (!homeDomain && op.name.endsWith(' auth')) homeDomain = op.name.slice(0, -' auth'.length);
    if (op.name === 'web_auth_domain' && op.value) webAuthDomain = op.value.toString();
  }
  return { homeDomain, webAuthDomain: webAuthDomain || homeDomain };
}

function pollarWallet(client: PollarClient, address: string, network: Network): Wallet {
  const passphrase = PASSPHRASES[network];
  const sameNetwork = (p: string) => {
    if (p !== passphrase) throw new WalletError('unknown', 'network');
  };
  return {
    kind: 'pollar',
    address,
    async signTransaction(xdr, networkPassphrase) {
      sameNetwork(networkPassphrase);
      const r = await client.signTx(xdr, { skipSponsorship: true });
      if (r.status === 'signed') return r.signedXdr;
      const why = `${'code' in r ? (r.code ?? '') : ''} ${'details' in r ? (r.details ?? '') : ''}`;
      throw new WalletError(/reject|denied|cancel/i.test(why) ? 'rejected' : 'unknown', why.trim());
    },
    async signChallenge(xdr, networkPassphrase) {
      sameNetwork(networkPassphrase);
      const domains = await challengeDomains(xdr, networkPassphrase);
      const r = await client.stellar.sep10.sign({
        challengeXdr: xdr,
        homeDomains: domains.homeDomain,
        webAuthDomain: domains.webAuthDomain,
      });
      if (r.status === 'signed') return r.signedXdr;
      throw new WalletError('unknown', 'code' in r ? String(r.code) : 'sep10');
    },
  };
}

function Controller({ network }: { network: Network }) {
  const p = usePollar();
  const client = p.getClient();
  const info = p.isAuthenticated && p.verified ? p.wallet : null;
  const unsupported = !!info && info.custody === 'smart';
  const { logout, configStatus } = p;
  const address = info?.address ?? null;
  const wallet = useMemo(
    () => (address && !unsupported ? pollarWallet(client, address, network) : null),
    [client, address, unsupported, network],
  );

  useEffect(() => {
    publishPollar({
      ready: configStatus === 'ready',
      wallet,
      unsupported,
      async sendEmailCode(email) {
        const started = waitFor(client, (s) => s.step === 'entering_email');
        client.beginEmailLogin();
        await started;
        const sent = waitFor(client, (s) => s.step === 'entering_code');
        client.sendEmailCode(email);
        await sent;
      },
      async verifyEmailCode(code) {
        const done = waitFor(client, (s) => s.step === 'authenticated');
        client.verifyEmailCode(code);
        await done;
      },
      async google() {
        const done = waitFor(client, (s) => s.step === 'authenticated');
        client.login({ provider: 'google' });
        await done;
      },
      cancel: () => client.cancelLogin(),
      logout: async () => logout(),
    });
  }, [client, wallet, unsupported, configStatus, logout]);
  useEffect(() => () => publishPollar(null), []);
  return null;
}

/*
 * One client per key and network for the page's lifetime: StrictMode mounts
 * the provider twice in development, and two clients sharing one persisted
 * session trip Pollar's refresh-token reuse detection.
 */
const clients = new Map<string, PollarClient>();

function clientFor(apiKey: string, network: Network): PollarClient {
  const key = `${network}:${apiKey}`;
  let client = clients.get(key);
  if (!client) {
    client = new PollarClient({ apiKey, stellarNetwork: network });
    clients.set(key, client);
  }
  return client;
}

export default function PollarRoot({ apiKey, network }: { apiKey: string; network: Network }) {
  return (
    <PollarProvider client={clientFor(apiKey, network)}>
      <Controller network={network} />
    </PollarProvider>
  );
}
