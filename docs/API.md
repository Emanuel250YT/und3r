# und3r HTTP API

Base path `/v1`. JSON in and out (uploads are `multipart/form-data`). Request and response
shapes are the zod schemas in `@und3r/core` (`packages/core/src/schemas.ts`); this file names
them. Every amount is stroops as a decimal string; every id is a string; times are ISO-8601.

Errors: HTTP status + `errorSchema` → `{ "error": { "code": "...", "message": "..." } }`.
Codes: `invalid_request` 400, `unauthorized` 401, `forbidden` 403, `not_found` 404,
`conflict` 409, `phase_closed` 409 (the tournament is not in the phase the action needs),
`entry_limit` 409 (slots or the 1% cap), `below_minimum` 409 (registration cannot close under
80% of the slots), `not_participant` 403, `chain_error` 502,
`rate_limited` 429, `internal` 500.

Auth: `Authorization: Bearer <token>` from `POST /v1/auth/verify`. Tokens last 30 days and
survive API restarts (the signing secret is persisted in development).

## Public

| Method | Path                          | Body / query            | Response                                                   |
| ------ | ----------------------------- | ----------------------- | ---------------------------------------------------------- |
| GET    | `/v1/health`                  |                         | `{ ok: true }`                                             |
| GET    | `/v1/config`                  |                         | `appConfigSchema`                                          |
| GET    | `/v1/categories`              |                         | `{ items: categorySchema[] }`                              |
| GET    | `/v1/tournaments`             | `tournamentQuerySchema` | `tournamentListSchema`                                     |
| GET    | `/v1/tournaments/:id`         |                         | `tournamentDetailSchema` (`me` filled when signed in)      |
| GET    | `/v1/tournaments/:id/results` | `pageQuerySchema`       | `resultsPageSchema` (404 `phase_closed` before `finished`) |
| GET    | `/v1/users/:handle`           |                         | `profileSchema`                                            |
| GET    | `/media/*`                    |                         | uploaded files (static)                                    |

`GET /v1/tournaments` status filter: `open` = open; `live` = submission, voting, finalizing;
`finished`; `cancelled`; `all` (default). `q` searches title, theme and category name (case and
accent insensitive). `sort` (`TOURNAMENT_SORTS`): `featured` (default: open ones by fill ratio
desc, then the rest newest first), `filling`, `ending` (soonest stage deadline first), `pool`,
`fee_low`, `fee_high`, `new`. `mine=1` (signed in) lists tournaments the caller holds entries in.
Categories carry `openCount`, the tournaments of theirs taking entries.

`previews` hold up to four submissions, only once a tournament is in `voting` or later.

## Auth (SEP-10)

| Method | Path                 | Body                                                       | Response          |
| ------ | -------------------- | ---------------------------------------------------------- | ----------------- |
| POST   | `/v1/auth/challenge` | `challengeRequestSchema`                                   | `challengeSchema` |
| POST   | `/v1/auth/verify`    | `verifyRequestSchema` (the challenge signed by the wallet) | `sessionSchema`   |

The challenge is a standard SEP-10 transaction (`WebAuth.buildChallengeTx`, home domain from
config, 5 minute validity). Verify checks the client signature with `WebAuth`, creates the user
on first sign-in (role `admin` when the address is in `ADMIN_ADDRESSES`) and returns a token.

## Signed in

| Method | Path                                 | Body                                                          | Response                                                                                                  |
| ------ | ------------------------------------ | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| GET    | `/v1/me`                             |                                                               | `meSchema`                                                                                                |
| PATCH  | `/v1/me`                             | `updateMeSchema`                                              | `meSchema` (409 `conflict` when the handle is taken)                                                      |
| POST   | `/v1/me/avatar`                      | multipart `file` (image ≤ 5 MB)                               | `meSchema`                                                                                                |
| GET    | `/v1/me/balance`                     |                                                               | `balanceSchema`                                                                                           |
| GET    | `/v1/me/claims`                      |                                                               | `claimListSchema` (available and claimed prizes and refunds)                                              |
| GET    | `/v1/tournaments/:id/entries/me`     |                                                               | `entryListSchema`                                                                                         |
| POST   | `/v1/tournaments/:id/enter`          | `enterRequestSchema`                                          | `preparedTxSchema` (the `enter` call for the wallet to sign)                                              |
| POST   | `/v1/tournaments/:id/entries/sync`   |                                                               | `entryListSchema` (reads the caller's on-chain entry count, creates missing entry rows)                   |
| PUT    | `/v1/entries/:entryId/submission`    | multipart: `file`, `title`, `tags` (JSON array or comma list) | `entrySchema`                                                                                             |
| GET    | `/v1/tournaments/:id/ballot`         |                                                               | `ballotSchema` (assigns the first batch on first call)                                                    |
| POST   | `/v1/tournaments/:id/ballot/more`    |                                                               | `ballotSchema` (assigns another batch)                                                                    |
| PUT    | `/v1/tournaments/:id/votes/:entryId` | `castVoteSchema`                                              | `ballotSchema`                                                                                            |
| POST   | `/v1/tournaments/:id/claim`          |                                                               | `preparedTxSchema` (`claim` with the Merkle proof, or `refund` when cancelled)                            |
| POST   | `/v1/tx`                             | `submitTxSchema`                                              | `submittedTxSchema` (submits a signed transaction; see below)                                             |
| POST   | `/v1/faucet/trustline`               |                                                               | `preparedTxSchema` or `{ xdr: null }` when the trustline exists (testnet)                                 |
| POST   | `/v1/faucet`                         |                                                               | `submittedTxSchema` (testnet: sends 1,000 test USDC; creates the account with Friendbot first if missing) |

Rules the API enforces (the contract enforces the money ones again):

- Start: a tournament starts full, or with at least `minEntries` (80% of the slots) when
  registration closes earlier; short of it, it is cancelled and every entry refunded. The
  contract enforces the minimum on `close` (`BelowMinimum`) and lets anyone cancel a tournament
  past its deadline only while it is short of it.
- `enter`: status `open`, registration deadline not passed, `count` ≤ slots left and the
  caller's entries + `count` ≤ `maxEntriesPerUser(slots)`.
- After the wallet signs, the client posts the XDR to `/v1/tx` and then calls `entries/sync`.
- Submissions: the entry is the caller's, the tournament is `open` or `submission` (before
  `submissionEndsAt`), the file matches the category's media type (image: jpeg/png/webp/gif
  ≤ 15 MB, re-encoded to webp ≤ 2048 px; video: mp4/webm/quicktime ≤ 150 MB). Re-uploading
  replaces the previous work.
