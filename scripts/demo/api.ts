/**
 * The ghosts talk to the API exactly like the web app does (docs/API.md):
 * SEP-10 sign-in, the testnet faucet, transactions prepared by the API and
 * signed locally, multipart uploads. Keys and session tokens live in
 * .data/demo-bots.json (git-ignored; testnet/dev keys only).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';

let API = process.env.UND3R_API_URL ?? 'http://localhost:4320';
export const setApi = (url: string) => (API = url);

/** One store per API: tokens and profiles belong to the API that issued them. */
const STORE = process.env.UND3R_DEMO_STORE ?? '.data/demo-bots.json';

export interface Bot {
  secret: string;
  handle: string;
  /** Session token, reused across runs (sign-in is rate-limited). */
  token?: string;
  /** The roster profile (name, bio, avatar) was applied. */
  profiled?: boolean;
}
interface State {
  bots: Bot[];
  /** Tournaments the populate plan created, by plan key. */
  tournaments?: Record<string, string>;
}

export function loadState(): State {
  if (!existsSync(STORE)) return { bots: [] };
  return JSON.parse(readFileSync(STORE, 'utf8')) as State;
}
function saveState(state: State) {
  mkdirSync(dirname(STORE), { recursive: true });
  writeFileSync(STORE, JSON.stringify(state, null, 2));
}
export function updateState(change: (state: State) => void) {
  const state = loadState();
  change(state);
  saveState(state);
}

export function updateBot(secret: string, change: Partial<Bot>) {
  updateState((state) => {
    const bot = state.bots.find((b) => b.secret === secret);
    if (bot) Object.assign(bot, change);
  });
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
    message: string,
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Sign-in calls are spaced out per route: the API allows 30 a minute on each
 * (RATE_LIMIT_AUTH_PER_MINUTE; UND3R_DEMO_AUTH_PER_MINUTE tells the ghosts).
 */
const AUTH_GAP_MS = 60_000 / Number(process.env.UND3R_DEMO_AUTH_PER_MINUTE ?? 28);
const authQueues = new Map<string, Promise<void>>();
function authSlot(route: string): Promise<void> {
  const slot = (authQueues.get(route) ?? Promise.resolve()).then(() => sleep(AUTH_GAP_MS));
  authQueues.set(route, slot);
  return slot;
}

export async function call<T>(
  method: string,
  path: string,
  token: string | null,
  body?: unknown,
  form?: () => FormData,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, {
        method,
        headers: {
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        body: form ? form() : body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(180_000),
      });
    } catch (err) {
      // the API restarting (tsx watch) or a dropped connection
      if (attempt < 8) {
        await sleep(3000 * (attempt + 1));
        continue;
      }
      throw err;
    }
    const text = await res.text();
    if (res.ok) return (text ? JSON.parse(text) : null) as T;
    if ((res.status >= 500 || res.status === 429) && attempt < 6) {
      const retryAfter = Number(res.headers.get('retry-after'));
      await sleep(retryAfter > 0 ? retryAfter * 1000 + 500 : 1500 * (attempt + 1));
      continue;
    }
    throw new ApiError(res.status, text, `${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
  }
}

export interface TournamentDto {
  id: string;
  title: string;
  theme: string;
  category: { id: string; slug: string; mediaType: string };
  slots: number;
  entryFeeUsd: number;
  maxPerUser: number;
  entriesCount: number;
  status: string;
}

export async function tournament(id: string): Promise<TournamentDto> {
  return (await call<{ tournament: TournamentDto }>('GET', `/v1/tournaments/${id}`, null))
    .tournament;
}

interface Prepared {
  xdr: string;
  networkPassphrase: string;
}
export interface EntryDto {
  id: string;
  submission: { title: string } | null;
}

export class Session {
  token = '';
  readonly kp: Keypair;
  constructor(readonly bot: Bot) {
    this.kp = Keypair.fromSecret(bot.secret);
  }
  get address() {
    return this.kp.publicKey();
  }
  sign(xdr: string, passphrase: string) {
    const tx = TransactionBuilder.fromXDR(xdr, passphrase);
    tx.sign(this.kp);
    return tx.toXDR();
  }

  /** Reuses the saved token while it is valid. Returns whether the account is new. */
  async signIn(): Promise<{ handle: string | null }> {
    if (this.bot.token) {
      const res = await fetch(`${API}/v1/me`, {
        headers: { authorization: `Bearer ${this.bot.token}` },
      }).catch(() => null);
      if (res?.status === 200) {
        this.token = this.bot.token;
        return (await res.json()) as { handle: string | null };
      }
    }
    await authSlot('challenge');
    const challenge = await call<Prepared & { transaction: string }>(
      'POST',
      '/v1/auth/challenge',
      null,
      {
        address: this.address,
      },
    );
    await authSlot('verify');
    const session = await call<{ token: string; user: { handle: string | null } }>(
      'POST',
      '/v1/auth/verify',
      null,
      {
        transaction: this.sign(challenge.transaction, challenge.networkPassphrase),
      },
    );
    this.token = session.token;
    this.bot.token = session.token;
    updateBot(this.bot.secret, { token: session.token });
    return session.user;
  }

  get<T>(path: string) {
    return call<T>('GET', path, this.token);
  }
  post<T>(path: string, body?: unknown) {
    return call<T>('POST', path, this.token, body);
  }
  put<T>(path: string, body?: unknown) {
    return call<T>('PUT', path, this.token, body);
  }
  patch<T>(path: string, body?: unknown) {
    return call<T>('PATCH', path, this.token, body);
  }
  upload<T>(method: string, path: string, form: () => FormData) {
    return call<T>(method, path, this.token, undefined, form);
  }

  async tx(prepared: Prepared) {
    return this.post<{ hash: string }>('/v1/tx', {
      xdr: this.sign(prepared.xdr, prepared.networkPassphrase),
    });
  }

  /** Test USDC for `usd` worth of entries (trustline + faucet when short). */
  async fund(usd: number) {
    const balance = await this.get<{ usdc: string }>('/v1/me/balance');
    if (BigInt(balance.usdc) >= BigInt(usd) * 10_000_000n) return;
    const trust = await this.post<{ xdr: string | null; networkPassphrase?: string }>(
      '/v1/faucet/trustline',
    );
    if (trust.xdr)
      await this.tx({ xdr: trust.xdr, networkPassphrase: trust.networkPassphrase ?? '' });
    await this.post('/v1/faucet');
  }

  entries(tournamentId: string) {
    return this.get<{ items: EntryDto[] }>(`/v1/tournaments/${tournamentId}/entries/me`).then(
      (r) => r.items,
    );
  }

  /** Buys `count` entries; a failed submit still counts when the chain has them. */
  async enter(tournamentId: string, count: number) {
    const before = (await this.entries(tournamentId)).length;
    let failure: unknown = null;
    try {
      const prepared = await this.post<Prepared>(`/v1/tournaments/${tournamentId}/enter`, {
        count,
      });
      await this.tx(prepared);
    } catch (err) {
      failure = err;
    }
    const after = await this.post<{ items: EntryDto[] }>(
      `/v1/tournaments/${tournamentId}/entries/sync`,
    );
    if (after.items.length >= before + count) return;
    throw failure ?? new Error(`entry not confirmed for @${this.bot.handle}`);
  }
}
