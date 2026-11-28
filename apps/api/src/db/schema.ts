import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/**
 * The API's tables. Token amounts are bigint stroops; tournament ids come from
 * `tournament_id_seq` and double as the pool contract's u64 tournament id.
 */

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const ts = (name: string) => timestamp(name, { withTimezone: true });

export const tournamentIdSeq = pgSequence('tournament_id_seq', { startWith: 1 });

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  address: text('address').notNull().unique(),
  handle: text('handle').unique(),
  displayName: text('display_name'),
  bio: text('bio'),
  avatarUrl: text('avatar_url'),
  avatarKey: text('avatar_key'),
  role: text('role', { enum: ['user', 'admin'] })
    .notNull()
    .default('user'),
  createdAt: createdAt(),
});

export const categories = pgTable('categories', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  mediaType: text('media_type', { enum: ['image', 'video'] }).notNull(),
  accent: text('accent', { enum: ['lavender', 'mint', 'sky', 'peach', 'rose', 'lemon'] }).notNull(),
  createdAt: createdAt(),
});

export const templates = pgTable('templates', {
  id: text('id').primaryKey(),
  categoryId: text('category_id')
    .notNull()
    .references(() => categories.id),
  slots: integer('slots').notNull(),
  entryFeeUsd: integer('entry_fee_usd').notNull(),
  themes: jsonb('themes').$type<string[]>().notNull(),
  /** Index of the theme the next tournament takes. */
  themeCursor: integer('theme_cursor').notNull().default(0),
  submissionHours: integer('submission_hours').notNull(),
  votingHours: integer('voting_hours').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
});

export const TOURNAMENT_STATUSES = [
  'open',
  'submission',
  'voting',
  'finalizing',
  'finished',
  'cancelled',
] as const;

export const tournaments = pgTable(
  'tournaments',
  {
    id: bigint('id', { mode: 'number' }).primaryKey(),
    title: text('title').notNull(),
    theme: text('theme').notNull(),
    description: text('description'),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id),
    templateId: text('template_id').references(() => templates.id),
    origin: text('origin', { enum: ['auto', 'admin'] }).notNull(),
    slots: integer('slots').notNull(),
    entryFeeUsd: integer('entry_fee_usd').notNull(),
    status: text('status', { enum: TOURNAMENT_STATUSES }).notNull(),
    /** Entry rows synced from the chain (kept in step with `entries`). */
    entriesCount: integer('entries_count').notNull().default(0),
    coverUrl: text('cover_url'),
    registrationDeadline: ts('registration_deadline'),
    submissionHours: integer('submission_hours').notNull(),
    votingHours: integer('voting_hours').notNull(),
    filledAt: ts('filled_at'),
    submissionEndsAt: ts('submission_ends_at'),
    votingEndsAt: ts('voting_ends_at'),
    finishedAt: ts('finished_at'),
    cancelledAt: ts('cancelled_at'),
    /** Hex Merkle root of the payouts, set when finalizing. */
    payoutRoot: text('payout_root'),
    settleTxHash: text('settle_tx_hash'),
    cancelTxHash: text('cancel_tx_hash'),
    /** The last error of an on-chain step the scheduler keeps retrying. */
    chainError: text('chain_error'),
    createdAt: createdAt(),
  },
  (t) => [
    index('tournaments_status_idx').on(t.status),
    uniqueIndex('tournaments_open_template_idx')
      .on(t.templateId)
      .where(sql`${t.status} = 'open' and ${t.templateId} is not null`),
  ],
);

export const entries = pgTable(
  'entries',
  {
    id: text('id').primaryKey(),
    tournamentId: bigint('tournament_id', { mode: 'number' })
      .notNull()
      .references(() => tournaments.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    /** 1-based number among the owner's entries in the tournament. */
    number: integer('number').notNull(),
    title: text('title'),
    tags: jsonb('tags').$type<string[]>(),
    mediaType: text('media_type', { enum: ['image', 'video'] }),
    mediaUrl: text('media_url'),
    mediaKey: text('media_key'),
    posterUrl: text('poster_url'),
    submittedAt: ts('submitted_at'),
    disqualified: boolean('disqualified').notNull().default(false),
    disqualifiedReason: text('disqualified_reason'),
    /** Times the entry was dealt onto a ballot. */
    impressions: integer('impressions').notNull().default(0),
    rank: integer('rank'),
    yes: integer('yes'),
    no: integer('no'),
    score: doublePrecision('score'),
    prize: bigint('prize', { mode: 'bigint' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('entries_owner_number_idx').on(t.tournamentId, t.userId, t.number),
    index('entries_tournament_idx').on(t.tournamentId, t.impressions),
    index('entries_user_idx').on(t.userId),
  ],
);

export const ballotCards = pgTable(
  'ballot_cards',
  {
    tournamentId: bigint('tournament_id', { mode: 'number' })
      .notNull()
      .references(() => tournaments.id),
    voterId: text('voter_id')
      .notNull()
      .references(() => users.id),
    entryId: text('entry_id')
      .notNull()
      .references(() => entries.id),
    position: integer('position').notNull(),
    vote: text('vote', { enum: ['yes', 'no'] }),
    assignedAt: ts('assigned_at').notNull(),
    votedAt: ts('voted_at'),
  },
  (t) => [
    primaryKey({ columns: [t.voterId, t.entryId] }),
    index('ballot_cards_voter_idx').on(t.tournamentId, t.voterId, t.position),
  ],
);

export const claims = pgTable(
  'claims',
  {
    tournamentId: bigint('tournament_id', { mode: 'number' })
      .notNull()
      .references(() => tournaments.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    kind: text('kind', { enum: ['prize', 'refund'] }).notNull(),
    amount: bigint('amount', { mode: 'bigint' }).notNull(),
    /** Hex Merkle proof for prizes; null for refunds. */
    proof: jsonb('proof').$type<string[]>(),
    txHash: text('tx_hash'),
    claimedAt: ts('claimed_at'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.tournamentId, t.userId, t.kind] }),
    index('claims_user_idx').on(t.userId),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type CategoryRow = typeof categories.$inferSelect;
export type TemplateRow = typeof templates.$inferSelect;
export type TournamentRow = typeof tournaments.$inferSelect;
export type EntryRow = typeof entries.$inferSelect;
export type BallotCardRow = typeof ballotCards.$inferSelect;
export type ClaimRow = typeof claims.$inferSelect;
