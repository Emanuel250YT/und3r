/**
 * The bridge between the app and Pollar without loading Pollar: the Pollar
 * chunk (src/lib/pollar/PollarRoot.tsx, loaded only when a publishable key is
 * configured) publishes what Pollar can do, and the session and the sign-in
 * page read it from here.
 */
import { useSyncExternalStore } from 'react';
import type { Wallet } from '@/lib/wallets';

export interface PollarApi {
  /** Pollar loaded this app's configuration (login methods). */
  ready: boolean;
  /** The signed-in Pollar wallet once Pollar confirmed the session; null otherwise. */
  wallet: Wallet | null;
  /** Signed in with a wallet und3r cannot use (a passkey smart wallet, C... address). */
  unsupported: boolean;
  /** Email login, step 1: Pollar emails a code to `email`. */
  sendEmailCode(email: string): Promise<void>;
  /** Email login, step 2: resolves once Pollar signed the person in. */
  verifyEmailCode(code: string): Promise<void>;
  google(): Promise<void>;
  cancel(): void;
  logout(): Promise<void>;
}

let current: PollarApi | null = null;
const listeners = new Set<() => void>();

export function publishPollar(api: PollarApi | null) {
  current = api;
  listeners.forEach((l) => l());
}

export function getPollar(): PollarApi | null {
  return current;
}

export function subscribePollar(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Pollar as published, or null while it loads (or when this build has no key). */
export function usePollarApi(): PollarApi | null {
  return useSyncExternalStore(subscribePollar, getPollar, () => null);
}

/** The publishable key of this build; empty means no Pollar. */
export const POLLAR_KEY = String(import.meta.env.VITE_POLLAR_PUBLISHABLE_KEY ?? '').trim();

/** A key belongs to one network: `pub_testnet_…` or `pub_mainnet_…`. */
export function pollarNetworkFor(key: string): 'testnet' | 'mainnet' {
  return key.startsWith('pub_mainnet_') ? 'mainnet' : 'testnet';
}

/**
 * Resolves with the Pollar wallet (of `address` when given) once Pollar has
 * it: after a login, or after a reload restored the session (the app is
 * usable before Pollar is). Rejects after `timeoutMs`.
 */
export function waitForPollarWallet(address?: string, timeoutMs = 20_000): Promise<Wallet> {
  return new Promise((resolve, reject) => {
    const check = () => {
      const wallet = current?.wallet;
      if (wallet && (!address || wallet.address === address)) {
        clearTimeout(timer);
        off();
        resolve(wallet);
        return true;
      }
      return false;
    };
    const off = subscribePollar(() => void check());
    const timer = setTimeout(() => {
      off();
      reject(new Error('pollar session not restored'));
    }, timeoutMs);
    check();
  });
}
