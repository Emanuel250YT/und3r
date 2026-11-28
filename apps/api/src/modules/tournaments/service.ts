import type {
  CreateTournament,
  MyTournamentState,
  PodiumItem,
  Tournament,
  TournamentDetail,
  TournamentQuery,
  TournamentStatus,
} from '@und3r/core';
import { feeStroops } from '@und3r/core';
import { and, asc, eq, isNotNull, lte } from 'drizzle-orm';
import { PoolCallError, type ChainGateway } from '@/chain/gateway';
import type { Db } from '@/db/client';
import { entries, users, type TournamentRow, type UserRow } from '@/db/schema';
import type { Clock } from '@/lib/clock';
import { invalid, notFound, unauthorized } from '@/lib/errors';
import { ballotCounts } from '@/modules/ballots/repository';
import { findCategory, findCategoryByRef } from '@/modules/categories/repository';
import { claimDto } from '@/modules/claims/service';
import { findClaim } from '@/modules/claims/repository';
import { toMediaRef, toTournament, toUserPublic } from '@/modules/dto';
import { userEntries } from '@/modules/entries/repository';
import {
  findTournament,
  insertTournament,
  listTournaments,
  nextTournamentId,
  setTournamentSequence,
  tournamentExtras,
} from '@/modules/tournaments/repository';

const STATUS_GROUPS: Record<TournamentQuery['status'], TournamentStatus[] | undefined> = {
  open: ['open'],
  live: ['submission', 'voting', 'finalizing'],
  finished: ['finished'],
  cancelled: ['cancelled'],
  all: undefined,
};

const LIST_LIMIT = 100;

export interface OpenTournamentSpec {
  categoryId: string;
  /** The title, or a function of the new tournament's id. */
  title: string | ((id: number) => string);
  theme: string;
  description?: string | null;
  slots: number;
  entryFeeUsd: number;
  registrationDeadline?: Date | null;
  submissionHours: number;
  votingHours: number;
  origin: 'auto' | 'admin';
  templateId?: string | null;
}

export class TournamentsService {
  constructor(
    private readonly db: Db,
    private readonly chain: ChainGateway,
    private readonly clock: Clock,
  ) {}

  async list(query: TournamentQuery, viewer: UserRow | null): Promise<Tournament[]> {
    if (query.mine === 1 && !viewer) throw unauthorized('sign in to list your tournaments');
    let categoryId: string | undefined;
    if (query.category) {
      const category = await findCategoryByRef(this.db, query.category);
      if (!category) return [];
      categoryId = category.id;
    }
    const rows = await listTournaments(this.db, {
      statuses: STATUS_GROUPS[query.status],
      categoryId,
      slots: query.slots,
      fee: query.fee,
      entrantId: query.mine === 1 ? viewer!.id : undefined,
      q: query.q,
      sort: query.sort,
      limit: LIST_LIMIT,
    });
    return this.views(rows);
  }

  async get(id: number): Promise<TournamentRow> {
    const row = await findTournament(this.db, id);
    if (!row) throw notFound('tournament not found');
    return row;
  }

  async view(row: TournamentRow): Promise<Tournament> {
    const [view] = await this.views([row]);
    return view;
  }

  async views(rows: TournamentRow[]): Promise<Tournament[]> {
    const extras = await tournamentExtras(this.db, rows);
    return rows.map((t) => toTournament(t, extras.get(t.id)!));
  }

  async detail(id: number, viewer: UserRow | null): Promise<TournamentDetail> {
    const row = await this.get(id);
    return {
      tournament: await this.view(row),
      me: viewer ? await this.myState(row, viewer) : null,
      podium: row.status === 'finished' ? await this.podium(row) : [],
    };
  }

  /** Admin: a tournament with its own title, theme and optional registration deadline. */
  async createByAdmin(input: CreateTournament): Promise<Tournament> {
    const category = await findCategory(this.db, input.categoryId);
    if (!category) throw invalid('categoryId: no such category');
    let deadline: Date | null = null;
    if (input.registrationDeadline) {
      deadline = new Date(input.registrationDeadline);
      if (Number.isNaN(deadline.getTime())) throw invalid('registrationDeadline: not a date');
      if (deadline.getTime() <= this.clock.now().getTime() + 60_000) {
        throw invalid('registrationDeadline: must be in the future');
      }
    }
    const row = await this.open({
      categoryId: category.id,
      title: input.title,
      theme: input.theme,
      description: input.description ?? null,
      slots: input.slots,
      entryFeeUsd: input.entryFeeUsd,
      registrationDeadline: deadline,
      submissionHours: input.submissionHours,
      votingHours: input.votingHours,
      origin: 'admin',
    });
    return this.view(row);
  }