- Ballot: only accounts holding entries in the tournament (`not_participant` otherwise), only in
  `voting`. A batch is `BALLOT_BATCH_SIZE` entries with a submission, not disqualified, not the
  caller's, not already on the caller's ballot, least-shown first (random tie-break).
- Votes: only on cards of the caller's ballot, during `voting`; a vote can be changed (Prev).
- `/v1/tx` only accepts transactions whose operations are all `invokeHostFunction` calls to the
  pool contract or `changeTrust` to the tournament token, signed by the caller's address as
  source. When `SPONSOR_SECRET` is set the API wraps them in a fee bump paid by the sponsor.

## Admin (role `admin`)

| Method | Path                                    | Body                          | Response                                                                                                                   |
| ------ | --------------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/v1/admin/categories`                  | `categoryInputSchema`         | `categorySchema`                                                                                                           |
| POST   | `/v1/admin/tournaments`                 | `createTournamentSchema`      | `tournamentSchema` (created on-chain too)                                                                                  |
| POST   | `/v1/admin/tournaments/:id/advance`     |                               | `tournamentSchema` (moves to the next phase now: closes registration, ends submission, ends voting)                        |
| POST   | `/v1/admin/tournaments/:id/phase`       | `setPhaseSchema`              | `tournamentSchema` (forward to `to` now, every stage in between; from `open` needs `minEntries`, else 409 `below_minimum`) |
| PATCH  | `/v1/admin/tournaments/:id/schedule`    | `scheduleSchema`              | `tournamentSchema` (moves the end of the current submission or voting stage)                                               |
| POST   | `/v1/admin/tournaments/:id/cancel`      |                               | `tournamentSchema` (cancels on-chain; entries become refundable)                                                           |
| GET    | `/v1/admin/tournaments/:id/entries`     | `pageQuerySchema`             | `adminEntryListSchema`                                                                                                     |
| POST   | `/v1/admin/entries/:entryId/disqualify` | `disqualifySchema`            | `adminEntrySchema`                                                                                                         |
| POST   | `/v1/admin/entries/:entryId/reinstate`  |                               | `adminEntrySchema`                                                                                                         |
| GET    | `/v1/admin/templates`                   |                               | `{ items: templateSchema[] }`                                                                                              |
| POST   | `/v1/admin/templates`                   | `templateInputSchema`         | `templateSchema`                                                                                                           |
| PATCH  | `/v1/admin/templates/:id`               | partial `templateInputSchema` | `templateSchema`                                                                                                           |

## Lifecycle (scheduler, every `SCHEDULER_INTERVAL_MS`)

1. Templates: every active template keeps exactly one `open` tournament (sit & go): when its
   tournament fills, the next one opens with the next theme in rotation.
2. `open` → `submission` when entries reach slots (sit & go), or when registration closes
   before that with at least `minEntries` (80% of the slots, `minEntriesToStart`): an admin
   closing it (`phase`/`advance`), or the `registrationDeadline` of an admin tournament passing.
   Closing before full runs the on-chain `close`, and the prize table is computed on the entries
   taken (`prizeField`). `filledAt` = now, `submissionEndsAt` = now + submissionHours. A passed
   `registrationDeadline` short of the minimum → `cancelled` (cancelled on-chain, everyone
   refunds). Template tournaments have no deadline: they wait until full.
3. `submission` → `voting` at `submissionEndsAt` (`votingEndsAt` = now + votingHours).
4. `voting` → `finalizing` at `votingEndsAt`: rank the submitted, non-disqualified entries with
   `rankEntries`, prize them with `payouts(rankedCount, prizePool)`, sum per account, build the
   Merkle tree (`@und3r/contracts`), store ranks, prizes and proofs.
5. `finalizing` → `finished` once `settle(id, root)` succeeds on-chain (retried until it does).
   If nobody submitted, the tournament is cancelled instead.
