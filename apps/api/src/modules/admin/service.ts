import type { AdminEntry } from '@und3r/core';
import { asc, eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { entries, users, type EntryRow } from '@/db/schema';
import { notFound, phaseClosed } from '@/lib/errors';
import { toEntry, toUserPublic } from '@/modules/dto';
import { findEntry, updateEntry } from '@/modules/entries/repository';
import { findTournament } from '@/modules/tournaments/repository';
import { findUserById } from '@/modules/users/repository';

/** Moderation: entry lists, disqualification and reinstatement. */
export class AdminService {
  constructor(private readonly db: Db) {}

  async entries(tournamentId: number, offset: number, limit: number): Promise<AdminEntry[]> {
    if (!(await findTournament(this.db, tournamentId))) throw notFound('tournament not found');
    const rows = await this.db
      .select({ entry: entries, author: users })
      .from(entries)
      .innerJoin(users, eq(entries.userId, users.id))
      .where(eq(entries.tournamentId, tournamentId))
      .orderBy(asc(entries.createdAt), asc(entries.userId), asc(entries.number))
      .offset(offset)
      .limit(limit);
    return rows.map(({ entry, author }) => ({ ...toEntry(entry), author: toUserPublic(author) }));
  }

  async disqualify(entryId: string, reason: string): Promise<AdminEntry> {
    const entry = await this.moderatable(entryId);
    return this.view(
      await updateEntry(this.db, entry.id, { disqualified: true, disqualifiedReason: reason }),
    );
  }

  async reinstate(entryId: string): Promise<AdminEntry> {
    const entry = await this.moderatable(entryId);
    return this.view(
      await updateEntry(this.db, entry.id, { disqualified: false, disqualifiedReason: null }),
    );
  }

  /** Entries can be moderated until the ranking is computed. */
  private async moderatable(entryId: string): Promise<EntryRow> {
    const entry = await findEntry(this.db, entryId);
    if (!entry) throw notFound('entry not found');
    const t = await findTournament(this.db, entry.tournamentId);
    if (!t || !['open', 'submission', 'voting'].includes(t.status)) {
      throw phaseClosed('the results of this tournament are already computed');
    }
    return entry;
  }

  private async view(entry: EntryRow): Promise<AdminEntry> {
    const author = (await findUserById(this.db, entry.userId))!;
    return { ...toEntry(entry), author: toUserPublic(author) };
  }
}
