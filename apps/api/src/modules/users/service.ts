import { randomBytes } from 'node:crypto';
import type { Achievement, AchievementId, Me, Profile, UpdateMe, UserPublic } from '@und3r/core';
import { StrKey } from '@stellar/stellar-sdk';
import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { Db } from '@/db/client';
import { ballotCards, entries, tournaments, type UserRow } from '@/db/schema';
import { conflict, invalid, notFound } from '@/lib/errors';
import { AVATAR_MAX_BYTES, encodeAvatar, sniffImage } from '@/media/formats';
import type { MediaStorage } from '@/media/storage';
import { readMultipart } from '@/media/upload';
import { toMe, toMediaRef, toUserPublic } from '@/modules/dto';
import {
  findUserByAddress,
  findUserByHandle,
  searchUsers,
  updateUser,
} from '@/modules/users/repository';

const VOTER_THRESHOLD = 100;
const SEARCH_LIMIT = 8;
const BIG_STAGE_SLOTS = 1000;
const GALLERY_LIMIT = 60;

export class UsersService {
  constructor(
    private readonly db: Db,
    private readonly storage: MediaStorage,
  ) {}

  me(user: UserRow): Me {
    return toMe(user);
  }

  async update(user: UserRow, patch: UpdateMe): Promise<Me> {
    if (patch.handle && patch.handle !== user.handle) {
      const taken = await findUserByHandle(this.db, patch.handle);
      if (taken && taken.id !== user.id) throw conflict('this handle is taken');
    }
    try {
      return toMe(await updateUser(this.db, user.id, patch));
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('this handle is taken');
      throw err;
    }
  }

  async setAvatar(user: UserRow, request: FastifyRequest): Promise<Me> {
    const upload = await readMultipart(request, this.storage, AVATAR_MAX_BYTES);
    try {
      const file = upload.file;
      if (!file || file.size === 0) throw invalid('file: missing');
      if (!sniffImage(file.head)) throw invalid('file: expected an image (jpeg, png, webp or gif)');
      const webp = await encodeAvatar(file.path).catch(() => {
        throw invalid('file: the image could not be read');
      });
      const key = `avatars/${user.id}-${randomBytes(4).toString('hex')}.webp`;
      const url = await this.storage.put(key, webp);
      const updated = await updateUser(this.db, user.id, { avatarUrl: url, avatarKey: key });
      if (user.avatarKey) await this.storage.delete(user.avatarKey).catch(() => undefined);
      return toMe(updated);
    } finally {
      await upload.file?.discard();
    }
  }

  /** People search: users with a handle matching `q` by @handle or display name. */
  async search(q: string): Promise<UserPublic[]> {
    const text = q.trim().replace(/^@+/, '');
    if (!text) return [];
    return (await searchUsers(this.db, text, SEARCH_LIMIT)).map(toUserPublic);
  }

  /** A public profile, by handle or by Stellar address. */
  async profile(ref: string): Promise<Profile> {
    const user = StrKey.isValidEd25519PublicKey(ref)
      ? await findUserByAddress(this.db, ref)
      : await findUserByHandle(this.db, ref.trim().toLowerCase());
    if (!user) throw notFound('user not found');

    const rows = await this.db
      .select({ entry: entries, tournament: tournaments })
      .from(entries)
      .innerJoin(tournaments, eq(entries.tournamentId, tournaments.id))
      .where(eq(entries.userId, user.id))
      .orderBy(asc(entries.createdAt));
    const votes = await this.db
      .select({ votedAt: ballotCards.votedAt })
      .from(ballotCards)
      .where(and(eq(ballotCards.voterId, user.id), isNotNull(ballotCards.vote)))
      .orderBy(asc(ballotCards.votedAt));

    const finished = rows.filter((r) => r.tournament.status === 'finished');
    const ranked = (max: number) =>
      finished.filter((r) => r.entry.rank !== null && r.entry.rank <= max);
    const earliest = (dates: (Date | null | undefined)[]) =>
      dates
        .filter((d): d is Date => d instanceof Date)
        .sort((a, b) => a.getTime() - b.getTime())[0];

    const unlocked: [AchievementId, Date | undefined][] = [
      ['first_entry', earliest(rows.map((r) => r.entry.createdAt))],
      ['first_submission', earliest(rows.map((r) => r.entry.submittedAt))],
      [
        'voter',
        votes.length >= VOTER_THRESHOLD
          ? (votes[VOTER_THRESHOLD - 1].votedAt ?? undefined)
          : undefined,
      ],
      [
        'top_half',
        earliest(
          finished.filter((r) => (r.entry.prize ?? 0n) > 0n).map((r) => r.tournament.finishedAt),
        ),
      ],
      ['top_ten', earliest(ranked(10).map((r) => r.tournament.finishedAt))],
      ['podium', earliest(ranked(3).map((r) => r.tournament.finishedAt))],
      ['champion', earliest(ranked(1).map((r) => r.tournament.finishedAt))],
      [
        'big_stage',
        earliest(
          rows.filter((r) => r.tournament.slots >= BIG_STAGE_SLOTS).map((r) => r.entry.createdAt),
        ),
      ],
    ];
    const achievements: Achievement[] = unlocked
      .filter((a): a is [AchievementId, Date] => a[1] !== undefined)
      .map(([id, at]) => ({ id, unlockedAt: at.toISOString() }));

    const gallery = await this.db
      .select({ entry: entries, tournament: tournaments })
      .from(entries)
      .innerJoin(tournaments, eq(entries.tournamentId, tournaments.id))
      .where(
        and(
          eq(entries.userId, user.id),
          isNotNull(entries.submittedAt),
          eq(entries.disqualified, false),
          inArray(tournaments.status, ['voting', 'finalizing', 'finished']),
        ),
      )
      .orderBy(desc(entries.submittedAt))
      .limit(GALLERY_LIMIT);

    return {
      user: toUserPublic(user),
      bio: user.bio,
      joinedAt: user.createdAt.toISOString(),
      stats: {
        tournaments: new Set(rows.map((r) => r.tournament.id)).size,
        entries: rows.length,
        wins: ranked(1).length,
        podiums: ranked(3).length,
        earnings: finished.reduce((sum, r) => sum + (r.entry.prize ?? 0n), 0n).toString(),
        votes: votes.length,
      },
      achievements,
      gallery: gallery.flatMap(({ entry, tournament }) => {
        const media = toMediaRef(entry);
        if (!media) return [];
        return [
          {
            entryId: entry.id,
            tournamentId: String(tournament.id),
            tournamentTitle: tournament.title,
            title: entry.title ?? '',
            media,
            rank: tournament.status === 'finished' ? entry.rank : null,
          },
        ];
      }),
    };
  }
}

function isUniqueViolation(err: unknown): boolean {
  const code =
    (err as { code?: string; cause?: { code?: string } }).code ??
    (err as { cause?: { code?: string } }).cause?.code;
  return code === '23505';
}
