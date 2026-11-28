import {
  categorySchema,
  TOURNAMENT_SORTS,
  tournamentListSchema,
  tournamentSchema,
  userListSchema,
  type Tournament,
} from '@und3r/core';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  call,
  createCategory,
  createTournament,
  enter,
  enterOnChain,
  fails,
  HOUR,
  ok,
  setup,
  signInMany,
  type TestContext,
} from '@test/helpers';

let ctx: TestContext;
afterEach(async () => ctx?.close());

const MINUTE = 60_000;

describe('tournament search, sorts and category counts', () => {
  it('searches, sorts every way and counts open tournaments per category', async () => {
    ctx = await setup();
    const start = ctx.clock.now().getTime();
    const drawing = await createCategory(ctx, {
      slug: 'drawing',
      name: 'Dibujo',
      mediaType: 'image',
    });
    const photo = await createCategory(ctx, {
      slug: 'photo',
      name: 'Fotografía',
      mediaType: 'image',
    });
    const dance = await createCategory(ctx, { slug: 'dance', name: 'Danza', mediaType: 'video' });
    const users = await signInMany(ctx.app, 10);

    const letterOf = new Map<string, string>();
    const make = async (
      letter: string,
      input: Record<string, unknown> & { categoryId: string },
    ) => {
      ctx.clock.advance(MINUTE);
      const t = await createTournament(ctx, input);
      letterOf.set(t.id, letter);
      return t;
    };
    const admin = (method: 'POST' | 'PATCH', path: string, body?: object) =>
      ok(tournamentSchema, call(ctx.app, method, path, { token: ctx.admin.token, body }));

    // Open: A 1/50 ($10), B 10/100 ($1), C 0/50 ($1, registration deadline), G 2/100 ($25).
    const a = await make('A', {
      categoryId: drawing.id,
      title: 'Retrato en óleo',
      theme: 'La profundidad del amor',
      slots: 50,
      entryFeeUsd: 10,
    });
    await enter(ctx.app, users[0], a.id);
    const b = await make('B', {
      categoryId: drawing.id,
      title: 'Bocetos rápidos',
      theme: 'Ciudad de noche',
      slots: 100,
      entryFeeUsd: 1,
    });
    for (const user of users) await enter(ctx.app, user, b.id);
    await make('C', {
      categoryId: photo.id,
      title: 'Luz natural',
      theme: 'Amanecer',
      slots: 50,
      entryFeeUsd: 1,
      registrationDeadline: new Date(start + 48 * HOUR).toISOString(),
    });
    const g = await make('G', {
      categoryId: photo.id,
      title: '100% tinta',
      theme: 'Blanco y negro',
      slots: 100,
      entryFeeUsd: 25,
    });
    await enter(ctx.app, users[0], g.id);
    await enter(ctx.app, users[1], g.id);
    // D: submission (closed early with 200 of 250, the minimum), ends in 10 hours.
    const d = await make('D', {
      categoryId: drawing.id,
      title: 'Gran Canción',
      theme: 'El mar',
      slots: 250,
      entryFeeUsd: 25,
    });
    await enter(ctx.app, users[0], d.id);
    await enter(ctx.app, users[1], d.id);
    await enterOnChain(ctx, d.id, 198);
    await admin('POST', `/v1/admin/tournaments/${d.id}/phase`, { to: 'submission' });
    await admin('PATCH', `/v1/admin/tournaments/${d.id}/schedule`, {
      endsAt: new Date(start + 10 * HOUR).toISOString(),
    });
    // E: voting (40 of 50), ends in 5 hours.
    const e = await make('E', {
      categoryId: photo.id,
      title: 'Murales',
      theme: 'Paredes',
      slots: 50,
      entryFeeUsd: 50,
    });
    await enter(ctx.app, users[0], e.id);
    await enterOnChain(ctx, e.id, 39);
    await admin('POST', `/v1/admin/tournaments/${e.id}/phase`, { to: 'voting' });
    await admin('PATCH', `/v1/admin/tournaments/${e.id}/schedule`, {
      endsAt: new Date(start + 5 * HOUR).toISOString(),
    });
    // F: cancelled (1,000 × $100).
    const f = await make('F', {
      categoryId: dance.id,
      title: 'Coreografía',
      theme: 'Ritmo',
      slots: 1000,
      entryFeeUsd: 100,
    });
    await admin('POST', `/v1/admin/tournaments/${f.id}/cancel`);

    const list = async (query: string) => {
      const res = await ok(tournamentListSchema, call(ctx.app, 'GET', `/v1/tournaments${query}`));
      return res.items.map((t: Tournament) => letterOf.get(t.id));
    };

    // --- sorts -------------------------------------------------------------------------
    const expected: Record<(typeof TOURNAMENT_SORTS)[number], string[]> = {
      // Open by fill ratio (A and G tie at 2%: newest first), then the rest newest first.
      featured: ['B', 'G', 'A', 'C', 'F', 'E', 'D'],
      // Open by fill ratio, ties by fewest slots left (A: 49, G: 98).
      filling: ['B', 'A', 'G', 'C', 'F', 'E', 'D'],
      // Live by stage end, then open (registration deadline first), then the rest.
      ending: ['E', 'D', 'C', 'B', 'G', 'A', 'F'],
      // Prize field × fee: F 100,000 · D 5,000 · G 2,500 · E 2,000 · A 500 · B 100 · C 50.
      pool: ['F', 'D', 'G', 'E', 'A', 'B', 'C'],
      fee_low: ['C', 'B', 'A', 'D', 'G', 'E', 'F'],
      fee_high: ['F', 'E', 'D', 'G', 'A', 'C', 'B'],
      new: ['F', 'E', 'D', 'G', 'C', 'B', 'A'],
    };
    for (const sort of TOURNAMENT_SORTS) {
      expect(await list(`?sort=${sort}`), sort).toEqual(expected[sort]);
    }
    expect(await list('')).toEqual(expected.featured);
    expect(await list('?sort=pool&status=open')).toEqual(['G', 'A', 'B', 'C']);
    expect(await list('?sort=ending&status=live')).toEqual(['E', 'D']);
    await fails(call(ctx.app, 'GET', '/v1/tournaments?sort=random'), 400, 'invalid_request');

    // --- search ------------------------------------------------------------------------
    const q = (text: string, extra = '') => list(`?q=${encodeURIComponent(text)}${extra}`);
    expect(await q('OLEO')).toEqual(['A']);
    expect(await q('Óleo')).toEqual(['A']);
    for (const text of ['cancion', 'CANCIÓN', 'gran canc']) expect(await q(text)).toEqual(['D']);
    expect(await q('noche')).toEqual(['B']);
    // The category's name, accents ignored.
    expect(await q('fotografia')).toEqual(['G', 'C', 'E']);
    expect(await q('FOTOGRAFÍA', '&sort=new')).toEqual(['E', 'G', 'C']);
    expect(await q('fotografia', '&status=open')).toEqual(['G', 'C']);
    expect(await q('dibujo', '&sort=fee_low')).toEqual(['B', 'A', 'D']);
    // LIKE wildcards in the input are literal.
    expect(await q('100%')).toEqual(['G']);
    expect(await q('%')).toEqual(['G']);
    expect(await q('_')).toEqual([]);
    expect(await q('  amor  ')).toEqual(['A']);
    expect(await q('nothing like it')).toEqual([]);
    expect(await q('')).toEqual(expected.featured);
    await fails(
      call(ctx.app, 'GET', `/v1/tournaments?q=${'x'.repeat(61)}`),
      400,
      'invalid_request',
    );

    // --- open tournaments per category ----------------------------------------------------
    const cats = await ok(
      z.object({ items: z.array(categorySchema) }),
      call(ctx.app, 'GET', '/v1/categories'),
    );
    // Created at the same instant: listed by slug.
    expect(cats.items.map((c) => [c.slug, c.openCount])).toEqual([
      ['dance', 0],
      ['drawing', 2],
      ['photo', 2],
    ]);
    const shown = await ok(tournamentListSchema, call(ctx.app, 'GET', '/v1/tournaments?sort=new'));
    const categoryOf = new Map(shown.items.map((t) => [letterOf.get(t.id), t.category]));
    expect(categoryOf.get('A')).toMatchObject({ slug: 'drawing', openCount: 2 });
    expect(categoryOf.get('F')).toMatchObject({ slug: 'dance', openCount: 0 });
  });
});

