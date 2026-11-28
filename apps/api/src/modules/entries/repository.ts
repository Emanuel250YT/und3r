import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import type { DbOrTx } from '@/db/client';
import { entries, tournaments, type EntryRow } from '@/db/schema';

export async function findEntry(db: DbOrTx, id: string): Promise<EntryRow | null> {
  const [row] = await db.select().from(entries).where(eq(entries.id, id)).limit(1);
  return row ?? null;
}

export async function userEntries(
  db: DbOrTx,
  tournamentId: number,
  userId: string,
): Promise<EntryRow[]> {
  return db
    .select()
    .from(entries)
    .where(and(eq(entries.tournamentId, tournamentId), eq(entries.userId, userId)))
    .orderBy(asc(entries.number));
}

/** Entries with a submission that are not disqualified: the ones that get ranked. */
export async function contenders(db: DbOrTx, tournamentId: number): Promise<EntryRow[]> {
  return db
    .select()
    .from(entries)
    .where(
      and(
        eq(entries.tournamentId, tournamentId),
        isNotNull(entries.submittedAt),
        eq(entries.disqualified, false),
      ),
    )
    .orderBy(asc(entries.id));
}

export async function tournamentEntries(db: DbOrTx, tournamentId: number): Promise<EntryRow[]> {
  return db
    .select()
    .from(entries)
    .where(eq(entries.tournamentId, tournamentId))
    .orderBy(asc(entries.createdAt), asc(entries.userId), asc(entries.number));
}

/** Entry counts per user in a tournament. */
export async function entryCountsByUser(
  db: DbOrTx,
  tournamentId: number,
): Promise<Map<string, number>> {
  const rows = await db
    .select({ userId: entries.userId, n: sql<number>`count(*)::int` })
    .from(entries)
    .where(eq(entries.tournamentId, tournamentId))
    .groupBy(entries.userId);
  return new Map(rows.map((r) => [r.userId, Number(r.n)]));
}

export async function insertEntries(
  db: DbOrTx,
  values: (typeof entries.$inferInsert)[],
): Promise<void> {
  if (values.length === 0) return;
  await db.insert(entries).values(values).onConflictDoNothing();
}

/**
 * Recounts the tournament's cached `entries_count`. It never goes down: entry
 * rows are never deleted, and when registration closes it is raised to the
 * on-chain count (entrants that paid but have not synced yet still count for
 * the prize pool).
 */
export async function refreshEntriesCount(db: DbOrTx, tournamentId: number): Promise<number> {
  const [row] = await db
    .update(tournaments)
    .set({
      entriesCount: sql`greatest(${tournaments.entriesCount}, (select count(*)::int from ${entries} where ${entries.tournamentId} = ${tournamentId}))`,
    })
    .where(eq(tournaments.id, tournamentId))
    .returning({ entriesCount: tournaments.entriesCount });
  return row?.entriesCount ?? 0;
}

export async function updateEntry(
  db: DbOrTx,
  id: string,
  patch: Partial<typeof entries.$inferInsert>,
): Promise<EntryRow> {
  const [row] = await db.update(entries).set(patch).where(eq(entries.id, id)).returning();
  return row;
}
