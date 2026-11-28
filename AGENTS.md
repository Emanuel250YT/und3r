# und3r

Creative tournaments (digital art, drawing, painting, photography, 3D, dance, music videos) with
prize pools in USDC on Stellar. Entrants buy entries, upload their work, vote on each other's work
with yes/no swipes, and the top half of the field is paid from the pool.

## Rules (single source of truth: `packages/core/src/rules.ts`, enforced again by the contract)

- Tournament sizes (slots): 50, 100, 250, 500, 1000, 1500, 2500, 5000, 10000.
- Entry fees (USD, paid in USDC): 1, 10, 25, 50, 100, 250, 500, 1000.
- One account holds at most 1% of a tournament's slots (minimum one entry).
- The platform keeps 10% of the gross; the other 90% is the prize pool.
- Prize table: `packages/core/src/prizes.ts` (the published 10,000-entry table, generalised to
  every field size; see its header comment).
- Ranking: `packages/core/src/scoring.ts` (votes measured against each voter's own yes rate).
- A tournament starts with at least 80% of its slots taken (`minEntriesToStart`); short of it,
  it is cancelled and every entry refunded. Tournaments start when their slots are full (sit &
  go); templates reopen a new one as soon as the previous fills. Admin tournaments may have a
  registration deadline: at the deadline they start with the entries taken if they reached the
  minimum, else they are cancelled. An admin may close registration early, never under the
  minimum.
- Lifecycle: `open` → `submission` → `voting` → `finalizing` → `finished` (or `cancelled`).

## Layout

| Path                 | What                                                                                                        |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| `packages/core`      | rules, prize tables, scoring, money helpers, the API's zod schemas                                          |
| `packages/contracts` | Soroban pool contract (Rust), committed wasm artifact, call builders, Merkle payout tree, deploy helpers    |
| `apps/api`           | Fastify API: SEP-10 sign-in, tournaments, uploads, ballots, scheduler, settlement                           |
| `apps/web`           | React PWA (Vite, Tailwind 4): mobile-first, swipe voting, admin                                             |
| `Dockerfile`         | production image: the API serves the web build (`WEB_DIR`); `deploy/entrypoint.sh` restores data            |
| `scripts/demo`       | demo ghosts: real works from `library.json` (credited in `docs/demo-credits.md`), generated art as fallback |
| `docs/API.md`        | HTTP routes                                                                                                 |

Packages are consumed from their `dist/` (`npm run build -w @und3r/core -w @und3r/contracts`),
so their `@/` alias never leaks into other workspaces.

## Conventions

- Imports use each workspace's `@/` alias (→ its `src/`), never `./` or `../`. Other workspaces
  are imported by package name (`@und3r/core`).
- Everything technical is in English (code, comments, logs, errors, commits, docs). Spanish only
  appears as end-user copy in the web app's i18n catalogs (`apps/web/src/i18n`), Spanish being
  the default language and English the second.
- Money is bigint stroops in code and decimal strings on the wire. Never floats for amounts.
- Brand: the hand-drawn U3 logo (`docs/brand/und3r-logo.jpeg`) is traced into
  `apps/web/src/components/brand/logo-paths.ts` by `apps/web/scripts/trace-logo.py`; icons come
  from `apps/web/scripts/gen-icons.mjs`. Cartoon style: navy `#08213f` ink outlines (2.5px), flat
  offset shadows, logo blue `#1a9bd3`, mint for yes/enter/claim, Fredoka (display) + Nunito (text).
  On PC the layout uses the full width (fixed navy rail + fluid grids up to five columns).
- Wallets: Pollar (email/Google, `apps/web/src/lib/pollar`, lazy chunk, only with
  `VITE_POLLAR_PUBLISHABLE_KEY`), Freighter, and a browser test wallet on testnet. Pollar signs
  transactions with `skipSponsorship` (the API fee-bumps) and SEP-10 with `stellar.sep10.sign`.
- Dev state persists across restarts (PGlite on disk, persisted JWT secret): a reload never logs
  the user out or wipes data.

## Commands

```sh
npm install
npm run build -w @und3r/core -w @und3r/contracts   # before running the API or the web
npm run dev                                        # API :4320 + web :5320 (proxy /v1 and /media); UND3R_WEB_PORT=3300 for Pollar
npm run test | typecheck | lint                    # every workspace
npm run chain:setup -w @und3r/api                  # testnet: accounts, test USDC, pool contract
npm run seed -w @und3r/api                         # categories and templates
```

Before finishing a task run typecheck, lint and the tests of the workspaces you touched.
