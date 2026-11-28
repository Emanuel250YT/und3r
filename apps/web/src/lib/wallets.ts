/**
 * Wallets sign two things: the SEP-10 sign-in challenge and the transactions
 * the API prepares (entries, claims, the test-USDC trustline). Three kinds:
 * - Pollar: email or Google sign-in with an embedded wallet (src/lib/pollar);
 * - Freighter, the browser extension;
 * - a test wallet: a keypair kept in this browser's storage, offered only on
 *   the test network so anyone can try und3r without installing anything.
 */
import { waitForPollarWallet } from '@/lib/pollar/store';

export type WalletKind = 'pollar' | 'freighter' | 'dev';

export interface Wallet {
  kind: WalletKind;
  address: string;
  /** Returns the signed transaction as base64 XDR. */
  signTransaction(xdr: string, networkPassphrase: string): Promise<string>;
  /** Signs a SEP-10 challenge when the wallet does it differently from a transaction. */
  signChallenge?(xdr: string, networkPassphrase: string): Promise<string>;
}

/** A failure on the wallet side: not installed, or the person declined. */
export class WalletError extends Error {
  constructor(
    readonly reason: 'missing' | 'rejected' | 'code' | 'unknown',
    message: string,
  ) {
    super(message);
    this.name = 'WalletError';
  }
}

// --- Freighter -------------------------------------------------------------------

async function freighterApi() {
  return import('@stellar/freighter-api');
}

export async function connectFreighter(): Promise<Wallet> {
  const freighter = await freighterApi();
  const connected = await freighter.isConnected();
  if (!connected.isConnected) throw new WalletError('missing', 'Freighter is not installed');
  const access = await freighter.requestAccess();
  if (access.error || !access.address) {
    throw new WalletError('rejected', String(access.error?.message ?? 'access refused'));
  }
  return freighterWallet(access.address);
}

export function freighterWallet(address: string): Wallet {
  return {
    kind: 'freighter',
    address,
    async signTransaction(xdr, networkPassphrase) {
      const freighter = await freighterApi();
      const signed = await freighter.signTransaction(xdr, { networkPassphrase, address });
      if (signed.error || !signed.signedTxXdr) {
        throw new WalletError('rejected', String(signed.error?.message ?? 'signature refused'));
      }
      return signed.signedTxXdr;
    },
  };
}

// --- test wallet -----------------------------------------------------------------

const DEV_KEYS = 'und3r.devWallets';

interface DevKey {
  address: string;
  secret: string;
}

function readDevKeys(): DevKey[] {
  try {
    const raw = localStorage.getItem(DEV_KEYS);
    return raw ? (JSON.parse(raw) as DevKey[]) : [];
  } catch {
    return [];
  }
}

function writeDevKeys(keys: DevKey[]) {
  localStorage.setItem(DEV_KEYS, JSON.stringify(keys));
}

export function listDevWallets(): string[] {
  return readDevKeys().map((k) => k.address);
}

/** Opens the test wallet `address`, or a new one when omitted. */
export async function connectDev(address?: string): Promise<Wallet> {
  const { Keypair } = await import('@stellar/stellar-sdk');
  const keys = readDevKeys();
  if (address) {
    if (!keys.some((k) => k.address === address)) {
      throw new WalletError('missing', 'unknown test wallet');
    }
    return devWallet(address);
  }
  const kp = Keypair.random();
  writeDevKeys([...keys, { address: kp.publicKey(), secret: kp.secret() }]);
  return devWallet(kp.publicKey());
}

export function devWallet(address: string): Wallet {
  return {
    kind: 'dev',
    address,
    async signTransaction(xdr, networkPassphrase) {
      const key = readDevKeys().find((k) => k.address === address);
      if (!key) throw new WalletError('missing', 'test wallet not in this browser');
      const { Keypair, TransactionBuilder } = await import('@stellar/stellar-sdk');
      const tx = TransactionBuilder.fromXDR(xdr, networkPassphrase);
      tx.sign(Keypair.fromSecret(key.secret));
      return tx.toXDR();
    },
  };
}

/** A saved Pollar session: signs once Pollar restored the same wallet. */
function pollarSessionWallet(address: string): Wallet {
  const ready = async () => {
    try {
      return await waitForPollarWallet(address);
    } catch {
      throw new WalletError('missing', 'pollar session');
    }
  };
  return {
    kind: 'pollar',
    address,
    signTransaction: async (xdr, passphrase) => (await ready()).signTransaction(xdr, passphrase),
  };
}

/** Rebuilds the wallet of a saved session. */
export function restoreWallet(kind: WalletKind, address: string): Wallet {
  if (kind === 'dev') return devWallet(address);
  if (kind === 'pollar') return pollarSessionWallet(address);
  return freighterWallet(address);
}
