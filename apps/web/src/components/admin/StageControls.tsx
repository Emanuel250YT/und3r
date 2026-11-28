import { useMutation, useQueryClient } from '@tanstack/react-query';
import { prizeTable, type Tournament } from '@und3r/core';
import { Ban, CalendarClock, FastForward, Heart, RefreshCw, Trophy } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { useToast } from '@/components/ui/Toaster';
import { Button, cx } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatCount, formatUsd } from '@/lib/format';

type Action = 'submission' | 'voting' | 'finished' | 'retry' | 'cancel';

/** `datetime-local` value of an ISO date, in local time. */
function toLocalInput(iso: string | null): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + 24 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * The admin's controls of one tournament: jump to a later stage now (closing
 * registration early if needed, which takes the start minimum: 80% of the
 * slots), move the current stage's deadline, cancel.
 * Every action asks for confirmation and says what will happen.
 */
export function StageControls({ t, compact }: { t: Tournament; compact?: boolean }) {
  const { m, f, plural, locale } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [pending, setPending] = useState<Action | null>(null);
  const deadline = t.status === 'submission' ? t.submissionEndsAt : t.votingEndsAt;
  const [endsAt, setEndsAt] = useState(() => toLocalInput(deadline));

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['tournaments'] });
    void qc.invalidateQueries({ queryKey: ['tournament', t.id] });
  };
  const run = useMutation({
    mutationFn: async (action: Action) => {
      if (action === 'cancel') return api.admin.cancel(t.id);
      if (action === 'retry') return api.admin.advance(t.id);
      return api.admin.setPhase(t.id, action);
    },
    onSuccess: (_r, action) => {
      toast.ok(action === 'cancel' ? m.admin.cancelled : m.admin.stage.changed);
      setPending(null);
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err, m)),
  });
  const schedule = useMutation({
    mutationFn: () => api.admin.schedule(t.id, new Date(endsAt).toISOString()),
    onSuccess: () => {
      toast.ok(m.admin.stage.deadlineSaved);
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err, m)),
  });

  const early = t.status === 'open' && t.entriesCount < t.slots;
  /** Entries still missing for the start minimum (80% of the slots); 0 once it is reached. */
  const missing = t.status === 'open' ? Math.max(0, t.minEntries - t.entriesCount) : 0;
  const consequence = (action: Action): string => {
    if (action === 'cancel') return m.admin.stage.cancelBody;
    if (action === 'finished') return m.admin.stage.toFinishedBody;
    if (action === 'retry') return m.admin.stage.retryBody;
    if (early) {
      const table = prizeTable(t.entriesCount, t.entryFeeUsd);
      const body = f(m.admin.stage.closeEarlyBody, {
        n: formatCount(t.entriesCount, locale),
        slots: formatCount(t.slots, locale),
        pool: formatUsd(table.prizePool, locale),
        paid: plural(m.admin.stage.paid, table.paidPlaces),
      });
      return action === 'voting' ? `${body} ${m.admin.stage.toVotingBody}` : body;
    }
    return action === 'voting' ? m.admin.stage.toVotingBody : m.admin.stage.toSubmissionBody;
  };

  const actions: {
    action: Action;
    label: string;
    icon: ReactNode;
    danger?: boolean;
    disabled?: boolean;
  }[] = [];
  if (t.status === 'open') {
    actions.push({
      action: 'submission',
      label: early ? m.admin.stage.closeAndSubmit : m.admin.stage.toSubmission,
      icon: <FastForward className="size-4" />,
      disabled: missing > 0,
    });
    actions.push({
      action: 'voting',
      label: m.admin.stage.closeAndVote,
      icon: <Heart className="size-4" />,
      disabled: missing > 0,
    });
  }
  if (t.status === 'submission') {
    actions.push({
      action: 'voting',
      label: m.admin.stage.toVoting,
      icon: <Heart className="size-4" />,
    });
  }
  if (t.status === 'voting') {
    actions.push({
      action: 'finished',
      label: m.admin.stage.toFinished,
      icon: <Trophy className="size-4" />,
    });
  }
  if (t.status === 'finalizing') {
    actions.push({
      action: 'retry',
      label: m.admin.stage.retry,
      icon: <RefreshCw className="size-4" />,
    });
  }
  if (['open', 'submission', 'voting', 'finalizing'].includes(t.status)) {
    actions.push({
      action: 'cancel',
      label: m.admin.cancelT,
      icon: <Ban className="size-4" />,
      danger: true,
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {!compact && (
        <p className="font-display text-[15px] font-medium text-slate">
          {f(m.admin.stage.now, { stage: m.status[t.status] })}
        </p>
      )}
      {missing > 0 && (
        <p
          id={`minimum-${t.id}`}
          className="rounded-(--radius-tile) border-2 border-ink bg-pastel-lemon p-3 text-[14px] font-semibold"
        >
          {f(plural(m.admin.stage.belowMinimum, missing), {
            min: formatCount(t.minEntries, locale),
          })}
        </p>
      )}
      <div className={cx('flex flex-col gap-2.5', compact && 'sm:flex-row sm:flex-wrap')}>
        {actions.map((a) => (
          <Button
            key={a.action}
            variant={a.danger ? 'danger' : a.action === 'cancel' ? 'soft' : 'primary'}
            size={compact ? 'sm' : 'md'}
            block={!compact}
            disabled={a.disabled}
            aria-describedby={a.disabled ? `minimum-${t.id}` : undefined}
            onClick={() => setPending(a.action)}
          >
            {a.icon}
            {a.label}
          </Button>
        ))}
      </div>

      {(t.status === 'submission' || t.status === 'voting') && (
        <form
          className="mt-1 flex flex-col gap-2 rounded-(--radius-tile) border-2 border-dashed border-ink/30 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            schedule.mutate();
          }}
        >
          <label className="label mb-0 flex items-center gap-1.5">
            <CalendarClock className="size-4" />
            {t.status === 'submission'
              ? m.admin.stage.deadlineSubmission
              : m.admin.stage.deadlineVoting}
          </label>
          <div className="flex gap-2">
            <input
              type="datetime-local"
              className="field py-2"
              value={endsAt}
              min={toLocalInput(new Date().toISOString())}
              onChange={(e) => setEndsAt(e.target.value)}
              required
            />
            <Button type="submit" variant="soft" size="md" busy={schedule.isPending}>
              {m.common.save}
            </Button>
          </div>
        </form>
      )}

      <Dialog
        open={pending !== null}
        onClose={() => setPending(null)}
        title={actions.find((a) => a.action === pending)?.label ?? ''}
        footer={
          <>
            <Button variant="soft" onClick={() => setPending(null)}>
              {m.common.cancel}
            </Button>
            <Button
              variant={pending === 'cancel' ? 'danger' : 'primary'}
              busy={run.isPending}
              onClick={() => pending && run.mutate(pending)}
            >
              {m.admin.stage.confirm}
            </Button>
          </>
        }
      >
        <p className="font-display text-[18px] font-medium">«{t.title}»</p>
        <p className="mt-2 text-[15.5px] leading-relaxed">{pending ? consequence(pending) : ''}</p>
      </Dialog>
    </div>
  );
}
