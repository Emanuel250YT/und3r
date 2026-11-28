import { and, asc, desc, eq, inArray, isNotNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { MediaRef, TournamentSort, TournamentStatus } from '@und3r/core';
import type { DbOrTx } from '@/db/client';
import { categories, entries, tournaments, type TournamentRow } from '@/db/schema';
import { escapeLike, foldText, likeFolded } from '@/db/text-search';
import { findCategoriesByIds, openCountsByCategory } from '@/modules/categories/repository';
import { toMediaRef, type TournamentExtras } from '@/modules/dto';

/** The next tournament id (also the on-chain id). Gaps are fine. */
export async function nextTournamentId(db: DbOrTx): Promise<number> {
  const result = (await db.execute(sql`select nextval('tournament_id_seq') as id`)) as unknown as {
    rows: { id: string | number | bigint }[];
  };
  return Number(result.rows[0].id);
}

/** Moves the id sequence so the next id is `last` + 1. */
export async function setTournamentSequence(db: DbOrTx, last: number): Promise<void> {
  await db.execute(sql`select setval('tournament_id_seq', ${last})`);
}

export async function insertTournament(
  db: DbOrTx,
  values: typeof tournaments.$inferInsert,
): Promise<TournamentRow> {
  const [row] = await db.insert(tournaments).values(values).returning();
  return row;
}

export async function findTournament(db: DbOrTx, id: number): Promise<TournamentRow | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const [row] = await db.select().from(tournaments).where(eq(tournaments.id, id)).limit(1);
  return row ?? null;
}

/** Locks the tournament row for the rest of the transaction. */
export async function lockTournament(db: DbOrTx, id: number): Promise<TournamentRow | null> {
  const [row] = await db
    .select()
    .from(tournaments)
    .where(eq(tournaments.id, id))
    .for('update')
    .limit(1);
  return row ?? null;
}

/**
 * Updates the tournament only while it is in `from` (so concurrent
 * transitions cannot both win). Null when it was not.
 */
export async function transitionTournament(
  db: DbOrTx,
  id: number,
  from: TournamentStatus | readonly TournamentStatus[],
  patch: PgUpdateSetSource<typeof tournaments>,
): Promise<TournamentRow | null> {
  const statuses = typeof from === 'string' ? [from] : [...from];
  const [row] = await db
    .update(tournaments)
    .set(patch)
    .where(and(eq(tournaments.id, id), inArray(tournaments.status, statuses)))
    .returning();
  return row ?? null;
}

/** `entries_count` raised to at least `n` (an update value). */
export function entriesCountAtLeast(n: number): SQL {
  return sql`greatest(${tournaments.entriesCount}, ${n}::int)`;
}

export async function updateTournament(
  db: DbOrTx,
  id: number,
  patch: Partial<typeof tournaments.$inferInsert>,
): Promise<TournamentRow> {
  const [row] = await db.update(tournaments).set(patch).where(eq(tournaments.id, id)).returning();
  return row;
}

export async function tournamentsInStatus(
  db: DbOrTx,
  status: TournamentStatus,
): Promise<TournamentRow[]> {
  return db
    .select()
    .from(tournaments)
    .where(eq(tournaments.status, status))
    .orderBy(asc(tournaments.id));
}

export async function openTournamentOfTemplate(
  db: DbOrTx,
  templateId: string,
): Promise<TournamentRow | null> {
  const [row] = await db
    .select()
    .from(tournaments)
    .where(and(eq(tournaments.templateId, templateId), eq(tournaments.status, 'open')))
    .limit(1);
  return row ?? null;
}

export interface TournamentFilter {
  statuses?: TournamentStatus[];
  categoryId?: string;
  slots?: number;
  fee?: number;
  /** Only tournaments this user holds entries in. */
  entrantId?: string;
  /** Matches the title, the theme or the category's name (case and accent insensitive). */
  q?: string;
  sort: TournamentSort;
  limit: number;
}

const LIVE = sql`('submission', 'voting', 'finalizing')`;
const isOpen = sql`(${tournaments.status} = 'open')`;
/** An open tournament's fill ratio; 0 for the others. */
const fillRatio = sql`case when ${tournaments.status} = 'open' then ${tournaments.entriesCount}::float / ${tournaments.slots} else 0 end`;
/** The entries the prizes are computed on (`prizeField` in core) times the fee. */
const poolSize = sql`(case when ${tournaments.status} in ('open', 'cancelled') then ${tournaments.slots} else ${tournaments.entriesCount} end) * ${tournaments.entryFeeUsd}`;
/** When the current stage ends: live ones first, then open ones, then the rest. */
const endingGroup = sql`case when ${tournaments.status} in ${LIVE} then 0 when ${tournaments.status} = 'open' then 1 else 2 end`;
const stageEndsAt = sql`case ${tournaments.status} when 'submission' then ${tournaments.submissionEndsAt} when 'voting' then ${tournaments.votingEndsAt} when 'finalizing' then ${tournaments.votingEndsAt} when 'open' then ${tournaments.registrationDeadline} end`;
const newest = [desc(tournaments.createdAt), desc(tournaments.id)];

