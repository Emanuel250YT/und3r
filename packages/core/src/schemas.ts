import { z } from 'zod';
import { isEntryFeeUsd, isSlotSize } from '@/rules';

/**
 * The HTTP API's contract (docs/API.md lists the routes). The API validates
 * requests with these schemas and its tests check responses against them; the
 * web app imports the inferred types.
 *
 * Conventions: ids are strings (a tournament id is its on-chain u64 in
 * decimal), timestamps are ISO-8601 strings, token amounts are stroops
 * (1 USDC = 10,000,000) as decimal strings.
 */

const id = z.string().min(1);
const iso = z.string();
const stroops = z.string().regex(/^\d+$/);

export const TOURNAMENT_STATUSES = [
  'open', // taking entries; entrants may already upload their work
  'submission', // full: entrants finish uploading until submissionEndsAt
  'voting', // participants vote until votingEndsAt
  'finalizing', // ranking computed, the on-chain settlement is being sent
  'finished', // settled on-chain: winners claim their prizes
  'cancelled', // closed before settling: every entry is refunded
] as const;
export const tournamentStatusSchema = z.enum(TOURNAMENT_STATUSES);
export type TournamentStatus = z.infer<typeof tournamentStatusSchema>;

export const mediaTypeSchema = z.enum(['image', 'video']);
export type MediaType = z.infer<typeof mediaTypeSchema>;

export const roleSchema = z.enum(['user', 'admin']);
export type Role = z.infer<typeof roleSchema>;

/** Category colours, named after the web app's pastel palette. */
export const ACCENTS = ['lavender', 'mint', 'sky', 'peach', 'rose', 'lemon'] as const;
export const accentSchema = z.enum(ACCENTS);
export type Accent = z.infer<typeof accentSchema>;

export const errorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
export type ApiErrorBody = z.infer<typeof errorSchema>;

// --- users -----------------------------------------------------------------------

export const handleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,20}$/, 'handle: 3–20 lowercase letters, digits or _');

export const userPublicSchema = z.object({
  id,
  /** Stellar account (G...). */
  address: z.string(),
  handle: z.string().nullable(),
  displayName: z.string().nullable(),
  avatarUrl: z.string().nullable(),
});
export type UserPublic = z.infer<typeof userPublicSchema>;

export const meSchema = userPublicSchema.extend({
  role: roleSchema,
  bio: z.string().nullable(),
  createdAt: iso,
});
export type Me = z.infer<typeof meSchema>;

/** GET /v1/users?q=: people by @handle or name. */
export const userQuerySchema = z.object({ q: z.string().trim().min(1).max(40) });
export const userListSchema = z.object({ items: z.array(userPublicSchema) });
export type UserList = z.infer<typeof userListSchema>;

export const updateMeSchema = z.object({
  handle: handleSchema.optional(),
  displayName: z.string().trim().min(1).max(40).nullable().optional(),
  bio: z.string().trim().max(280).nullable().optional(),
});
export type UpdateMe = z.infer<typeof updateMeSchema>;

// --- auth (SEP-10 challenge signed by the wallet) --------------------------------

export const challengeRequestSchema = z.object({ address: z.string().min(56).max(56) });
export const challengeSchema = z.object({
  /** Base64 XDR of the SEP-10 challenge transaction, to be signed by `address`. */
  transaction: z.string(),
  networkPassphrase: z.string(),
});
export type Challenge = z.infer<typeof challengeSchema>;

export const verifyRequestSchema = z.object({ transaction: z.string() });
export const sessionSchema = z.object({ token: z.string(), user: meSchema });
export type Session = z.infer<typeof sessionSchema>;

// --- config ----------------------------------------------------------------------

export const appConfigSchema = z.object({
  network: z.enum(['testnet', 'public']),
  networkPassphrase: z.string(),
  rpcUrl: z.string(),
  /** The pool contract (C...). */
  contractId: z.string(),
  token: z.object({ contractId: z.string(), code: z.string(), issuer: z.string() }),
  /** Testnet only: the API hands out test USDC. */
  faucet: z.boolean(),
  rules: z.object({
    slotSizes: z.array(z.number().int()),
    entryFeesUsd: z.array(z.number().int()),
    platformFeeBps: z.number().int(),
    maxEntryShareBps: z.number().int(),
  }),
});
export type AppConfig = z.infer<typeof appConfigSchema>;

