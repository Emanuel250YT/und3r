import { ApiError } from '@/lib/api';
import { WalletError } from '@/lib/wallets';
import type { Messages } from '@/i18n/es';

/** A sentence for the person: what failed and what to do. */
export function errorMessage(err: unknown, m: Messages): string {
  if (err instanceof WalletError) {
    if (err.message === 'pollar session' || err.message === 'no pollar wallet') {
      return m.auth.pollarSession;
    }
    if (err.reason === 'missing') return m.auth.freighterMissing;
    if (err.reason === 'rejected') return m.errors.wallet_rejected;
    if (err.reason === 'code') return m.auth.codeInvalid;
  }
  if (err instanceof ApiError) {
    const known = m.errors[err.code];
    if (known) {
      // contract refusals carry the contract's error name; keep it visible for support
      return err.code === 'chain_error' && err.message ? `${known} (${err.message})` : known;
    }
  }
  return m.common.error;
}
