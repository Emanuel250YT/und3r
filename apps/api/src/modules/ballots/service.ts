import type { Ballot, VoteValue } from '@und3r/core';
import { BALLOT_BATCH_SIZE } from '@und3r/core';
import type { Db } from '@/db/client';
import type { TournamentRow, UserRow } from '@/db/schema';
import type { Clock } from '@/lib/clock';
import { notFound, notParticipant, phaseClosed } from '@/lib/errors';
import { ballotCardsOf, dealCards, remainingForVoter, setVote } from '@/modules/ballots/repository';
import { toMediaRef, toUserPublic } from '@/modules/dto';
import { userEntries } from '@/modules/entries/repository';
import { findTournament } from '@/modules/tournaments/repository';

/** Swipe voting: each participant gets batches of other entrants' works. */
export class BallotsService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly batchSize: number = BALLOT_BATCH_SIZE,
  ) {}

  /** The caller's ballot; deals the first batch on the first call. */
  async get(user: UserRow, tournamentId: number): Promise<Ballot> {
    const t = await this.votable(user, tournamentId);
    const cards = await ballotCardsOf(this.db, t.id, user.id);
    if (cards.length === 0) await this.deal(t, user);
    return this.ballot(t, user);
  }

  /** Deals another batch. */
  async more(user: UserRow, tournamentId: number): Promise<Ballot> {
    const t = await this.votable(user, tournamentId);
    await this.deal(t, user);
    return this.ballot(t, user);
  }

  /** Casts or changes the vote on a card of the caller's ballot. */
  async vote(
    user: UserRow,
    tournamentId: number,
    entryId: string,
    value: VoteValue,
  ): Promise<Ballot> {
    const t = await this.votable(user, tournamentId);
    const ok = await setVote(this.db, t.id, user.id, entryId, value, this.clock.now());
    if (!ok) throw notFound('this entry is not on your ballot');
    return this.ballot(t, user);
  }

  private async deal(t: TournamentRow, user: UserRow): Promise<void> {
    await this.db.transaction((tx) =>
      dealCards(tx, t.id, user.id, this.batchSize, this.clock.now()),
    );
  }

  private async votable(user: UserRow, tournamentId: number): Promise<TournamentRow> {
    const t = await findTournament(this.db, tournamentId);
    if (!t) throw notFound('tournament not found');
    const mine = await userEntries(this.db, t.id, user.id);
    if (mine.length === 0) throw notParticipant();
    if (t.status !== 'voting' || (t.votingEndsAt && this.clock.now() >= t.votingEndsAt)) {
      throw phaseClosed('voting is not open');
    }
    return t;
  }

  private async ballot(t: TournamentRow, user: UserRow): Promise<Ballot> {
    const cards = await ballotCardsOf(this.db, t.id, user.id);
    return {
      cards: cards.flatMap(({ entry, author, vote }) => {
        const media = toMediaRef(entry);
        if (!media) return [];
        return [
          {
            entryId: entry.id,
            title: entry.title ?? '',
            tags: entry.tags ?? [],
            media,
            author: toUserPublic(author),
            vote,
          },
        ];
      }),
      assigned: cards.length,
      voted: cards.filter((c) => c.vote !== null).length,
      remaining: await remainingForVoter(this.db, t.id, user.id),
    };
  }
}