// --- categories --------------------------------------------------------------------

export const categorySchema = z.object({
  id,
  slug: z.string(),
  name: z.string(),
  mediaType: mediaTypeSchema,
  accent: accentSchema,
  /** Tournaments of the category taking entries right now. */
  openCount: z.number().int(),
});
export type Category = z.infer<typeof categorySchema>;

export const categoryInputSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]{2,32}$/),
  name: z.string().trim().min(1).max(40),
  mediaType: mediaTypeSchema,
  accent: accentSchema,
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;

// --- tournaments ---------------------------------------------------------------------

export const mediaRefSchema = z.object({
  url: z.string(),
  type: mediaTypeSchema,
  /** A still for videos (null when none was made). */
  posterUrl: z.string().nullable(),
});
export type MediaRef = z.infer<typeof mediaRefSchema>;

export const tournamentSchema = z.object({
  id,
  title: z.string(),
  /** The brief entrants create for ("La profundidad del amor"). */
  theme: z.string(),
  description: z.string().nullable(),
  category: categorySchema,
  slots: z.number().int(),
  entryFeeUsd: z.number().int(),
  maxPerUser: z.number().int(),
  /** Entries it needs to start (80% of the slots); short of it at the deadline it is cancelled. */
  minEntries: z.number().int(),
  entriesCount: z.number().int(),
  submissionsCount: z.number().int(),
  status: tournamentStatusSchema,
  /** Opened by a template (auto) or by an admin. */
  origin: z.enum(['auto', 'admin']),
  coverUrl: z.string().nullable(),
  createdAt: iso,
  /**
   * Admin tournaments may close registration at a date: with `minEntries` or
   * more they start then, short of it they are cancelled and refunded.
   */
  registrationDeadline: iso.nullable(),
  filledAt: iso.nullable(),
  submissionEndsAt: iso.nullable(),
  votingEndsAt: iso.nullable(),
  finishedAt: iso.nullable(),
  submissionHours: z.number().int(),
  votingHours: z.number().int(),
  /** The prize pool of the full tournament (90% of slots × fee). */
  prizePool: stroops,
  /** Up to four submissions to show on the card; empty before voting starts. */
  previews: z.array(mediaRefSchema),
});
export type Tournament = z.infer<typeof tournamentSchema>;

export const tournamentListSchema = z.object({ items: z.array(tournamentSchema) });
export type TournamentList = z.infer<typeof tournamentListSchema>;

/**
 * List orders: `featured` (open ones first, the fullest first, then the rest
 * newest first), `filling` (closest to starting), `ending` (soonest stage
 * deadline), `pool` (biggest prize pool), `fee_low` / `fee_high`, `new`.
 */
export const TOURNAMENT_SORTS = [
  'featured',
  'filling',
  'ending',
  'pool',
  'fee_low',
  'fee_high',
  'new',
] as const;
export const tournamentSortSchema = z.enum(TOURNAMENT_SORTS);
export type TournamentSort = z.infer<typeof tournamentSortSchema>;

/**
 * GET /v1/tournaments query. `q` searches title, theme and category name
 * (case and accent insensitive). `mine=1` lists the tournaments the caller entered.
 */
export const tournamentQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  sort: tournamentSortSchema.default('featured'),
  status: z.enum(['open', 'live', 'finished', 'cancelled', 'all']).default('all'),
  category: z.string().optional(),
  slots: z.coerce.number().int().optional(),
  fee: z.coerce.number().int().optional(),
  mine: z.coerce.number().int().min(0).max(1).optional(),
});
export type TournamentQuery = z.infer<typeof tournamentQuerySchema>;

export const claimSchema = z.object({
  tournamentId: id,
  tournamentTitle: z.string(),
  kind: z.enum(['prize', 'refund']),
  amount: stroops,
  status: z.enum(['available', 'claimed']),
  txHash: z.string().nullable(),
});
export type Claim = z.infer<typeof claimSchema>;

export const myTournamentStateSchema = z.object({
  entries: z.number().int(),
  submitted: z.number().int(),
  ballot: z.object({ assigned: z.number().int(), voted: z.number().int() }),
  claim: claimSchema.nullable(),
});
export type MyTournamentState = z.infer<typeof myTournamentStateSchema>;

