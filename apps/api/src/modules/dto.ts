import type { Category, Entry, MediaRef, Me, Template, Tournament, UserPublic } from '@und3r/core';
import { maxEntriesPerUser, minEntriesToStart, poolSplit, prizeField } from '@und3r/core';
import type { CategoryRow, EntryRow, TemplateRow, TournamentRow, UserRow } from '@/db/schema';

/** Row → wire shape mappers shared by the modules. */

export const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

export function toUserPublic(u: UserRow): UserPublic {
  return {
    id: u.id,
    address: u.address,
    handle: u.handle,
    displayName: u.displayName,
    avatarUrl: u.avatarUrl,
  };
}

export function toMe(u: UserRow): Me {
  return { ...toUserPublic(u), role: u.role, bio: u.bio, createdAt: u.createdAt.toISOString() };
}

/** `openCount`: the category's tournaments taking entries right now. */
export function toCategory(c: CategoryRow, openCount: number): Category {
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    mediaType: c.mediaType,
    accent: c.accent,
    openCount,
  };
}

/** The entry's work as a media reference, or null when nothing was uploaded. */
export function toMediaRef(
  e: Pick<EntryRow, 'mediaUrl' | 'mediaType' | 'posterUrl'>,
): MediaRef | null {
  if (!e.mediaUrl || !e.mediaType) return null;
  return { url: e.mediaUrl, type: e.mediaType, posterUrl: e.posterUrl };
}

export function toEntry(e: EntryRow): Entry {
  const media = toMediaRef(e);
  return {
    id: e.id,
    tournamentId: String(e.tournamentId),
    number: e.number,
    submission:
      media && e.submittedAt
        ? {
            title: e.title ?? '',
            tags: e.tags ?? [],
            media,
            submittedAt: e.submittedAt.toISOString(),
          }
        : null,
    disqualified: e.disqualified,
    disqualifiedReason: e.disqualifiedReason,
    rank: e.rank,
    prize: e.prize === null ? null : e.prize.toString(),
  };
}

export interface TournamentExtras {
  category: CategoryRow;
  /** The category's open tournaments. */
  categoryOpenCount: number;
  submissionsCount: number;
  previews: MediaRef[];
}

export function toTournament(t: TournamentRow, extras: TournamentExtras): Tournament {
  return {
    id: String(t.id),
    title: t.title,
    theme: t.theme,
    description: t.description,
    category: toCategory(extras.category, extras.categoryOpenCount),
    slots: t.slots,
    entryFeeUsd: t.entryFeeUsd,
    maxPerUser: maxEntriesPerUser(t.slots),
    minEntries: minEntriesToStart(t.slots),
    entriesCount: t.entriesCount,
    submissionsCount: extras.submissionsCount,
    status: t.status,
    origin: t.origin,
    coverUrl: t.coverUrl,
    createdAt: t.createdAt.toISOString(),
    registrationDeadline: iso(t.registrationDeadline),
    filledAt: iso(t.filledAt),
    submissionEndsAt: iso(t.submissionEndsAt),
    votingEndsAt: iso(t.votingEndsAt),
    finishedAt: iso(t.finishedAt),
    submissionHours: t.submissionHours,
    votingHours: t.votingHours,
    // The slots while it takes entries, the entries taken once registration closed.
    prizePool: poolSplit(prizeField(t), t.entryFeeUsd).prizePool.toString(),
    previews: extras.previews,
  };
}

export function toTemplate(
  t: TemplateRow,
  category: CategoryRow,
  categoryOpenCount: number,
  openTournamentId: number | null,
): Template {
  return {
    id: t.id,
    category: toCategory(category, categoryOpenCount),
    slots: t.slots,
    entryFeeUsd: t.entryFeeUsd,
    themes: t.themes,
    submissionHours: t.submissionHours,
    votingHours: t.votingHours,
    active: t.active,
    openTournamentId: openTournamentId === null ? null : String(openTournamentId),
    createdAt: t.createdAt.toISOString(),
  };
}
