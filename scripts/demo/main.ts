/**
 * Demo ghosts: made-up artists (scripts/demo/roster.ts) who sign in, buy
 * entries, upload generated works and vote through the public API, on
 * CHAIN=fake and on the Stellar testnet alike.
 *
 *   npm run demo -- profiles                        create the ghosts, set name, bio and avatar
 *   npm run demo -- populate [key ...]              run the populate plan (all keys by default)
 *   npm run demo -- fill <id> [--leave 1]           ghosts enter until <leave> slots remain
 *   npm run demo -- submit <id> [--share 1] [--replace]
 *   npm run demo -- vote <id> [--share 1] [--favor handle]
 *   npm run demo -- ghosts                          list the ghosts and their addresses
 *
 * populate needs an admin account (it creates tournaments and moves stages):
 * UND3R_ADMIN_SECRET=S... (an address listed in the API's ADMIN_ADDRESSES).
 * Options: --api http://localhost:4320 (or UND3R_API_URL), --concurrency 6. Keys and tokens:
 * .data/demo-bots.json, or UND3R_DEMO_STORE for another API.
 * Photos come from picsum.photos and clips need ffmpeg on PATH.
 */
import { readFileSync } from 'node:fs';
import { Keypair } from '@stellar/stellar-sdk';
import { maxEntriesPerUser } from '@und3r/core';
import {
  ApiError,
  call,
  loadState,
  Session,
  setApi,
  tournament,
  updateBot,
  updateState,
  type Bot,
  type TournamentDto,
} from '@/demo/api';
import { avatarSvg, png, seeded } from '@/demo/art';
import { bioOf, ROSTER, type Ghost } from '@/demo/roster';
import { makeWork } from '@/demo/works';

const args = process.argv.slice(2);
const flag = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const has = (name: string) => args.includes(`--${name}`);
setApi(flag('api', process.env.UND3R_API_URL ?? 'http://localhost:4320'));
const CONCURRENCY = Number(flag('concurrency', '6'));

/** A stable fraction in [0, 1) from any string. */
const fraction = (value: string) => seeded(value)();

async function pool<T>(
  items: T[],
  fn: (item: T, i: number) => Promise<void>,
  concurrency = CONCURRENCY,
) {
  let next = 0;
  let failures = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      try {
        await fn(items[i], i);
      } catch (err) {
        failures++;
        console.error(`  ✗ ${String((err as Error).message).slice(0, 300)}`);
      }
    }
  });
  await Promise.all(workers);
  return failures;
}

// --- ghosts ----------------------------------------------------------------------------------

interface Member {
  ghost: Ghost;
  index: number;
  bot: Bot;
}

/** The roster joined with its keys; creates keys for ghosts that have none yet. */
function members(): Member[] {
  updateState((state) => {
    for (const ghost of ROSTER)
      if (!state.bots.some((b) => b.handle === ghost.handle))
        state.bots.push({ secret: Keypair.random().secret(), handle: ghost.handle });
  });
  const bots = loadState().bots;
  return ROSTER.map((ghost, index) => ({
    ghost,
    index,
    bot: bots.find((b) => b.handle === ghost.handle)!,
  }));
}

const sessions = new Map<string, Session>();
async function session(m: Member): Promise<Session> {
  const cached = sessions.get(m.bot.secret);
  if (cached) return cached;
  const s = new Session(m.bot);
  const me = await s.signIn();
  if (!m.bot.profiled || !me.handle) await applyProfile(s, m, me.handle);
  sessions.set(m.bot.secret, s);
  return s;
}

async function applyProfile(s: Session, m: Member, handle: string | null) {
  const profile = { displayName: m.ghost.name, bio: bioOf(m.ghost, m.index) };
  if (!handle) {
    try {
      await s.patch('/v1/me', { handle: m.ghost.handle, ...profile });
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 409) throw err;
      await s.patch('/v1/me', { handle: `${m.ghost.handle.slice(0, 16)}_${m.index}`, ...profile });
    }
  } else await s.patch('/v1/me', profile);
  const avatar = await png(avatarSvg(m.ghost.handle));
  await s.upload('POST', '/v1/me/avatar', () => {
    const form = new FormData();
    form.set('file', new Blob([new Uint8Array(avatar)], { type: 'image/png' }), 'avatar.png');
    return form;
  });
  m.bot.profiled = true;
  updateBot(m.bot.secret, { profiled: true });
}

async function profiles() {
  const all = members();
  let done = 0;
  await pool(all, async (m) => {
    await session(m);
    if (++done % 10 === 0 || done === all.length)
      console.log(`  ${done}/${all.length} ghosts ready`);
  });
}

// --- tournaments ---------------------------------------------------------------------------

