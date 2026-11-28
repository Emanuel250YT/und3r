import { and, asc, eq, inArray, isNotNull, ne, notExists, sql } from 'drizzle-orm';
import type { VoteRecord } from '@und3r/core';
import type { DbOrTx } from '@/db/client';
import { ballotCards, entries, users, type EntryRow, type UserRow } from '@/db/schema';

export interface CardRow {
  position: number;
  vote: 'yes' | 'no' | null;
  entry: EntryRow;
  author: UserRow;
}

export async function ballotCardsOf(
  db: DbOrTx,
  tournamentId: number,
  voterId: string,
): Promise<CardRow[]> {
  return db
    .select({
      position: ballotCards.position,
      vote: ballotCards.vote,
      entry: entries,
      author: users,
    })
    .from(ballotCards)
    .innerJoin(entries, eq(ballotCards.entryId, entries.id))
    .innerJoin(users, eq(entries.userId, users.id))
    .where(and(eq(ballotCards.tournamentId, tournamentId), eq(ballotCards.voterId, voterId)))
    .orderBy(asc(ballotCards.position));
}

export async function ballotCounts(
  db: DbOrTx,
  tournamentId: number,
  voterId: string,
): Promise<{ assigned: number; voted: number }> {
  const [row] = await db
    .select({
      assigned: sql<number>`count(*)::int`,
      voted: sql<number>`count(${ballotCards.vote})::int`,
    })
    .from(ballotCards)
    .where(and(eq(ballotCards.tournamentId, tournamentId), eq(ballotCards.voterId, voterId)));
  return { assigned: Number(row?.assigned ?? 0), voted: Number(row?.voted ?? 0) };
}

/** Entries the voter may still be dealt: submitted, not disqualified, not theirs, not on their ballot. */
function eligible(db: DbOrTx, tournamentId: number, voterId: string) {
  return and(
    eq(entries.tournamentId, tournamentId),
    isNotNull(entries.submittedAt),
    eq(entries.disqualified, false),
    ne(entries.userId, voterId),
    notExists(
      db
        .select({ one: sql`1` })
        .from(ballotCards)
        .where(and(eq(ballotCards.voterId, voterId), eq(ballotCards.entryId, entries.id))),
    ),
  );
}

export async function remainingForVoter(
  db: DbOrTx,
  tournamentId: number,
  voterId: string,
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(entries)
    .where(eligible(db, tournamentId, voterId));
  return Number(row?.n ?? 0);
}

/**
 * Deals up to `size` new cards to the voter: least-shown entries first, random
 * among equals. Run inside a transaction; serialised per voter and tournament.
 */
export async function dealCards(
  db: DbOrTx,
  tournamentId: number,
  voterId: string,
  size: number,
  at: Date,
): Promise<number> {
  await db.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`ballot:${tournamentId}:${voterId}`}))`,
  );
  const picked = await db
    .select({ id: entries.id })
    .from(entries)
    .where(eligible(db, tournamentId, voterId))
    .orderBy(asc(entries.impressions), sql`random()`)
    .limit(size);
  if (picked.length === 0) return 0;
  const { assigned } = await ballotCounts(db, tournamentId, voterId);
  await db
    .insert(ballotCards)
    .values(
      picked.map((p, i) => ({
        tournamentId,
        voterId,
        entryId: p.id,
        position: assigned + i,
        assignedAt: at,
      })),
    )
    .onConflictDoNothing();
  await db
    .update(entries)
    .set({ impressions: sql`${entries.impressions} + 1` })
    .where(
      inArray(
        entries.id,
        picked.map((p) => p.id),
      ),
    );
  return picked.length;
}

/** Sets the vote on a card of the voter's ballot; false when the card is not theirs. */
export async function setVote(
  db: DbOrTx,
  tournamentId: number,
  voterId: string,
  entryId: string,
  vote: 'yes' | 'no',
  at: Date,
): Promise<boolean> {
  const rows = await db
    .update(ballotCards)
    .set({ vote, votedAt: at })
    .where(
      and(
        eq(ballotCards.tournamentId, tournamentId),
        eq(ballotCards.voterId, voterId),
        eq(ballotCards.entryId, entryId),
      ),
    )
    .returning({ entryId: ballotCards.entryId });
  return rows.length > 0;
}

/** Every vote cast in the tournament, for `rankEntries`. */
export async function tournamentVotes(db: DbOrTx, tournamentId: number): Promise<VoteRecord[]> {
  const rows = await db
    .select({ voterId: ballotCards.voterId, entryId: ballotCards.entryId, vote: ballotCards.vote })
    .from(ballotCards)
    .where(and(eq(ballotCards.tournamentId, tournamentId), isNotNull(ballotCards.vote)));
  return rows.map((r) => ({ voterId: r.voterId, entryId: r.entryId, yes: r.vote === 'yes' }));
}
