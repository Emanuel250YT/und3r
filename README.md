# und3r

Creative tournaments with prize pools on Stellar. Digital art, drawing, painting, photography,
3D, dance, music videos: people buy entries in USDC, upload their work on the tournament's
theme, vote on each other's work with yes/no swipes, and the top half of the field gets paid.

## How a tournament works

1. **Registration.** A tournament has a fixed number of slots (50, 100, 250, 500, 1,000, 1,500,
   2,500, 5,000 or 10,000) and an entry fee ($1, $10, $25, $50, $100, $250, $500 or $1,000).
   One account can hold at most 1% of the slots (at least one). Entries are paid on-chain into
   the pool contract. Tournaments are opened by admins or automatically by templates, which keep
   one tournament open per configuration and open the next one as soon as it fills (sit & go).
2. **Submissions.** When registration closes (the slots are full, or it closed early with at
   least 80% of them taken), entrants have `submissionHours` to upload their work (each entry is
   one work).
3. **Voting.** Only entrants vote, Tinder-style: a ballot of works (never their own), yes or no,
   with previous/next to revise or skip. Each vote is measured against its voter's own yes rate,
   so voting no on everything does not sink anyone (`packages/core/src/scoring.ts`).
4. **Results.** The platform keeps 10% of the gross; the other 90% is paid to the top half. The
   published 10,000-entry table (1st 800x the entry, 2nd 450x, ... 2,501st–5,000th 1x) is
   generalised to every size (`packages/core/src/prizes.ts`). The API posts a Merkle root of the
   payouts on-chain and each winner claims their prize with a proof; the contract caps the total at
   the pool, so the platform can never take more than its 10%.

A tournament only starts with at least 80% of its slots taken (`minEntriesToStart`: 40 of 50,
80 of 100, ... 8,000 of 10,000). Admin tournaments may close registration at a date: by then they
start with the entries taken if they reached the minimum, otherwise they are cancelled and every
entry can be refunded from the contract. An admin may also close registration early, never under
the minimum.

|  Slots |   1st |    5th |  6th |   Last paid |
| -----: | ----: | -----: | ---: | ----------: |
|     50 | 9.44x |  2.36x | 1.2x |    25th: 1x |
|    100 | 15.8x |  3.95x | 1.5x |    50th: 1x |
|    500 | 60.2x | 15.05x |   3x |   250th: 1x |
|  1,000 |  110x |  27.5x |   5x |   500th: 1x |
| 10,000 |  800x |   200x |  40x | 5,000th: 1x |

## Repository

| Path                 | What                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| `packages/core`      | rules, prize tables, scoring, money helpers and the API's zod schemas                           |
| `packages/contracts` | the Soroban pool contract (Rust), its wasm artifact, call builders, Merkle tree, deploy helpers |
| `apps/api`           | Fastify API: SEP-10 sign-in, tournaments, uploads, ballots, scheduler, on-chain settlement      |
| `apps/web`           | React PWA: mobile-first, swipe voting, wallet (Freighter or a test wallet), admin               |
| `scripts/demo`       | demo ghosts: made-up artists who enter, upload generated works and vote through the public API  |
| `docs/API.md`        | HTTP routes                                                                                     |

## Running it

Requirements: Node 24.9+, and for the contract Rust 1.97.1 with the `wasm32v1-none` target.

```sh
npm install
npm run build -w @und3r/core -w @und3r/contracts
npm run seed -w @und3r/api          # categories and automatic tournaments
npm run dev                         # API on :4320, web on http://localhost:5320
```

Without chain configuration the API runs with `CHAIN=fake`, an in-process stand-in of the
contract, so everything works offline. For the Stellar testnet:

```sh
npm run chain:setup -w @und3r/api   # accounts, test USDC, pool contract → apps/api/.data/chain.json
npm run dev
```

People sign in with **Pollar** (email code or Google, with an embedded Stellar wallet: nothing to
install) when `VITE_POLLAR_PUBLISHABLE_KEY` is set in `apps/web/.env.local` (see
`apps/web/.env.example`). Pollar only signs people in on the origins allowed in its dashboard, so
run the web on an allowed port with `UND3R_WEB_PORT` (for example `UND3R_WEB_PORT=3300 npm run
dev`). Freighter and, on the testnet, a test wallet kept in the browser stay available under
"Other wallets". The wallet page hands out 1,000 test USDC. Put your address in `ADMIN_ADDRESSES` (in `apps/api/.env.local`, which `npm run dev`
loads) to see the admin section.