/** Ghosts in a deterministic order for `key`, those whose craft is `category` first. */
function lineup(all: Member[], key: string, category: string): Member[] {
  const order = (m: Member) => fraction(`${key}:${m.ghost.handle}`);
  return [...all].sort(
    (a, b) =>
      Number(b.ghost.skill === category) - Number(a.ghost.skill === category) ||
      order(a) - order(b),
  );
}

async function fillTo(t: TournamentDto, target: number, key: string) {
  const all = members();
  const max = maxEntriesPerUser(t.slots);
  let remaining = Math.min(target, t.slots) - t.entriesCount;
  if (remaining <= 0) return;
  console.log(
    `  filling #${t.id} "${t.title}" from ${t.entriesCount} to ${t.entriesCount + remaining}`,
  );
  let entered = 0;
  await pool(lineup(all, key, t.category.slug), async (m) => {
    if (remaining <= 0) return;
    const s = await session(m);
    const mine = (await s.entries(t.id)).length;
    const want = Math.min(
      max - mine,
      remaining,
      1 + Math.floor(fraction(`${key}:n:${m.ghost.handle}`) * Math.min(max, 4)),
    );
    if (want <= 0) return;
    remaining -= want;
    try {
      await s.fund(t.entryFeeUsd * want);
      await s.enter(t.id, want);
    } catch (err) {
      remaining += want;
      throw err;
    }
    entered += want;
    if (entered % 10 < want) console.log(`  ${entered} entered`);
  });
  if (remaining > 0) console.log(`  ! ${remaining} entries short (not enough ghosts)`);
}

/** Who holds which entries, through the admin view, or by asking every ghost. */
async function holdings(t: TournamentDto, admin: Session | null) {
  const all = members();
  const out = new Map<Member, { id: string; submitted: boolean }[]>();
  if (admin) {
    const byAddress = new Map(all.map((m) => [Keypair.fromSecret(m.bot.secret).publicKey(), m]));
    for (let offset = 0; ; offset += 200) {
      const page = await admin.get<{
        items: { id: string; submission: unknown; author: { address: string } }[];
      }>(`/v1/admin/tournaments/${t.id}/entries?offset=${offset}&limit=200`);
      for (const e of page.items) {
        const m = byAddress.get(e.author.address);
        if (!m) continue;
        out.set(m, [...(out.get(m) ?? []), { id: e.id, submitted: !!e.submission }]);
      }
      if (page.items.length < 200) break;
    }
    return out;
  }
  await pool(all, async (m) => {
    const s = await session(m);
    const items = await s.entries(t.id);
    if (items.length)
      out.set(
        m,
        items.map((e) => ({ id: e.id, submitted: !!e.submission })),
      );
  });
  return out;
}

async function submitWorks(
  t: TournamentDto,
  share: number,
  replace: boolean,
  admin: Session | null,
) {
  const held = await holdings(t, admin);
  const jobs = [...held].flatMap(([m, entries]) =>
    entries
      .filter((e) => (replace || !e.submitted) && fraction(`submit:${e.id}`) < share)
      .map((e) => ({ m, entryId: e.id })),
  );
  if (!jobs.length) return;
  console.log(`  uploading ${jobs.length} works to #${t.id} (${t.category.slug}, «${t.theme}»)`);
  let done = 0;
  await pool(jobs, async ({ m, entryId }) => {
    const s = await session(m);
    const work = await makeWork(t.category.slug, t.theme, `${t.id}-${entryId}`);
    await s.upload('PUT', `/v1/entries/${entryId}/submission`, () => {
      const form = new FormData();
      form.set('title', work.title);
      form.set('tags', JSON.stringify(work.tags));
      form.set('file', new Blob([new Uint8Array(work.file)], { type: work.mime }), work.filename);
      return form;
    });
    if (++done % 10 === 0 || done === jobs.length) console.log(`  ${done}/${jobs.length} uploaded`);
  });
}

interface Card {
  entryId: string;
  vote: string | null;
  author: { handle: string | null };
}
interface Ballot {
  cards: Card[];
  remaining: number;
}

/**
 * Every participant ghost votes on `share` of what it can see. Each work has a
 * hidden appeal, so the ranking has a shape; each voter has its own generosity.
 */
