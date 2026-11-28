import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  appConfigSchema,
  balanceSchema,
  categorySchema,
  entrySchema,
  meSchema,
  profileSchema,
  submittedTxSchema,
  tournamentDetailSchema,
  tournamentListSchema,
} from '@und3r/core';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  call,
  createCategory,
  createTournament,
  enter,
  fails,
  ok,
  png,
  setup,
  signIn,
  signInMany,
  upload,
  type TestContext,
} from '@test/helpers';

let ctx: TestContext;
afterEach(async () => ctx?.close());

describe('public routes', () => {
  it('answers health, config and categories', async () => {
    ctx = await setup();
    expect((await call(ctx.app, 'GET', '/v1/health')).json()).toEqual({ ok: true });
    const config = await ok(appConfigSchema, call(ctx.app, 'GET', '/v1/config'));
    expect(config).toMatchObject({ network: 'testnet', faucet: true });
    expect(config.contractId).toMatch(/^C[A-Z2-7]{55}$/);
    expect(config.rules.slotSizes).toContain(10000);
    await createCategory(ctx, {
      slug: 'drawing',
      name: 'Dibujo',
      mediaType: 'image',
      accent: 'peach',
    });
    const cats = await ok(
      z.object({ items: z.array(categorySchema) }),
      call(ctx.app, 'GET', '/v1/categories'),
    );
    expect(cats.items).toEqual([expect.objectContaining({ slug: 'drawing', name: 'Dibujo' })]);
    await fails(call(ctx.app, 'GET', '/v1/nope'), 404, 'not_found');
    await fails(call(ctx.app, 'GET', '/v1/tournaments/42'), 404, 'not_found');
    await fails(call(ctx.app, 'GET', '/v1/tournaments?status=weird'), 400, 'invalid_request');
  });

  it('lists tournaments: filters, open ones by fill ratio, mine', async () => {
    ctx = await setup();
    const drawing = await createCategory(ctx, { slug: 'drawing', mediaType: 'image' });
    const dance = await createCategory(ctx, { slug: 'dance', mediaType: 'video' });
    const a = await createTournament(ctx, { categoryId: drawing.id, slots: 50 });
    const b = await createTournament(ctx, { categoryId: drawing.id, slots: 100, entryFeeUsd: 10 });
    const c = await createTournament(ctx, { categoryId: dance.id, slots: 50 });
    const users = await signInMany(ctx.app, 3);
    await enter(ctx.app, users[0], a.id);
    for (const u of users) await enter(ctx.app, u, b.id);
    const list = (query = '', token?: string) =>
      ok(tournamentListSchema, call(ctx.app, 'GET', `/v1/tournaments${query}`, { token }));

    // Open ones by fill ratio: b (3/100) before a (1/50), then the empty c.
    expect((await list()).items.map((t) => t.id)).toEqual([b.id, a.id, c.id]);
    expect((await list('?category=dance')).items.map((t) => t.id)).toEqual([c.id]);
    expect((await list(`?category=${drawing.id}&fee=10`)).items.map((t) => t.id)).toEqual([b.id]);
    expect((await list('?slots=50')).items.map((t) => t.id)).toEqual([a.id, c.id]);
    expect((await list('?status=finished')).items).toEqual([]);
    expect((await list('?mine=1', users[1].token)).items.map((t) => t.id)).toEqual([b.id]);
    await fails(call(ctx.app, 'GET', '/v1/tournaments?mine=1'), 401, 'unauthorized');

    const d = await ok(tournamentDetailSchema, call(ctx.app, 'GET', `/v1/tournaments/${a.id}`));
    expect(d.me).toBeNull();
    expect(d.podium).toEqual([]);
    expect(d.tournament.previews).toEqual([]);
    const outsider = await signIn(ctx.app);
    const d2 = await ok(
      tournamentDetailSchema,
      call(ctx.app, 'GET', `/v1/tournaments/${a.id}`, { token: outsider.token }),
    );
    expect(d2.me).toBeNull();
  });
});

