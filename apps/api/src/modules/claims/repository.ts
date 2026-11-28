import { and, desc, eq, inArray } from 'drizzle-orm';
import type { DbOrTx } from '@/db/client';
import { claims, tournaments, type ClaimRow, type TournamentRow } from '@/db/schema';

export type ClaimKind = ClaimRow['kind'];

export async function insertClaims(
  db: DbOrTx,
  values: (typeof claims.$inferInsert)[],
): Promise<void> {
  if (values.length === 0) return;
  await db.insert(claims).values(values).onConflictDoNothing();
}

/** Creates or updates a refund claim (its amount follows the synced entries). */
export async function upsertRefundClaim(
  db: DbOrTx,
  tournamentId: number,
  userId: string,
  amount: bigint,
  at: Date,
): Promise<void> {
  await db
    .insert(claims)
    .values({ tournamentId, userId, kind: 'refund', amount, createdAt: at })
    .onConflictDoUpdate({
      target: [claims.tournamentId, claims.userId, claims.kind],
      set: { amount },
    });
}

export async function findClaim(
  db: DbOrTx,
  tournamentId: number,
  userId: string,
  kind: ClaimKind,
): Promise<ClaimRow | null> {
  const [row] = await db
    .select()
    .from(claims)
    .where(
      and(eq(claims.tournamentId, tournamentId), eq(claims.userId, userId), eq(claims.kind, kind)),
    )
    .limit(1);
  return row ?? null;
}

/** The user's claims of tournaments that can pay out (finished or cancelled), newest first. */
export async function userClaims(
  db: DbOrTx,
  userId: string,
): Promise<{ claim: ClaimRow; tournament: TournamentRow }[]> {
  const rows = await db
    .select({ claim: claims, tournament: tournaments })
    .from(claims)
    .innerJoin(tournaments, eq(claims.tournamentId, tournaments.id))
    .where(and(eq(claims.userId, userId), inArray(tournaments.status, ['finished', 'cancelled'])))
    .orderBy(desc(tournaments.id));
  return rows.filter(
    (r) =>
      (r.claim.kind === 'prize' && r.tournament.status === 'finished') ||
      (r.claim.kind === 'refund' && r.tournament.status === 'cancelled'),
  );
}

export async function markClaimed(
  db: DbOrTx,
  tournamentId: number,
  userId: string,
  kind: ClaimKind,
  txHash: string | null,
  at: Date,
): Promise<void> {
  await db
    .update(claims)
    .set({ txHash, claimedAt: at })
    .where(
      and(eq(claims.tournamentId, tournamentId), eq(claims.userId, userId), eq(claims.kind, kind)),
    );
}