async function voteAll(t: TournamentDto, share: number, favor: string, admin: Session | null) {
  const held = await holdings(t, admin);
  let votes = 0;
  await pool([...held.keys()], async (m) => {
    const s = await session(m);
    let ballot = await s.get<Ballot>(`/v1/tournaments/${t.id}/ballot`);
    const generosity = 0.25 + fraction(`gen:${m.ghost.handle}`) * 0.4;
    // what this voter will get to see: its cards so far plus the works not dealt yet
    const target = Math.ceil(share * (ballot.cards.length + ballot.remaining));
    let cast = ballot.cards.filter((c) => c.vote).length;
    for (;;) {
      for (const card of ballot.cards.filter((c) => !c.vote)) {
        if (cast >= target) return;
        const appeal = fraction(`appeal:${card.entryId}`);
        const yes = card.author.handle === favor || Math.random() < generosity * 0.5 + appeal * 0.6;
        await s.put(`/v1/tournaments/${t.id}/votes/${card.entryId}`, { value: yes ? 'yes' : 'no' });
        votes++;
        cast++;
      }
      if (ballot.remaining <= 0 || cast >= target) return;
      ballot = await s.post<Ballot>(`/v1/tournaments/${t.id}/ballot/more`);
    }
  });
  console.log(`  ${votes} votes in #${t.id}`);
}

async function claimAll(t: TournamentDto, admin: Session | null) {
  const held = await holdings(t, admin);
  let claimed = 0;
  await pool([...held.keys()], async (m) => {
    const s = await session(m);
    let prepared;
    try {
      prepared = await s.post<{ xdr: string; networkPassphrase: string }>(
        `/v1/tournaments/${t.id}/claim`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status < 500) return; // nothing to claim
      throw err;
    }
    await s.tx(prepared);
    claimed++;
  });
  console.log(`  ${claimed} prizes claimed in #${t.id}`);
}

const ORDER = ['open', 'submission', 'voting', 'finalizing', 'finished'];
async function waitFor(id: string, status: string, minutes = 10): Promise<TournamentDto> {
  const deadline = Date.now() + minutes * 60_000;
  for (;;) {
    const t = await tournament(id);
    if (t.status === 'cancelled') throw new Error(`#${id} was cancelled`);
    if (ORDER.indexOf(t.status) >= ORDER.indexOf(status)) return t;
    if (Date.now() > deadline) throw new Error(`#${id} still ${t.status} after ${minutes} min`);
    await new Promise((r) => setTimeout(r, 4000));
  }
}

// --- the populate plan --------------------------------------------------------------------------

interface Target {
  key: string;
  category: string;
  /** Use the category's open tournament with the most entries instead of creating one. */
  find?: boolean;
  create?: {
    title: string;
    theme: string;
    description: string;
    slots: number;
    entryFeeUsd: number;
  };
  /** Entries to reach ('full' = every slot). */
  entries: number | 'full';
  /** Share of entries that upload a work. */
  submit: number;
  replace?: boolean;
  /** Where to leave it: a full tournament starts in `submission` on its own. */
  stage?: 'submission' | 'voting' | 'finished';
  /** Share of each ballot the ghosts vote on (voting and finished stages). */
  vote?: number;
}

const PLAN: Target[] = [
  // the 49/50 night-city drawing: keep the last slot for a real person, redraw the works
  { key: 'drawing', category: 'drawing', find: true, entries: 49, submit: 1, replace: true },
  { key: 'digital-art', category: 'digital-art', find: true, entries: 68, submit: 0.9 },
  { key: 'dance', category: 'dance', find: true, entries: 72, submit: 0.8 },
  { key: 'photography', category: 'photography', find: true, entries: 150, submit: 0.85 },
  {
    key: 'music-video',
    category: 'music-video',
    create: {
      title: 'Videoclip casero',
      theme: 'Tu canción favorita',
      description: 'Un videoclip de una canción que te guste, filmado con lo que tengas a mano.',
      slots: 100,
      entryFeeUsd: 10,
    },
    entries: 34,
    submit: 0.8,
  },
  {
    key: 'animation',
    category: 'animation',
    create: {
      title: 'Loop perfecto',
      theme: 'Un loop perfecto',
      description:
        'Una animación corta que empiece y termine en el mismo cuadro. Cualquier técnica.',
      slots: 50,
      entryFeeUsd: 1,
    },
    entries: 'full',
    submit: 0.6,
    stage: 'submission',
  },
  {
    key: 'painting',
    category: 'painting',
    create: {
      title: 'Retratos',
      theme: 'Retrato de alguien que quiero',
      description:
        'Pinta a alguien importante para ti: familia, amistades, tu perro. Óleo, acuarela o lo que uses.',
      slots: 50,
      entryFeeUsd: 1,
    },
    entries: 'full',
    submit: 0.92,
    stage: 'voting',
    vote: 0.7,
  },
  {
    key: '3d',
    category: '3d',
    create: {
      title: 'Objetos imposibles',
      theme: 'Objetos imposibles',
      description:
        'Un render de objetos que no podrían existir. Luz de estudio, colores brillantes.',
      slots: 50,
      entryFeeUsd: 1,
    },
    entries: 'full',
    submit: 0.96,
    stage: 'finished',
    vote: 1,
  },
];

