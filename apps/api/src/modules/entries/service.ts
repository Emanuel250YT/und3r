import { randomBytes } from 'node:crypto';
import type { Entry, PreparedTx } from '@und3r/core';
import { feeStroops, maxEntriesPerUser, submissionFieldsSchema } from '@und3r/core';
import type { FastifyRequest } from 'fastify';
import type { ChainGateway } from '@/chain/gateway';
import type { Db } from '@/db/client';
import type { TournamentRow, UserRow } from '@/db/schema';
import type { Clock } from '@/lib/clock';
import { conflict, entryLimit, forbidden, invalid, notFound, phaseClosed } from '@/lib/errors';
import { newId } from '@/lib/ids';
import {
  encodeImage,
  IMAGE_MAX_BYTES,
  sniffImage,
  sniffVideo,
  VIDEO_EXTENSIONS,
  VIDEO_MAX_BYTES,
} from '@/media/formats';
import type { MediaStorage } from '@/media/storage';
import { readMultipart } from '@/media/upload';
import { findCategory } from '@/modules/categories/repository';
import { upsertRefundClaim } from '@/modules/claims/repository';
import { toEntry } from '@/modules/dto';
import {
  findEntry,
  insertEntries,
  refreshEntriesCount,
  updateEntry,
  userEntries,
} from '@/modules/entries/repository';
import { findTournament, lockTournament } from '@/modules/tournaments/repository';
import { findUserByAddress } from '@/modules/users/repository';

/** What the entries service needs from the lifecycle when a tournament fills. */
export interface FillListener {
  /** Moves an open tournament whose slots are all taken to `submission`. */
  checkFilled(tournamentId: number): Promise<void>;
}

export class EntriesService {
  private fillListener: FillListener | null = null;

  constructor(
    private readonly db: Db,
    private readonly chain: ChainGateway,
    private readonly storage: MediaStorage,
    private readonly clock: Clock,
  ) {}

  onFill(listener: FillListener): void {
    this.fillListener = listener;
  }

  async mine(user: UserRow, tournamentId: number): Promise<Entry[]> {
    await this.tournament(tournamentId);
    return (await userEntries(this.db, tournamentId, user.id)).map(toEntry);
  }

  /** The `enter` transaction for the user's wallet, after the API's own checks. */
  async prepareEnter(user: UserRow, tournamentId: number, count: number): Promise<PreparedTx> {
    const t = await this.tournament(tournamentId);
    if (t.status !== 'open') throw phaseClosed('this tournament takes no more entries');
    if (t.registrationDeadline && t.registrationDeadline <= this.clock.now()) {
      throw phaseClosed('registration is closed');
    }
    const id = BigInt(t.id);
    const onChain = await this.chain.getTournament(id);
    if (!onChain) throw conflict('this tournament is not on-chain');
    if (onChain.status !== 'open') throw phaseClosed('this tournament takes no more entries');
    const left = onChain.slots - onChain.entries;
    if (count > left) throw entryLimit(`only ${left} slot${left === 1 ? '' : 's'} left`);
    const held = await this.chain.entriesOf(id, user.address);
    const max = maxEntriesPerUser(t.slots);
    if (held + count > max) {
      throw entryLimit(`one account holds at most ${max} entries here (you hold ${held})`);
    }
    return this.chain.prepareEnter({ user: user.address, id, count });
  }

  /** Reads the user's on-chain entry count and creates the missing entry rows. */
  async sync(user: UserRow, tournamentId: number): Promise<Entry[]> {
    const t = await this.tournament(tournamentId);
    const count = await this.chain.entriesOf(BigInt(t.id), user.address);
    const now = this.clock.now();
    await this.db.transaction(async (tx) => {
      const locked = (await lockTournament(tx, t.id))!;
      const existing = await userEntries(tx, t.id, user.id);
      const missing = Array.from({ length: Math.max(0, count - existing.length) }, (_, i) => ({
        id: newId(),
        tournamentId: t.id,
        userId: user.id,
        number: existing.length + i + 1,
        createdAt: now,
      }));
      await insertEntries(tx, missing);
      await refreshEntriesCount(tx, t.id);
      if (locked.status === 'cancelled' && count > 0) {
        await upsertRefundClaim(tx, t.id, user.id, feeStroops(t.entryFeeUsd) * BigInt(count), now);
      }
    });
    if (t.status === 'open') await this.fillListener?.checkFilled(t.id);
    return (await userEntries(this.db, t.id, user.id)).map(toEntry);
  }