  /**
   * Opens a tournament: created on-chain first (admin transaction), then
   * stored as `open`. When the chain refuses, nothing is stored.
   */
  async open(spec: OpenTournamentSpec): Promise<TournamentRow> {
    const id = await this.createOnChain(spec);
    try {
      return await insertTournament(this.db, {
        id,
        title: typeof spec.title === 'function' ? spec.title(id) : spec.title,
        theme: spec.theme,
        description: spec.description ?? null,
        categoryId: spec.categoryId,
        templateId: spec.templateId ?? null,
        origin: spec.origin,
        slots: spec.slots,
        entryFeeUsd: spec.entryFeeUsd,
        status: 'open',
        registrationDeadline: spec.registrationDeadline ?? null,
        submissionHours: spec.submissionHours,
        votingHours: spec.votingHours,
        createdAt: this.clock.now(),
      });
    } catch (err) {
      // The id is burnt; close it on-chain so nobody can pay into it.
      await this.chain.cancelTournament({ id: BigInt(id) }).catch(() => undefined);
      throw err;
    }
  }

  /** Creates the tournament on-chain under a free id and returns that id. */
  private async createOnChain(spec: OpenTournamentSpec): Promise<number> {
    const deadline = spec.registrationDeadline
      ? BigInt(Math.floor(spec.registrationDeadline.getTime() / 1000))
      : 0n;
    for (let attempt = 1; ; attempt++) {
      const id = await this.freeTournamentId();
      try {
        await this.chain.createTournament({
          id: BigInt(id),
          slots: spec.slots,
          entryFee: feeStroops(spec.entryFeeUsd),
          deadline,
        });
        return id;
      } catch (err) {
        // Another process took the id in between: try the next free one.
        const taken = err instanceof PoolCallError && err.contractError === 'AlreadyExists';
        if (!taken || attempt >= 3) throw err;
      }
    }
  }

  /**
   * The next id of the sequence, unless the contract already knows it (a
   * contract that outlived its database, as after a development reset): then
   * the first free id past the known ones (galloping, then a binary search),
   * and the sequence moves there.
   */
  private async freeTournamentId(): Promise<number> {
    const id = await nextTournamentId(this.db);
    const known = async (n: number) => (await this.chain.getTournament(BigInt(n))) !== null;
    if (!(await known(id))) return id;
    let lo = id;
    let step = 1;
    while (await known(id + step)) {
      lo = id + step;
      step *= 2;
    }
    let hi = id + step;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (await known(mid)) lo = mid;
      else hi = mid;
    }
    await setTournamentSequence(this.db, hi);
    return hi;
  }

  private async myState(row: TournamentRow, viewer: UserRow): Promise<MyTournamentState | null> {
    const mine = await userEntries(this.db, row.id, viewer.id);
    if (mine.length === 0) return null;
    const kind = row.status === 'cancelled' ? 'refund' : 'prize';
    const claim =
      row.status === 'finished' || row.status === 'cancelled'
        ? await findClaim(this.db, row.id, viewer.id, kind)
        : null;
    return {
      entries: mine.length,
      submitted: mine.filter((e) => e.submittedAt).length,
      ballot: await ballotCounts(this.db, row.id, viewer.id),
      claim: claim ? claimDto(claim, row) : null,
    };
  }

  private async podium(row: TournamentRow): Promise<PodiumItem[]> {
    const top = await this.db
      .select({ entry: entries, author: users })
      .from(entries)
      .innerJoin(users, eq(entries.userId, users.id))
      .where(and(eq(entries.tournamentId, row.id), isNotNull(entries.rank), lte(entries.rank, 3)))
      .orderBy(asc(entries.rank));
    return top.flatMap(({ entry, author }) => {
      const media = toMediaRef(entry);
      if (!media || entry.rank === null) return [];
      return [
        {
          rank: entry.rank,
          entryId: entry.id,
          title: entry.title ?? '',
          media,
          author: toUserPublic(author),
          prize: (entry.prize ?? 0n).toString(),
        },
      ];
    });
  }
}