async function adminSession(): Promise<Session> {
  const secret = flag('admin-secret', process.env.UND3R_ADMIN_SECRET ?? '');
  if (!secret) throw new Error('populate needs UND3R_ADMIN_SECRET (an admin account secret)');
  const s = new Session({ secret, handle: 'admin' });
  await s.signIn();
  const me = await s.get<{ role: string }>('/v1/me');
  if (me.role !== 'admin') throw new Error('UND3R_ADMIN_SECRET is not an admin account');
  return s;
}

async function resolve(target: Target, admin: Session): Promise<TournamentDto> {
  if (target.find) {
    const list = await call<{ items: TournamentDto[] }>(
      'GET',
      `/v1/tournaments?status=open&category=${target.category}`,
      null,
    );
    const best = list.items.sort((a, b) => b.entriesCount - a.entriesCount)[0];
    if (best) return best;
    if (!target.create) throw new Error(`no open ${target.category} tournament`);
  }
  const known = loadState().tournaments?.[target.key];
  if (known) {
    const t = await tournament(known).catch(() => null);
    if (t && t.status !== 'cancelled') return t;
  }
  const categories = await call<{ items: { id: string; slug: string }[] }>(
    'GET',
    '/v1/categories',
    null,
  );
  const category = categories.items.find((c) => c.slug === target.category);
  if (!category) throw new Error(`no category ${target.category}`);
  const created = await admin.post<TournamentDto>('/v1/admin/tournaments', {
    categoryId: category.id,
    ...target.create,
  });
  updateState((state) => (state.tournaments = { ...state.tournaments, [target.key]: created.id }));
  console.log(`  created #${created.id} "${created.title}"`);
  return tournament(created.id);
}

async function populate(keys: string[]) {
  const admin = await adminSession();
  console.log('ghosts: profiles');
  await profiles();
  for (const target of PLAN.filter((p) => !keys.length || keys.includes(p.key))) {
    console.log(`\n[${target.key}]`);
    let t = await resolve(target, admin);
    if (t.status === 'open') {
      await fillTo(t, target.entries === 'full' ? t.slots : target.entries, target.key);
      t = await tournament(t.id);
    }
    if (target.entries === 'full') t = await waitFor(t.id, 'submission');
    if (t.status === 'open' || t.status === 'submission')
      await submitWorks(t, target.submit, !!target.replace, admin);
    if (!target.stage || target.stage === 'submission') continue;
    if (t.status === 'submission') {
      await admin.post(`/v1/admin/tournaments/${t.id}/phase`, { to: 'voting' });
      t = await waitFor(t.id, 'voting');
    }
    if (t.status === 'voting') await voteAll(t, target.vote ?? 1, '', admin);
    if (target.stage === 'finished') {
      if (t.status === 'voting')
        await admin.post(`/v1/admin/tournaments/${t.id}/phase`, { to: 'finished' });
      t = await waitFor(t.id, 'finished', 15);
      await claimAll(t, admin);
    }
  }
}

// --- CLI ----------------------------------------------------------------------------------------------

// positional arguments: everything but --flags and their values (--replace takes none)
const positional = args.filter(
  (a, i) => !a.startsWith('--') && !(args[i - 1]?.startsWith('--') && args[i - 1] !== '--replace'),
);
const [command, id, ...rest] = positional;
const optionalAdmin = async () =>
  process.env.UND3R_ADMIN_SECRET || has('admin-secret') ? adminSession() : null;
switch (command) {
  case 'profiles':
    await profiles();
    break;
  case 'populate':
    await populate([id, ...rest].filter(Boolean));
    break;
  case 'fill': {
    const t = await tournament(id);
    if (t.status !== 'open') throw new Error(`tournament ${id} is ${t.status}`);
    await fillTo(t, t.slots - Number(flag('leave', '1')), `fill-${id}`);
    break;
  }
  case 'submit':
    await submitWorks(
      await tournament(id),
      Number(flag('share', '1')),
      has('replace'),
      await optionalAdmin(),
    );
    break;
  case 'vote':
    await voteAll(
      await tournament(id),
      Number(flag('share', '1')),
      flag('favor', ''),
      await optionalAdmin(),
    );
    break;
  case 'ghosts':
    for (const m of members())
      console.log(
        `${m.ghost.handle.padEnd(18)} ${m.ghost.name.padEnd(20)} ${Keypair.fromSecret(m.bot.secret).publicKey()}`,
      );
    break;
  default:
    console.log(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]);
}