Demo ghosts: 120 made-up artists (`scripts/demo/roster.ts`) with a name, a bio and a cartoon
avatar, who use the public API like the web app does. Their works are real: images and 8-second
clips by other people, picked by hand per category and theme in `scripts/demo/library.json`
(Creative Commons from Openverse and Wikimedia Commons, Mixkit clips) and credited in
`docs/demo-credits.md`. When the library runs out or a download fails, a ghost generates a work
instead (ink drawings, flat digital art, paintings, renders, photos, looping clips);
`UND3R_DEMO_ART=generated` forces that. Clips need `ffmpeg` on PATH. Tournament covers are photos
per category (`apps/web/src/assets/covers`).

```sh
npm run demo -- profiles                 # create the ghosts and set their profiles
UND3R_ADMIN_SECRET=S... npm run demo -- populate
                                         # the whole plan: open tournaments partly filled with
                                         # works, one in submission, one in voting, one finished
npm run demo -- fill 1 --leave 1         # ghosts take every slot but one: enter it yourself
npm run demo -- submit 1 [--share 0.9] [--replace]
npm run demo -- vote 1 [--share 0.7] [--favor handle]
```

`populate` needs the secret of an account in `ADMIN_ADDRESSES` (it creates tournaments and moves
their stages) and can run a subset of the plan by key (`populate painting 3d`). Ghost keys and
session tokens live in `.data/demo-bots.json`; point `UND3R_DEMO_STORE` at another file when you
run the ghosts against a second API.

## Deploy

The `Dockerfile` builds one container: the API serves the web build on its own origin
(`WEB_DIR`), so the app, `/v1` and `/media` share a domain. Everything that must survive a
redeploy (PGlite, uploaded media, generated secrets) lives in `DATA_DIR` (`/data`), which must
be a volume.

The demo runs on Railway: project `und3r`, one service built from the `Dockerfile` with a volume
at `/data`, health check `/v1/health`, restart on failure, deployed with `railway up`. Its
variables:

| Variable                                                         | Value                                                               |
| ---------------------------------------------------------------- | ------------------------------------------------------------------- |
| `PORT`                                                           | the port the domain targets (`8080`)                                |
| `CONTRACT_ID`, `TOKEN_CONTRACT_ID`, `TOKEN_CODE`, `TOKEN_ISSUER` | the pool and the token (from `chain.json`)                          |
| `ADMIN_SECRET`, `SPONSOR_SECRET`, `FAUCET_SECRET`                | the pool admin, the fee sponsor and (testnet) the token's issuer    |
| `STELLAR_NETWORK`, `RPC_URL`, `HORIZON_URL`                      | the network                                                         |
| `JWT_SECRET`, `WEB_AUTH_SECRET`                                  | session and SEP-10 keys (generated into the volume when unset)      |
| `ADMIN_ADDRESSES`, `CORS_ORIGINS`                                | admin accounts; the public origin                                   |
| `VITE_POLLAR_PUBLISHABLE_KEY`                                    | build-time: Pollar sign-in (allow the origin in Pollar's dashboard) |

Archives uploaded to the volume are applied on the next start and then deleted
(`deploy/entrypoint.sh`): `restore.tar.gz` (`pglite/` and `media/`) replaces the data, to move an
existing deployment to a host (stop the API before packing); `media-overlay.tar.gz` adds or
overwrites files under `media/` and leaves the database alone, to swap uploaded works:

```sh
tar -czf restore.tar.gz -C apps/api/.data pglite media
railway volume files upload restore.tar.gz /restore.tar.gz   # needs a running deployment and an SSH key
railway service restart
```

Media is served as immutable: a browser that already loaded an overwritten file keeps showing
the old one until a hard reload.

Two APIs must never share a pool contract with separate databases: each runs the scheduler on
the same tournaments.

## Checks

```sh
npm run typecheck && npm run lint && npm run test && npm run build
```
