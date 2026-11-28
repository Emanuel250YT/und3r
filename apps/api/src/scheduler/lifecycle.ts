import type { FastifyBaseLogger } from 'fastify';
import { feeStroops, minEntriesToStart, type SetPhase, type TournamentStatus } from '@und3r/core';
import { NOBODY_ENTERED, type ChainGateway } from '@/chain/gateway';
import type { Db } from '@/db/client';
import type { TournamentRow } from '@/db/schema';
import { HOUR_MS, type Clock } from '@/lib/clock';
import { belowMinimum, conflict, invalid, notFound, phaseClosed } from '@/lib/errors';
import { insertClaims } from '@/modules/claims/repository';
import type { FillListener } from '@/modules/entries/service';
import { entryCountsByUser } from '@/modules/entries/repository';
import type { Finalizer } from '@/modules/results/finalizer';
import type { TemplatesService } from '@/modules/templates/service';
import {
  entriesCountAtLeast,
  findTournament,
  tournamentsInStatus,
  transitionTournament,
  updateTournament,
} from '@/modules/tournaments/repository';

/** The stages in order (`cancelled` is off the line). */
const STAGES: readonly TournamentStatus[] = [
  'open',
  'submission',
  'voting',
  'finalizing',
  'finished',
];

/**
 * The tournament lifecycle (docs/API.md, "Lifecycle"). Every step is
 * idempotent: transitions are guarded by the current status, on-chain steps
 * check the chain first and are retried by the next tick when they fail.
 */