/** `ORDER BY` per list order (docs/API.md); every one ends with a stable tie-break by id. */
const SORTS: Record<TournamentSort, SQL[]> = {
  featured: [desc(isOpen), desc(fillRatio), ...newest],
  filling: [
    desc(isOpen),
    desc(fillRatio),
    sql`case when ${tournaments.status} = 'open' then ${tournaments.slots} - ${tournaments.entriesCount} end asc nulls last`,
    ...newest,
  ],
  ending: [asc(endingGroup), sql`${stageEndsAt} asc nulls last`, desc(fillRatio), ...newest],
  pool: [desc(poolSize), ...newest],
  fee_low: [asc(tournaments.entryFeeUsd), ...newest],
  fee_high: [desc(tournaments.entryFeeUsd), ...newest],
  new: newest,
};

export async function listTournaments(
  db: DbOrTx,
  filter: TournamentFilter,
): Promise<TournamentRow[]> {
  const where: SQL[] = [];
  if (filter.statuses) where.push(inArray(tournaments.status, filter.statuses));
  if (filter.categoryId) where.push(eq(tournaments.categoryId, filter.categoryId));
  if (filter.slots !== undefined) where.push(eq(tournaments.slots, filter.slots));
  if (filter.fee !== undefined) where.push(eq(tournaments.entryFeeUsd, filter.fee));
  if (filter.entrantId) {
    where.push(
      sql`exists (select 1 from ${entries} where ${entries.tournamentId} = ${tournaments.id} and ${entries.userId} = ${filter.entrantId})`,
    );
  }
  const q = filter.q ? foldText(filter.q.trim()) : '';
  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    where.push(
      or(
        likeFolded(tournaments.title, pattern),
        likeFolded(tournaments.theme, pattern),
        sql`exists (select 1 from ${categories} where ${categories.id} = ${tournaments.categoryId} and ${likeFolded(categories.name, pattern)})`,
      )!,
    );
  }
  return db
    .select()
    .from(tournaments)
    .where(and(...where))
    .orderBy(...SORTS[filter.sort])
    .limit(filter.limit);
}

const PREVIEW_STATUSES: readonly TournamentStatus[] = ['voting', 'finalizing', 'finished'];
const PREVIEWS = 4;

/** Categories, submission counts and card previews for a set of tournaments. */
export async function tournamentExtras(
  db: DbOrTx,
  rows: TournamentRow[],
): Promise<Map<number, TournamentExtras>> {
  const out = new Map<number, TournamentExtras>();
  if (rows.length === 0) return out;
  const ids = rows.map((t) => t.id);
  const categoryIds = rows.map((t) => t.categoryId);
  const cats = await findCategoriesByIds(db, categoryIds);
  const openCounts = await openCountsByCategory(db, categoryIds);
  const counts = await db
    .select({ tournamentId: entries.tournamentId, n: sql<number>`count(*)::int` })
    .from(entries)
    .where(and(inArray(entries.tournamentId, ids), isNotNull(entries.submittedAt)))
    .groupBy(entries.tournamentId);
  const countOf = new Map(counts.map((c) => [Number(c.tournamentId), Number(c.n)]));

  const previewIds = rows.filter((t) => PREVIEW_STATUSES.includes(t.status)).map((t) => t.id);
  const previews = new Map<number, MediaRef[]>();
  if (previewIds.length > 0) {
    const ranked = db
      .select({
        tournamentId: entries.tournamentId,
        mediaUrl: entries.mediaUrl,
        mediaType: entries.mediaType,
        posterUrl: entries.posterUrl,
        rn: sql<number>`row_number() over (partition by ${entries.tournamentId} order by ${entries.rank} asc nulls last, ${entries.submittedAt} asc, ${entries.id} asc)`.as(
          'rn',
        ),
      })
      .from(entries)
      .where(
        and(
          inArray(entries.tournamentId, previewIds),
          isNotNull(entries.submittedAt),
          eq(entries.disqualified, false),
        ),
      )
      .as('ranked');
    const picked = await db
      .select()
      .from(ranked)
      .where(lte(ranked.rn, PREVIEWS))
      .orderBy(asc(ranked.tournamentId), asc(ranked.rn));
    for (const p of picked) {
      const media = toMediaRef(p);
      if (!media) continue;
      const list = previews.get(Number(p.tournamentId)) ?? [];
      list.push(media);
      previews.set(Number(p.tournamentId), list);
    }
  }

  for (const t of rows) {
    out.set(t.id, {
      category: cats.get(t.categoryId)!,
      categoryOpenCount: openCounts.get(t.categoryId) ?? 0,
      submissionsCount: countOf.get(t.id) ?? 0,
      previews: previews.get(t.id) ?? [],
    });
  }
  return out;
}