export const podiumItemSchema = z.object({
  rank: z.number().int(),
  entryId: id,
  title: z.string(),
  media: mediaRefSchema,
  author: userPublicSchema,
  prize: stroops,
});
export type PodiumItem = z.infer<typeof podiumItemSchema>;

export const tournamentDetailSchema = z.object({
  tournament: tournamentSchema,
  /** The caller's state; null when signed out or not entered. */
  me: myTournamentStateSchema.nullable(),
  /** Top three once finished; empty before. */
  podium: z.array(podiumItemSchema),
});
export type TournamentDetail = z.infer<typeof tournamentDetailSchema>;

export const createTournamentSchema = z.object({
  categoryId: id,
  title: z.string().trim().min(1).max(80),
  theme: z.string().trim().min(1).max(120),
  description: z.string().trim().max(600).nullable().optional(),
  slots: z.number().int().refine(isSlotSize, 'slots: not an allowed size'),
  entryFeeUsd: z.number().int().refine(isEntryFeeUsd, 'entryFeeUsd: not an allowed fee'),
  registrationDeadline: iso.nullable().optional(),
  submissionHours: z.number().int().min(1).max(336).default(48),
  votingHours: z.number().int().min(1).max(336).default(48),
});
export type CreateTournament = z.infer<typeof createTournamentSchema>;

/**
 * Admin: move a tournament forward to `to` now. From `open` this closes
 * registration early with the entries it has (on-chain `close`), which needs
 * `minEntries` (409 `below_minimum` otherwise; cancel instead); every stage
 * in between runs (submission → voting → results and settlement).
 */
export const setPhaseSchema = z.object({ to: z.enum(['submission', 'voting', 'finished']) });
export type SetPhase = z.infer<typeof setPhaseSchema>;

/** Admin: when the current stage (submission or voting) ends; must be in the future. */
export const scheduleSchema = z.object({ endsAt: iso });
export type Schedule = z.infer<typeof scheduleSchema>;

// --- templates (automatic tournaments) -------------------------------------------------

export const templateSchema = z.object({
  id,
  category: categorySchema,
  slots: z.number().int(),
  entryFeeUsd: z.number().int(),
  /** Themes used in rotation by each new tournament. */
  themes: z.array(z.string()),
  submissionHours: z.number().int(),
  votingHours: z.number().int(),
  active: z.boolean(),
  /** The template's tournament currently taking entries, if any. */
  openTournamentId: id.nullable(),
  createdAt: iso,
});
export type Template = z.infer<typeof templateSchema>;

export const templateInputSchema = z.object({
  categoryId: id,
  slots: z.number().int().refine(isSlotSize, 'slots: not an allowed size'),
  entryFeeUsd: z.number().int().refine(isEntryFeeUsd, 'entryFeeUsd: not an allowed fee'),
  themes: z.array(z.string().trim().min(1).max(120)).min(1).max(50),
  submissionHours: z.number().int().min(1).max(336).default(48),
  votingHours: z.number().int().min(1).max(336).default(48),
  active: z.boolean().default(true),
});
export type TemplateInput = z.infer<typeof templateInputSchema>;

// --- entries and submissions ------------------------------------------------------------

export const TAG_PATTERN = /^[\p{L}\p{N}_]{1,24}$/u;

/** Text fields of the multipart submission upload (the file is the `file` part). */
export const submissionFieldsSchema = z.object({
  title: z.string().trim().min(1).max(80),
  /** Hashtags without '#'; up to six. */
  tags: z.array(z.string().trim().regex(TAG_PATTERN)).max(6).default([]),
});
export type SubmissionFields = z.infer<typeof submissionFieldsSchema>;

export const submissionSchema = z.object({
  title: z.string(),
  tags: z.array(z.string()),
  media: mediaRefSchema,
  submittedAt: iso,
});
export type Submission = z.infer<typeof submissionSchema>;

export const entrySchema = z.object({
  id,
  tournamentId: id,
  /** 1-based number among the owner's entries in this tournament. */
  number: z.number().int(),
  submission: submissionSchema.nullable(),
  disqualified: z.boolean(),
  disqualifiedReason: z.string().nullable(),
  rank: z.number().int().nullable(),
  prize: stroops.nullable(),
});
export type Entry = z.infer<typeof entrySchema>;

export const entryListSchema = z.object({ items: z.array(entrySchema) });

export const enterRequestSchema = z.object({ count: z.number().int().min(1).max(100) });

