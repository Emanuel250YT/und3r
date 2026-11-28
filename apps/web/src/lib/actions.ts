import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useSession } from '@/lib/session';
import { useToast } from '@/components/ui/Toaster';
import { useI18n } from '@/i18n';
import { formatUsd } from '@/lib/format';

/** Buys `count` entries: the API prepares `enter`, the wallet signs, the API submits and syncs. */
export function useEnter(tournamentId: string) {
  const { signAndSubmit } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const { m, plural } = useI18n();
  return useMutation({
    mutationFn: async (count: number) => {
      const prepared = await api.enter(tournamentId, count);
      await signAndSubmit(prepared);
      return api.syncEntries(tournamentId);
    },
    onSuccess: (_entries, count) => {
      toast.ok(plural(m.enter.done, count));
      void qc.invalidateQueries({ queryKey: ['tournament', tournamentId] });
      void qc.invalidateQueries({ queryKey: ['me'] });
      void qc.invalidateQueries({ queryKey: ['tournaments'] });
    },
    onError: (err) => toast.error(errorMessage(err, m)),
  });
}

/** Collects a prize (or a refund of a cancelled tournament). */
export function useClaim() {
  const { signAndSubmit } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const { m, f, locale } = useI18n();
  return useMutation({
    mutationFn: async ({ tournamentId }: { tournamentId: string; amount: string }) => {
      const prepared = await api.claim(tournamentId);
      return signAndSubmit(prepared);
    },
    onSuccess: (_hash, { tournamentId, amount }) => {
      toast.ok(f(m.wallet.claimedToast, { amount: formatUsd(amount, locale) }));
      void qc.invalidateQueries({ queryKey: ['me'] });
      void qc.invalidateQueries({ queryKey: ['tournament', tournamentId] });
    },
    onError: (err) => toast.error(errorMessage(err, m)),
  });
}

/** Test network: trustline (signed by the wallet) then 1,000 test USDC from the API. */
export function useFaucet() {
  const { signAndSubmit, config } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const { m } = useI18n();
  return useMutation({
    mutationFn: async () => {
      const trust = await api.faucetTrustline();
      if (trust.xdr) {
        await signAndSubmit({
          xdr: trust.xdr,
          networkPassphrase: trust.networkPassphrase ?? config?.networkPassphrase ?? '',
        });
      }
      return api.faucet();
    },
    onSuccess: () => {
      toast.ok(m.wallet.faucetDone);
      void qc.invalidateQueries({ queryKey: ['me', 'balance'] });
    },
    onError: (err) => toast.error(errorMessage(err, m)),
  });
}