describe('people search', () => {
  it('finds users with a handle by handle or name, prefix matches first', async () => {
    ctx = await setup();
    const people: [string | null, string | null][] = [
      ['banana', null],
      ['xavier', 'Ana Lía'],
      ['ana_paint', 'Ana Pérez'],
      ['juan', 'Juana Ánade'],
      ['pedro', 'Pedro'],
      [null, 'Anabel'],
    ];
    const users = await signInMany(ctx.app, people.length);
    for (const [i, [handle, displayName]] of people.entries()) {
      if (!handle && !displayName) continue;
      await call(ctx.app, 'PATCH', '/v1/me', {
        token: users[i].token,
        body: { ...(handle ? { handle } : {}), ...(displayName ? { displayName } : {}) },
      });
    }
    const search = async (text: string) => {
      const res = await ok(
        userListSchema,
        call(ctx.app, 'GET', `/v1/users?q=${encodeURIComponent(text)}`),
      );
      return res.items.map((u) => u.handle);
    };

    // Prefixes (handle, name, a word of the name) by handle, then the other matches.
    expect(await search('ANA')).toEqual(['ana_paint', 'juan', 'xavier', 'banana']);
    expect(await search('perez')).toEqual(['ana_paint']);
    expect(await search('Ánade')).toEqual(['juan']);
    expect(await search('@ana_')).toEqual(['ana_paint']);
    expect(await search('lia')).toEqual(['xavier']);
    // Only users with a handle are listed.
    expect(await search('anabel')).toEqual([]);
    expect(await search('%')).toEqual([]);
    expect(await search('@')).toEqual([]);
    const first = await ok(userListSchema, call(ctx.app, 'GET', '/v1/users?q=pedro'));
    expect(first.items[0]).toMatchObject({ handle: 'pedro', displayName: 'Pedro' });
    expect(first.items[0].address).toBe(users[4].address);

    // At most eight.
    const many = await signInMany(ctx.app, 10);
    for (const [i, user] of many.entries()) {
      await call(ctx.app, 'PATCH', '/v1/me', { token: user.token, body: { handle: `zz_${i}` } });
    }
    expect(await search('zz')).toEqual([
      'zz_0',
      'zz_1',
      'zz_2',
      'zz_3',
      'zz_4',
      'zz_5',
      'zz_6',
      'zz_7',
    ]);

    await fails(call(ctx.app, 'GET', '/v1/users'), 400, 'invalid_request');
    await fails(call(ctx.app, 'GET', '/v1/users?q='), 400, 'invalid_request');
    await fails(call(ctx.app, 'GET', `/v1/users?q=${'a'.repeat(41)}`), 400, 'invalid_request');
  });
});