export class Lifecycle implements FillListener {
  private running: Promise<void> | null = null;
  private rerun = false;
  private timer: NodeJS.Timeout | null = null;
  private stopped = true;
  /** Serialises the scheduler's runs and the admin's phase changes. */
  private lock: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: Db,
    private readonly chain: ChainGateway,
    private readonly templates: TemplatesService,
    private readonly finalizer: Finalizer,
    private readonly clock: Clock,
    private readonly log: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>,
  ) {}

  /** Runs every step once. Concurrent calls share the run in progress (then run once more). */
  tick(): Promise<void> {
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.rerun = false;
          await this.exclusive(() => this.runSteps());
        } while (this.rerun);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  /** Starts ticking every `intervalMs` (the first tick runs right away). */
  start(intervalMs: number): void {
    this.stopped = false;
    const loop = async () => {
      await this.tick().catch((err) => this.log.error({ err }, 'lifecycle tick failed'));
      if (!this.stopped) this.timer = setTimeout(loop, intervalMs);
    };
    this.timer = setTimeout(loop, 0);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.running?.catch(() => undefined);
  }

  /** Asks for a tick soon (no-op when the scheduler is not running, as in tests). */
  kick(): void {
    if (this.stopped) return;
    void this.tick().catch((err) => this.log.error({ err }, 'lifecycle tick failed'));
  }

  private exclusive<T>(run: () => Promise<T>): Promise<T> {
    const next = this.lock.then(run);
    this.lock = next.catch(() => undefined);
    return next;
  }

  private async runSteps(): Promise<void> {
    await this.step('fill', () => this.fillAndExpire());
    await this.step('templates', () => this.templates.ensureAll());
    await this.step('submission', () => this.endSubmissions());
    await this.step('voting', () => this.endVotings());
    await this.step('settle', () => this.settleAll());
  }

  private async step(name: string, run: () => Promise<unknown>): Promise<void> {
    try {
      await run();
    } catch (err) {
      this.log.error({ err, step: name }, 'lifecycle step failed');
    }
  }

  // --- step 2: open → submission (full, or the minimum at the deadline), or cancelled --------

  private async fillAndExpire(): Promise<void> {
    for (const t of await tournamentsInStatus(this.db, 'open')) {
      await this.guard(t, async () => {
        const onChain = await this.chain.getTournament(BigInt(t.id));
        if (!onChain || onChain.status === 'cancelled') {
          // Unknown to the contract (e.g. a database kept across chain resets) or cancelled
          // on-chain by anyone after its deadline: it can take no entries, so close it.
          this.log.warn(
            { tournament: t.id, onChain: onChain?.status ?? null },
            'open tournament takes no entries on-chain: cancelling',
          );
          await this.cancelNow(t);
          return;
        }
        const full = t.entriesCount >= t.slots || onChain.status === 'full';
        if (full) {
          await this.markFilled(t, onChain.entries);
        } else if (t.registrationDeadline && this.clock.now() >= t.registrationDeadline) {
          // The deadline: it starts with the entries taken when they reach the minimum
          // (80% of the slots, counted on-chain), else it is cancelled and refunded.
          if (onChain.entries >= minEntriesToStart(t.slots)) {
            this.log.info(
              { tournament: t.id, entries: onChain.entries, slots: t.slots },
              'registration deadline with the minimum: starting',
            );
            await this.closeRegistrationNow(t);
          } else {
            this.log.info(
              { tournament: t.id, entries: onChain.entries, slots: t.slots },
              'registration deadline short of the minimum: cancelling',
            );
            await this.cancelNow(t);
          }
        }
      });
    }
  }

  /** FillListener: called by `entries/sync` so a full tournament starts without waiting. */
  async checkFilled(tournamentId: number): Promise<void> {
    const t = await findTournament(this.db, tournamentId);
    if (!t || t.status !== 'open') return;
    const onChain = await this.chain.getTournament(BigInt(t.id));
    if (t.entriesCount >= t.slots || onChain?.status === 'full') {
      await this.markFilled(t, onChain?.entries ?? 0);
      this.kick();
    }
  }

  /**
   * Registration closed (full, or closed with the minimum by an admin or at
   * the deadline): submission starts.
   * `entriesCount` is raised to the on-chain count so the prize pool is never
   * computed on fewer entries than were paid (some entrants may not have
   * synced yet); the contract settles on its own count.
   */
  private async markFilled(t: TournamentRow, chainEntries: number): Promise<TournamentRow | null> {
    const now = this.clock.now();
    const moved = await transitionTournament(this.db, t.id, 'open', {
      status: 'submission',
      filledAt: now,
      submissionEndsAt: after(now, t.submissionHours),
      entriesCount: entriesCountAtLeast(chainEntries),
    });
    if (moved) {
      const early = moved.entriesCount < moved.slots;
      this.log.info(
        { tournament: t.id, entries: moved.entriesCount, slots: moved.slots },
        early ? 'registration closed early: submission phase' : 'tournament full: submission phase',
      );
    }
    return moved;
  }

  /**
   * Ends registration now with the entries taken: the on-chain `close`
   * (unless the contract already has it full), then the submission phase.
   * Refused when nobody entered or under the minimum, 80% of the slots
   * counted on-chain (the admin cancels such a tournament instead).
   */
  private async closeRegistrationNow(t: TournamentRow): Promise<void> {
    const id = BigInt(t.id);
    let onChain = await this.chain.getTournament(id);
    if (!onChain) throw conflict('this tournament is not on-chain');
    if (onChain.status === 'open') {
      if (onChain.entries === 0) throw conflict(NOBODY_ENTERED);
      const min = minEntriesToStart(onChain.slots);
      if (onChain.entries < min) {
        throw belowMinimum(
          `${onChain.entries} of ${onChain.slots} entries: a tournament starts with at least ${min} ` +
            '(80% of its slots); wait for more entries or cancel it (entries are refunded)',
        );
      }
      await this.chain.closeRegistration({ id });
      onChain = await this.chain.getTournament(id);
      if (!onChain) throw conflict('this tournament is not on-chain');
    }
    if (onChain.status !== 'full') {
      throw phaseClosed(`registration cannot close: the tournament is ${onChain.status} on-chain`);
    }
    await this.markFilled(t, onChain.entries);
  }

  // --- step 3: submission → voting ---------------------------------------------------------------

  private async endSubmissions(): Promise<void> {
    const now = this.clock.now();
    for (const t of await tournamentsInStatus(this.db, 'submission')) {
      if (t.submissionEndsAt && now >= t.submissionEndsAt) await this.startVoting(t);
    }
  }

  private async startVoting(t: TournamentRow): Promise<TournamentRow | null> {
    const now = this.clock.now();
    return transitionTournament(this.db, t.id, 'submission', {
      status: 'voting',
      submissionEndsAt: t.submissionEndsAt && t.submissionEndsAt < now ? t.submissionEndsAt : now,
      votingEndsAt: after(now, t.votingHours),
    });
  }

  // --- step 4: voting → finalizing (or cancelled when nobody submitted) -----------------------------

  private async endVotings(): Promise<void> {
    const now = this.clock.now();
    for (const t of await tournamentsInStatus(this.db, 'voting')) {
      if (t.votingEndsAt && now >= t.votingEndsAt) {
        await this.guard(t, () => this.closeVoting(t));
      }
    }
  }

  private async closeVoting(t: TournamentRow): Promise<void> {
    if (t.votingEndsAt && this.clock.now() < t.votingEndsAt) {
      await updateTournament(this.db, t.id, { votingEndsAt: this.clock.now() });
    }
    const outcome = await this.finalizer.finalize(t.id);
    if (outcome === 'empty') {
      this.log.warn({ tournament: t.id }, 'nobody submitted: cancelling');
      await this.cancelNow(t);
    }
  }

  // --- step 5: finalizing → finished once settled on-chain ----------------------------------------

  private async settleAll(): Promise<void> {
    for (const t of await tournamentsInStatus(this.db, 'finalizing')) {
      await this.guard(t, () => this.settle(t));
    }
  }

  private async settle(t: TournamentRow): Promise<void> {
    if (!t.payoutRoot) throw new Error(`tournament ${t.id} is finalizing without a payout root`);
    const id = BigInt(t.id);
    const onChain = await this.chain.getTournament(id);
    if (!onChain) throw new Error(`tournament ${t.id} is not on-chain`);
    let hash = t.settleTxHash;
    if (onChain.status === 'settled') {
      if (onChain.root !== t.payoutRoot) {
        this.log.error(
          { tournament: t.id, chainRoot: onChain.root, root: t.payoutRoot },
          'settled on-chain with another payout root',
        );
      }
    } else if (onChain.status === 'full') {
      hash = await this.chain.settleTournament({ id, root: Buffer.from(t.payoutRoot, 'hex') });
    } else {
      throw new Error(`tournament ${t.id} cannot settle: on-chain status ${onChain.status}`);
    }
    const done = await transitionTournament(this.db, t.id, 'finalizing', {
      status: 'finished',
      finishedAt: this.clock.now(),
      settleTxHash: hash,
      chainError: null,
    });
    if (done) this.log.info({ tournament: t.id }, 'tournament settled');
  }

  // --- cancellation -------------------------------------------------------------------------------------

  /** Cancels on-chain (unless it already is) and makes every synced entry refundable. */
  cancel(t: TournamentRow): Promise<TournamentRow> {
    return this.exclusive(() => this.cancelNow(t));
  }

  private async cancelNow(t: TournamentRow): Promise<TournamentRow> {
    if (t.status === 'finished') throw phaseClosed('a finished tournament cannot be cancelled');
    if (t.status === 'cancelled') return t;
    const id = BigInt(t.id);
    const onChain = await this.chain.getTournament(id);
    if (onChain?.status === 'settled') throw conflict('the tournament is settled on-chain');
    let hash: string | null = null;
    if (onChain && onChain.status !== 'cancelled') {
      hash = await this.chain.cancelTournament({ id });
    }
    const now = this.clock.now();
    return this.db.transaction(async (tx) => {
      const moved = await transitionTournament(
        tx,
        t.id,
        ['open', 'submission', 'voting', 'finalizing'],
        { status: 'cancelled', cancelledAt: now, cancelTxHash: hash, chainError: null },
      );
      if (!moved) return (await findTournament(tx, t.id))!;
      const fee = feeStroops(t.entryFeeUsd);
      const counts = await entryCountsByUser(tx, t.id);
      await insertClaims(
        tx,
        [...counts].map(([userId, n]) => ({
          tournamentId: t.id,
          userId,
          kind: 'refund' as const,
          amount: fee * BigInt(n),
          createdAt: now,
        })),
      );
      this.log.info({ tournament: t.id }, 'tournament cancelled');
      return moved;
    });
  }

  // --- admin ----------------------------------------------------------------------------------------------

  /** Moves the tournament to its next phase now. */
  advance(tournamentId: number): Promise<TournamentRow> {
    return this.exclusive(() => this.advanceNow(tournamentId));
  }

  private async advanceNow(tournamentId: number): Promise<TournamentRow> {
    const t = await this.find(tournamentId);
    switch (t.status) {
      case 'open':
        // Closes registration now with the minimum or more (as `setPhase` to submission).
        await this.closeRegistrationNow(t);
        break;
      case 'submission':
        await this.startVoting(t);
        break;
      case 'voting':
        await this.closeVoting(t);
        await this.settleNow(t.id);
        break;
      case 'finalizing':
        await this.settleNow(t.id);
        break;
      default:
        throw phaseClosed(`a ${t.status} tournament has no next phase`);
    }
    this.kick();
    return this.find(t.id);
  }

  /**
   * Moves the tournament forward to `to` now, running every stage in between:
   * from `open` registration closes with the entries taken (at least the
   * minimum, 80% of the slots), then
   * submission → voting, then results and settlement for `finished`.
   */
  setPhase(tournamentId: number, to: SetPhase['to']): Promise<TournamentRow> {
    return this.exclusive(() => this.setPhaseNow(tournamentId, to));
  }

  private async setPhaseNow(tournamentId: number, to: SetPhase['to']): Promise<TournamentRow> {
    let t = await this.find(tournamentId);
    if (t.status === 'cancelled' || t.status === 'finished') {
      throw phaseClosed(`a ${t.status} tournament has no next phase`);
    }
    const current = STAGES.indexOf(t.status);
    const target = STAGES.indexOf(to);
    if (current === target) throw phaseClosed(`the tournament is already in ${to}`);
    if (current > target) throw phaseClosed(`the tournament is already past ${to}`);

    if (t.status === 'open') {
      await this.closeRegistrationNow(t);
      t = await this.find(t.id);
    }
    if (to !== 'submission' && t.status === 'submission') {
      await this.startVoting(t);
      t = await this.find(t.id);
    }
    if (to === 'finished') {
      // As `advance` from voting: rank and settle (cancelled when nobody submitted).
      if (t.status === 'voting') {
        await this.closeVoting(t);
        t = await this.find(t.id);
      }
      if (t.status === 'finalizing') await this.settleNow(t.id);
    }
    this.kick();
    return this.find(t.id);
  }

  /**
   * Moves the end of the current stage (`submissionEndsAt` in submission,
   * `votingEndsAt` in voting) to `endsAt`, which must be in the future; the
   * scheduler ends the stage then.
   */
  reschedule(tournamentId: number, endsAt: Date): Promise<TournamentRow> {
    return this.exclusive(async () => {
      if (endsAt.getTime() <= this.clock.now().getTime()) {
        throw invalid('endsAt: must be in the future');
      }
      const t = await this.find(tournamentId);
      const patch =
        t.status === 'submission'
          ? { submissionEndsAt: endsAt }
          : t.status === 'voting'
            ? { votingEndsAt: endsAt }
            : null;
      if (!patch) {
        throw phaseClosed(
          `only the submission or voting stage can be rescheduled, not ${t.status}`,
        );
      }
      const moved = await transitionTournament(this.db, t.id, t.status, patch);
      if (!moved) throw phaseClosed('the stage ended meanwhile');
      this.log.info({ tournament: t.id, status: t.status, endsAt }, 'stage end rescheduled');
      return moved;
    });
  }

  private async find(tournamentId: number): Promise<TournamentRow> {
    const t = await findTournament(this.db, tournamentId);
    if (!t) throw notFound('tournament not found');
    return t;
  }

  private async settleNow(tournamentId: number): Promise<void> {
    const t = await findTournament(this.db, tournamentId);
    if (t?.status === 'finalizing') await this.guard(t, () => this.settle(t));
  }

  /** Runs an on-chain step; a failure is logged and stored for the next tick to retry. */
  private async guard(t: TournamentRow, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log.warn({ tournament: t.id, err: message }, 'lifecycle step will be retried');
      await updateTournament(this.db, t.id, { chainError: message.slice(0, 500) }).catch(
        () => undefined,
      );
    }
  }
}

function after(from: Date, hours: number): Date {
  return new Date(from.getTime() + hours * HOUR_MS);
}