describe('me and profiles', () => {
  it('updates the profile, refuses a taken handle and stores a 256 px avatar', async () => {
    ctx = await setup();
    const [alice, bob] = await signInMany(ctx.app, 2);
    const me = await ok(
      meSchema,
      call(ctx.app, 'PATCH', '/v1/me', {
        token: alice.token,
        body: { handle: 'Alice_1', displayName: 'Alice', bio: 'Dibujo a tinta' },
      }),
    );
    expect(me).toMatchObject({ handle: 'alice_1', displayName: 'Alice', bio: 'Dibujo a tinta' });
    await fails(
      call(ctx.app, 'PATCH', '/v1/me', { token: bob.token, body: { handle: 'alice_1' } }),
      409,
      'conflict',
    );
    await fails(
      call(ctx.app, 'PATCH', '/v1/me', { token: bob.token, body: { handle: 'a!' } }),
      400,
      'invalid_request',
    );

    const withAvatar = await ok(
      meSchema,
      upload(ctx.app, 'POST', '/v1/me/avatar', alice.token, {}, { data: await png(600, 400) }),
    );
    expect(withAvatar.avatarUrl).toMatch(/^\/media\/avatars\/.+\.webp$/);
    const file = readFileSync(
      join(ctx.dataDir, 'media', withAvatar.avatarUrl!.slice('/media/'.length)),
    );
    const meta = await sharp(file).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 256, 256]);
    await fails(
      upload(ctx.app, 'POST', '/v1/me/avatar', alice.token, {}, { data: Buffer.from('nope') }),
      400,
      'invalid_request',
    );

    const profile = await ok(profileSchema, call(ctx.app, 'GET', '/v1/users/alice_1'));
    expect(profile.user).toMatchObject({ handle: 'alice_1', avatarUrl: withAvatar.avatarUrl });
    const byAddress = await ok(profileSchema, call(ctx.app, 'GET', `/v1/users/${alice.address}`));
    expect(byAddress.user.id).toBe(alice.user.id);
    await fails(call(ctx.app, 'GET', '/v1/users/nobody'), 404, 'not_found');
  });

  it('computes stats, achievements and the gallery from finished tournaments', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'art', mediaType: 'image' });
    const t = await createTournament(ctx, { categoryId: category.id, slots: 50 });
    const users = await signInMany(ctx.app, 50);
    const entryOf = new Map<string, string>();
    for (const u of users) entryOf.set(u.address, (await enter(ctx.app, u, t.id))[0].id);
    const [star] = users;
    await call(ctx.app, 'PATCH', '/v1/me', { token: star.token, body: { handle: 'star' } });
    await ok(
      entrySchema,
      upload(
        ctx.app,
        'PUT',
        `/v1/entries/${entryOf.get(star.address)}/submission`,
        star.token,
        { title: 'Mejor obra' },
        { data: await png() },
      ),
    );

    // Before voting the work stays hidden.
    let profile = await ok(profileSchema, call(ctx.app, 'GET', '/v1/users/star'));
    expect(profile.gallery).toEqual([]);
    expect(profile.achievements.map((a) => a.id).sort()).toEqual([
      'first_entry',
      'first_submission',
    ]);

    const advance = () =>
      call(ctx.app, 'POST', `/v1/admin/tournaments/${t.id}/advance`, { token: ctx.admin.token });
    await advance();
    await advance();
    profile = await ok(profileSchema, call(ctx.app, 'GET', '/v1/users/star'));
    expect(profile.stats).toMatchObject({
      tournaments: 1,
      entries: 1,
      wins: 1,
      podiums: 1,
      votes: 0,
    });
    expect(BigInt(profile.stats.earnings)).toBe(450_000_000n);
    expect(profile.achievements.map((a) => a.id).sort()).toEqual(
      ['champion', 'first_entry', 'first_submission', 'podium', 'top_half', 'top_ten'].sort(),
    );
    expect(profile.gallery).toEqual([expect.objectContaining({ title: 'Mejor obra', rank: 1 })]);
  });
});

describe('wallet', () => {
  it('shows balances and runs the (fake) faucet', async () => {
    ctx = await setup();
    const user = await signIn(ctx.app);
    const before = await ok(balanceSchema, call(ctx.app, 'GET', '/v1/me/balance', user));
    expect(before).toMatchObject({
      address: user.address,
      accountExists: true,
      hasTrustline: true,
      usdc: '10000000000',
    });
    const trust = await call(ctx.app, 'POST', '/v1/faucet/trustline', { token: user.token });
    expect(trust.json()).toEqual({ xdr: null });
    await ok(submittedTxSchema, call(ctx.app, 'POST', '/v1/faucet', { token: user.token }));
    const after = await ok(balanceSchema, call(ctx.app, 'GET', '/v1/me/balance', user));
    expect(BigInt(after.usdc) - BigInt(before.usdc)).toBe(10_000_000_000n);
    await fails(call(ctx.app, 'POST', '/v1/faucet'), 401, 'unauthorized');
  });

  it('rate-limits the faucet per account', async () => {
    ctx = await setup({ env: { RATE_LIMIT_FAUCET_PER_HOUR: '2' } });
    const [a, b] = await signInMany(ctx.app, 2);
    await ok(submittedTxSchema, call(ctx.app, 'POST', '/v1/faucet', { token: a.token }));
    await ok(submittedTxSchema, call(ctx.app, 'POST', '/v1/faucet', { token: a.token }));
    await fails(call(ctx.app, 'POST', '/v1/faucet', { token: a.token }), 429, 'rate_limited');
    await ok(submittedTxSchema, call(ctx.app, 'POST', '/v1/faucet', { token: b.token }));
  });
});