  /** `sync` for the account behind a submitted `enter` (best effort). */
  async syncAddress(address: string, tournamentId: number): Promise<void> {
    const user = await findUserByAddress(this.db, address);
    if (user) await this.sync(user, tournamentId);
  }

  /** Stores (or replaces) the work of one of the user's entries. */
  async submit(user: UserRow, entryId: string, request: FastifyRequest): Promise<Entry> {
    const entry = await findEntry(this.db, entryId);
    if (!entry) throw notFound('entry not found');
    if (entry.userId !== user.id) throw forbidden('this entry is not yours');
    const t = await this.tournament(entry.tournamentId);
    this.assertSubmissionOpen(t);
    const category = await findCategory(this.db, t.categoryId);
    if (!category) throw notFound('category not found');
    const isImage = category.mediaType === 'image';

    const upload = await readMultipart(
      request,
      this.storage,
      isImage ? IMAGE_MAX_BYTES : VIDEO_MAX_BYTES,
    );
    let storedKey: string | null = null;
    try {
      const file = upload.file;
      if (!file || file.size === 0) throw invalid('file: missing');
      const fields = submissionFieldsSchema.parse({
        title: upload.fields.title,
        tags: parseTags(upload.fields.tags),
      });
      const stem = `entries/${t.id}/${entry.id}-${randomBytes(4).toString('hex')}`;
      let url: string;
      if (isImage) {
        const format = sniffImage(file.head);
        if (!format) throw invalid('file: expected an image (jpeg, png, webp or gif)');
        const webp = await encodeImage(file.path, format).catch(() => {
          throw invalid('file: the image could not be read');
        });
        storedKey = `${stem}.webp`;
        url = await this.storage.put(storedKey, webp);
      } else {
        const format = sniffVideo(file.head);
        if (!format) throw invalid('file: expected a video (mp4, webm or quicktime)');
        storedKey = `${stem}.${VIDEO_EXTENSIONS[format]}`;
        url = await this.storage.putFile(storedKey, file.path);
      }
      // The phase may have ended while the file was uploading.
      this.assertSubmissionOpen(await this.tournament(t.id));
      const updated = await updateEntry(this.db, entry.id, {
        title: fields.title,
        tags: fields.tags,
        mediaType: category.mediaType,
        mediaUrl: url,
        mediaKey: storedKey,
        posterUrl: null,
        submittedAt: this.clock.now(),
      });
      if (entry.mediaKey) await this.storage.delete(entry.mediaKey).catch(() => undefined);
      storedKey = null;
      return toEntry(updated);
    } finally {
      await upload.file?.discard();
      if (storedKey) await this.storage.delete(storedKey).catch(() => undefined);
    }
  }

  private assertSubmissionOpen(t: TournamentRow): void {
    const open =
      t.status === 'open' ||
      (t.status === 'submission' && (!t.submissionEndsAt || this.clock.now() < t.submissionEndsAt));
    if (!open) throw phaseClosed('submissions are closed');
  }

  private async tournament(id: number): Promise<TournamentRow> {
    const t = await findTournament(this.db, id);
    if (!t) throw notFound('tournament not found');
    return t;
  }
}

/** Tags as a JSON array or a comma (or space) separated list; leading '#' dropped. */
export function parseTags(raw: string | undefined): string[] {
  if (!raw || raw.trim() === '') return [];
  let list: unknown;
  if (raw.trim().startsWith('[')) {
    try {
      list = JSON.parse(raw);
    } catch {
      throw invalid('tags: not a JSON array');
    }
    if (!Array.isArray(list)) throw invalid('tags: not a JSON array');
  } else {
    list = raw.split(/[,\s]+/);
  }
  return (list as unknown[])
    .map((t) => String(t).trim().replace(/^#+/, ''))
    .filter((t) => t.length > 0);
}
