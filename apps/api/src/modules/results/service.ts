import type { ResultsPage } from '@und3r/core';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { entries, users } from '@/db/schema';
import { DomainError, notFound } from '@/lib/errors';
import { toMediaRef, toUserPublic } from '@/modules/dto';
import { findTournament } from '@/modules/tournaments/repository';

export class ResultsService {
  constructor(private readonly db: Db) {}

  /** The final standings, once the tournament is finished. */
  async page(tournamentId: number, offset: number, limit: number): Promise<ResultsPage> {
    const t = await findTournament(this.db, tournamentId);
    if (!t) throw notFound('tournament not found');
    if (t.status !== 'finished') {
      throw new DomainError(
        'phase_closed',
        'results are published once the tournament is finished',
        404,
      );
    }
    const ranked = and(eq(entries.tournamentId, t.id), isNotNull(entries.rank));
    const [{ total }] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(entries)
      .where(ranked);
    const rows = await this.db
      .select({ entry: entries, author: users })
      .from(entries)
      .innerJoin(users, eq(entries.userId, users.id))
      .where(ranked)
      .orderBy(asc(entries.rank))
      .offset(offset)
      .limit(limit);
    return {
      items: rows.flatMap(({ entry, author }) => {
        const media = toMediaRef(entry);
        if (!media || entry.rank === null) return [];
        return [
          {
            rank: entry.rank,
            entryId: entry.id,
            title: entry.title ?? '',
            media,
            author: toUserPublic(author),
            yes: entry.yes ?? 0,
            no: entry.no ?? 0,
            score: entry.score ?? 0,
            prize: (entry.prize ?? 0n).toString(),
          },
        ];
      }),
      total: Number(total),
      offset,
      limit,
    };
  }
}