/** Admin moderation view of an entry. */
export const adminEntrySchema = entrySchema.extend({ author: userPublicSchema });
export const adminEntryListSchema = z.object({ items: z.array(adminEntrySchema) });
export type AdminEntry = z.infer<typeof adminEntrySchema>;

export const disqualifySchema = z.object({ reason: z.string().trim().min(1).max(200) });

// --- voting ---------------------------------------------------------------------------------

export const voteValueSchema = z.enum(['yes', 'no']);
export type VoteValue = z.infer<typeof voteValueSchema>;

export const ballotCardSchema = z.object({
  entryId: id,
  title: z.string(),
  tags: z.array(z.string()),
  media: mediaRefSchema,
  author: userPublicSchema,
  vote: voteValueSchema.nullable(),
});
export type BallotCard = z.infer<typeof ballotCardSchema>;

export const ballotSchema = z.object({
  /** Every card assigned to the caller so far, in order. */
  cards: z.array(ballotCardSchema),
  assigned: z.number().int(),
  voted: z.number().int(),
  /** Entries not yet assigned to the caller (they can ask for more cards). */
  remaining: z.number().int(),
});
export type Ballot = z.infer<typeof ballotSchema>;

export const castVoteSchema = z.object({ value: voteValueSchema });

// --- results -----------------------------------------------------------------------------------

export const standingSchema = z.object({
  rank: z.number().int(),
  entryId: id,
  title: z.string(),
  media: mediaRefSchema,
  author: userPublicSchema,
  yes: z.number().int(),
  no: z.number().int(),
  score: z.number(),
  prize: stroops,
});
export type StandingRow = z.infer<typeof standingSchema>;

export const resultsPageSchema = z.object({
  items: z.array(standingSchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export type ResultsPage = z.infer<typeof resultsPageSchema>;

export const pageQuerySchema = z.object({
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

// --- transactions ---------------------------------------------------------------------------------

/** A transaction built by the API for the caller's wallet to sign. */
export const preparedTxSchema = z.object({ xdr: z.string(), networkPassphrase: z.string() });
export type PreparedTx = z.infer<typeof preparedTxSchema>;

export const submitTxSchema = z.object({ xdr: z.string() });
export const submittedTxSchema = z.object({ hash: z.string() });
export type SubmittedTx = z.infer<typeof submittedTxSchema>;

// --- wallet ------------------------------------------------------------------------------------------

export const balanceSchema = z.object({
  address: z.string(),
  accountExists: z.boolean(),
  hasTrustline: z.boolean(),
  /** The tournament token (USDC). */
  usdc: stroops,
  xlm: stroops,
});
export type Balance = z.infer<typeof balanceSchema>;

export const claimListSchema = z.object({ items: z.array(claimSchema) });

// --- profiles ------------------------------------------------------------------------------------------

export const ACHIEVEMENTS = [
  'first_entry', // entered a tournament
  'first_submission', // uploaded a work
  'voter', // voted 100 times
  'top_half', // finished in the money
  'top_ten', // finished in a top ten
  'podium', // finished 1st–3rd
  'champion', // won a tournament
  'big_stage', // entered a tournament of 1,000+ slots
] as const;
export const achievementIdSchema = z.enum(ACHIEVEMENTS);
export type AchievementId = z.infer<typeof achievementIdSchema>;

export const achievementSchema = z.object({ id: achievementIdSchema, unlockedAt: iso });
export type Achievement = z.infer<typeof achievementSchema>;

export const galleryItemSchema = z.object({
  entryId: id,
  tournamentId: id,
  tournamentTitle: z.string(),
  title: z.string(),
  media: mediaRefSchema,
  rank: z.number().int().nullable(),
});
export type GalleryItem = z.infer<typeof galleryItemSchema>;

export const profileSchema = z.object({
  user: userPublicSchema,
  bio: z.string().nullable(),
  joinedAt: iso,
  stats: z.object({
    tournaments: z.number().int(),
    entries: z.number().int(),
    wins: z.number().int(),
    podiums: z.number().int(),
    earnings: stroops,
    votes: z.number().int(),
  }),
  achievements: z.array(achievementSchema),
  /** Works from tournaments past their voting phase (others stay hidden until then). */
  gallery: z.array(galleryItemSchema),
});
export type Profile = z.infer<typeof profileSchema>;
