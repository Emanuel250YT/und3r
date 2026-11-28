import { buildPayoutTree } from '@und3r/contracts';
import { payouts, poolSplit, prizeField, rankEntries } from '@und3r/core';
import { eq, sql } from 'drizzle-orm';
import type { Db, DbOrTx } from '@/db/client';
import { entries, type EntryRow } from '@/db/schema';
import type { Clock } from '@/lib/clock';
import { tournamentVotes } from '@/modules/ballots/repository';
import { insertClaims } from '@/modules/claims/repository';
import { contenders } from '@/modules/entries/repository';
import { lockTournament, updateTournament } from '@/modules/tournaments/repository';
import { findUsersByIds } from '@/modules/users/repository';

export type FinalizeOutcome = 'finalizing' | 'empty' | 'skipped';

interface EntryResult {
  id: string;
  rank: number;
  yes: number;
  no: number;
  score: number;
  prize: bigint;
}

/**
 * Closes the voting of a tournament: ranks the submitted, non-disqualified
 * entries with `rankEntries`, prizes them with `payouts` over the prize pool
 * of the entries taken (`prizeField`: every slot, or fewer when registration
 * closed early; the contract settles on the same count), sums the prizes per account and builds the payout
 * Merkle tree. Ranks, prizes and every account's claim (amount + proof) are
 * stored with the root, and the tournament moves to `finalizing`.
 */
export class Finalizer {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  async finalize(tournamentId: number): Promise<FinalizeOutcome> {
    return this.db.transaction(async (tx) => {
      const t = await lockTournament(tx, tournamentId);
      if (!t || t.status !== 'voting') return 'skipped';
      const field = await contenders(tx, t.id);
      if (field.length === 0) return 'empty';

      const votes = await tournamentVotes(tx, t.id);
      const standings = rankEntries(
        field.map((e) => ({ id: e.id, submittedAt: e.submittedAt!.getTime() })),
        votes,
      );
      // The pool of the entries taken (all the slots, or fewer when registration closed early).
      const prizePool = poolSplit(prizeField(t), t.entryFeeUsd).prizePool;
      const amounts = payouts(standings.length, prizePool);
      const results: EntryResult[] = standings.map((s) => ({
        id: s.id,
        rank: s.rank,
        yes: s.yes,
        no: s.no,
        score: s.score,
        prize: amounts[s.rank - 1] ?? 0n,
      }));

      const owner = new Map<string, EntryRow>(field.map((e) => [e.id, e]));
      const perUser = new Map<string, bigint>();
      for (const r of results) {
        if (r.prize <= 0n) continue;
        const userId = owner.get(r.id)!.userId;
        perUser.set(userId, (perUser.get(userId) ?? 0n) + r.prize);
      }
      const accounts = await findUsersByIds(tx, [...perUser.keys()]);
      const tree = buildPayoutTree(
        BigInt(t.id),
        [...perUser].map(([userId, amount]) => ({ user: accounts.get(userId)!.address, amount })),
      );

      await clearResults(tx, t.id);
      await writeResults(tx, results);
      const now = this.clock.now();
      await insertClaims(
        tx,
        [...perUser].map(([userId, amount]) => ({
          tournamentId: t.id,
          userId,
          kind: 'prize' as const,
          amount,
          proof: tree.proofs.get(accounts.get(userId)!.address)!.map((p) => p.toString('hex')),
          createdAt: now,
        })),
      );
      await updateTournament(tx, t.id, {
        status: 'finalizing',
        payoutRoot: tree.root.toString('hex'),
        chainError: null,
      });
      return 'finalizing';
    });
  }
}

async function clearResults(db: DbOrTx, tournamentId: number): Promise<void> {
  await db
    .update(entries)
    .set({ rank: null, yes: null, no: null, score: null, prize: null })
    .where(eq(entries.tournamentId, tournamentId));
}

/** One UPDATE ... FROM (VALUES ...) per chunk instead of one statement per entry. */
async function writeResults(db: DbOrTx, results: EntryResult[]): Promise<void> {
  const CHUNK = 500;
  for (let i = 0; i < results.length; i += CHUNK) {
    const rows = results
      .slice(i, i + CHUNK)
      .map(
        (r) =>
          sql`(${r.id}, ${r.rank}::int, ${r.yes}::int, ${r.no}::int, ${r.score}::float8, ${r.prize.toString()}::bigint)`,
      );
    await db.execute(sql`
      update ${entries} set
        rank = v.rank, yes = v.yes, no = v.no, score = v.score, prize = v.prize
      from (values ${sql.join(rows, sql`, `)}) as v(id, rank, yes, no, score, prize)
      where ${entries.id} = v.id
    `);
  }
}
