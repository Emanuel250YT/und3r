import { Keypair } from '@stellar/stellar-sdk';
import {
  adminEntryListSchema,
  adminEntrySchema,
  balanceSchema,
  claimListSchema,
  entrySchema,
  poolSplit,
  preparedTxSchema,
  submittedTxSchema,
  tournamentDetailSchema,
  tournamentSchema,
} from '@und3r/core';
import { afterEach, describe, expect, it } from 'vitest';
import { chainError } from '@/lib/errors';
import {
  call,
  createCategory,
  createTournament,
  enter,
  enterOnChain,
  fails,
  HOUR,
  ok,
  png,
  setup,
  signAndSubmit,
  signIn,
  signInMany,
  upload,
  type TestContext,
} from '@test/helpers';

let ctx: TestContext;
afterEach(async () => ctx?.close());

describe('admin permissions', () => {
  it('refuses every admin route to signed-out callers and regular users', async () => {
    ctx = await setup();
    const user = await signIn(ctx.app);
    const routes: [string, string][] = [
      ['POST', '/v1/admin/categories'],
      ['POST', '/v1/admin/tournaments'],
      ['POST', '/v1/admin/tournaments/1/advance'],
      ['POST', '/v1/admin/tournaments/1/phase'],
      ['PATCH', '/v1/admin/tournaments/1/schedule'],
      ['POST', '/v1/admin/tournaments/1/cancel'],
      ['GET', '/v1/admin/tournaments/1/entries'],
      ['POST', '/v1/admin/entries/x/disqualify'],
      ['POST', '/v1/admin/entries/x/reinstate'],
      ['GET', '/v1/admin/templates'],
      ['POST', '/v1/admin/templates'],
      ['PATCH', '/v1/admin/templates/x'],
    ];
    for (const [method, url] of routes) {
      await fails(call(ctx.app, method as 'GET', url, { body: {} }), 401, 'unauthorized');
      await fails(
        call(ctx.app, method as 'GET', url, { token: user.token, body: {} }),
        403,
        'forbidden',
      );
    }
  });

  it('creates categories and tournaments (on-chain first)', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, {
      slug: 'painting',
      mediaType: 'image',
      name: 'Pintura',
      accent: 'rose',
    });
    expect(category).toMatchObject({ slug: 'painting', name: 'Pintura', accent: 'rose' });
    await fails(
      call(ctx.app, 'POST', '/v1/admin/categories', {
        token: ctx.admin.token,
        body: { slug: 'painting', name: 'Again', mediaType: 'image', accent: 'rose' },
      }),
      409,
      'conflict',
    );
    const t = await createTournament(ctx, {
      categoryId: category.id,
      slots: 1000,
      entryFeeUsd: 50,
      description: 'Óleo o acrílico',
    });
    expect(t).toMatchObject({ origin: 'admin', status: 'open', maxPerUser: 10, entriesCount: 0 });
    const onChain = await ctx.chain.getTournament(BigInt(t.id));
    expect(onChain).toMatchObject({ slots: 1000, entryFee: 500_000_000n, status: 'open' });

    const bad = (body: object) =>
      call(ctx.app, 'POST', '/v1/admin/tournaments', {
        token: ctx.admin.token,
        body: {
          categoryId: category.id,
          title: 't',
          theme: 't',
          slots: 50,
          entryFeeUsd: 1,
          ...body,
        },
      });
    await fails(bad({ slots: 60 }), 400, 'invalid_request');
    await fails(bad({ entryFeeUsd: 5 }), 400, 'invalid_request');
    await fails(bad({ categoryId: 'nope' }), 400, 'invalid_request');
    await fails(
      bad({ registrationDeadline: new Date(ctx.clock.now().getTime() - 1000).toISOString() }),
      400,
      'invalid_request',
    );
  });

  it('skips tournament ids the contract already knows (a database reset)', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'reset', mediaType: 'image' });
    for (let id = 1n; id <= 11n; id++) {
      await ctx.chain.createTournament({ id, slots: 50, entryFee: 10_000_000n, deadline: 0n });
    }
    const first = await createTournament(ctx, { categoryId: category.id });
    expect(first.id).toBe('12');
    const second = await createTournament(ctx, { categoryId: category.id });
    expect(second.id).toBe('13');
  });

  it('does not keep an open tournament the chain refused', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'xx', mediaType: 'image' });
    const original = ctx.chain.createTournament.bind(ctx.chain);
    ctx.chain.createTournament = async () => {
      throw chainError('rpc down');
    };
    const res = await call(ctx.app, 'POST', '/v1/admin/tournaments', {
      token: ctx.admin.token,
      body: { categoryId: category.id, title: 't', theme: 't', slots: 50, entryFeeUsd: 1 },
    });
    expect(res.statusCode).toBe(502);
    ctx.chain.createTournament = original;
    const list = await call(ctx.app, 'GET', '/v1/tournaments');
    expect(list.json().items).toHaveLength(0);
  });

  it('advances phases, moderates entries and cancels with refunds', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'art', mediaType: 'image' });
    const t = await createTournament(ctx, { categoryId: category.id, slots: 50 });
    const advance = () =>
      call(ctx.app, 'POST', `/v1/admin/tournaments/${t.id}/advance`, { token: ctx.admin.token });
    // Nobody entered: registration cannot close (the admin cancels instead).
    await fails(advance(), 409, 'conflict');

    const users = await signInMany(ctx.app, 50);
    const entryIds: string[] = [];
    for (const user of users) entryIds.push((await enter(ctx.app, user, t.id))[0].id);
    for (const [i, user] of users.slice(0, 3).entries()) {
      await ok(
        entrySchema,
        upload(
          ctx.app,
          'PUT',
          `/v1/entries/${entryIds[i]}/submission`,
          user.token,
          { title: `w${i}` },
          { data: await png() },
        ),
      );
    }

    const listed = await ok(
      adminEntryListSchema,
      call(ctx.app, 'GET', `/v1/admin/tournaments/${t.id}/entries?limit=10`, {
        token: ctx.admin.token,
      }),
    );
    expect(listed.items).toHaveLength(10);
    const dq = await ok(
      adminEntrySchema,
      call(ctx.app, 'POST', `/v1/admin/entries/${entryIds[0]}/disqualify`, {
        token: ctx.admin.token,
        body: { reason: 'Not original' },
      }),
    );
    expect(dq).toMatchObject({ disqualified: true, disqualifiedReason: 'Not original' });
    expect(dq.author.address).toBe(users[0].address);
    const back = await ok(
      adminEntrySchema,
      call(ctx.app, 'POST', `/v1/admin/entries/${entryIds[0]}/reinstate`, {
        token: ctx.admin.token,
      }),
    );
    expect(back).toMatchObject({ disqualified: false, disqualifiedReason: null });

    expect((await ok(tournamentSchema, advance())).status).toBe('voting');
    // Voting → finalizing → settled in one go.
    const finished = await ok(tournamentSchema, advance());
    expect(finished.status).toBe('finished');
    await fails(advance(), 409, 'phase_closed');
    await fails(
      call(ctx.app, 'POST', `/v1/admin/tournaments/${t.id}/cancel`, { token: ctx.admin.token }),
      409,
      'phase_closed',
    );
    await fails(
      call(ctx.app, 'POST', `/v1/admin/entries/${entryIds[1]}/disqualify`, {
        token: ctx.admin.token,
        body: { reason: 'late' },
      }),
      409,
      'phase_closed',
    );

    // A second tournament: cancelled by the admin while open; entrants get refunds.
    const other = await createTournament(ctx, {
      categoryId: category.id,
      slots: 100,
      entryFeeUsd: 10,
    });
    await enter(ctx.app, users[0], other.id);
    await enter(ctx.app, users[1], other.id);
    const cancelled = await ok(
      tournamentSchema,
      call(ctx.app, 'POST', `/v1/admin/tournaments/${other.id}/cancel`, { token: ctx.admin.token }),
    );
    expect(cancelled.status).toBe('cancelled');
    expect((await ctx.chain.getTournament(BigInt(other.id)))?.status).toBe('cancelled');
    const claims = await ok(claimListSchema, call(ctx.app, 'GET', '/v1/me/claims', users[1]));
    expect(claims.items).toContainEqual(
      expect.objectContaining({ tournamentId: other.id, kind: 'refund', amount: '100000000' }),
    );
    const prepared = await ok(
      preparedTxSchema,
      call(ctx.app, 'POST', `/v1/tournaments/${other.id}/claim`, { token: users[1].token }),
    );
    await ok(submittedTxSchema, signAndSubmit(ctx.app, users[1], prepared));
    const d = await ok(
      tournamentDetailSchema,
      call(ctx.app, 'GET', `/v1/tournaments/${other.id}`, { token: users[1].token }),
    );
    expect(d.me?.claim).toMatchObject({ kind: 'refund', status: 'claimed' });
  });
});

describe('registration deadline', () => {
  it('starts at its deadline with the minimum: registration closes on the entries taken', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'art', mediaType: 'image' });
    const deadline = new Date(ctx.clock.now().getTime() + 2 * HOUR);
    const t = await createTournament(ctx, {
      categoryId: category.id,
      slots: 50,
      entryFeeUsd: 10,
      registrationDeadline: deadline.toISOString(),
    });
    expect(t.minEntries).toBe(40);
    const users = await signInMany(ctx.app, 3);
    for (const user of users) await enter(ctx.app, user, t.id);
    // 37 more paid on-chain without syncing: 40 of 50 counted by the contract.
    await enterOnChain(ctx, t.id, 37);

    const view = async () =>
      (await ok(tournamentDetailSchema, call(ctx.app, 'GET', `/v1/tournaments/${t.id}`)))
        .tournament;
    await ctx.app.services.lifecycle.tick();
    expect((await view()).status).toBe('open');
    ctx.clock.advance(2 * HOUR);
    await ctx.app.services.lifecycle.tick();

    const started = await view();
    expect(started).toMatchObject({ status: 'submission', entriesCount: 40 });
    expect(started.filledAt).not.toBeNull();
    expect(started.prizePool).toBe(poolSplit(40, 10).prizePool.toString());
    expect(await ctx.chain.getTournament(BigInt(t.id))).toMatchObject({
      status: 'full',
      entries: 40,
    });
  });

  it('cancels a tournament short of the minimum at its deadline; entries are refunded', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'art', mediaType: 'image' });
    const deadline = new Date(ctx.clock.now().getTime() + 2 * HOUR);
    const t = await createTournament(ctx, {
      categoryId: category.id,
      slots: 100,
      entryFeeUsd: 10,
      registrationDeadline: deadline.toISOString(),
    });
    expect(t.registrationDeadline).toBe(deadline.toISOString());
    expect(t.minEntries).toBe(80);
    const [a, b] = await signInMany(ctx.app, 2);
    await enter(ctx.app, a, t.id);
    await enter(ctx.app, b, t.id);
    // 79 of 100: one short of the minimum.
    await enterOnChain(ctx, t.id, 77);

    await ctx.app.services.lifecycle.tick();
    ctx.clock.advance(2 * HOUR);
    // Too late to enter.
    await fails(
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/enter`, {
        token: (await signIn(ctx.app)).token,
        body: { count: 1 },
      }),
      409,
      'phase_closed',
    );
    await ctx.app.services.lifecycle.tick();
    const d = await ok(tournamentDetailSchema, call(ctx.app, 'GET', `/v1/tournaments/${t.id}`));
    expect(d.tournament.status).toBe('cancelled');

    const before = await ok(balanceSchema, call(ctx.app, 'GET', '/v1/me/balance', a));
    const prepared = await ok(
      preparedTxSchema,
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/claim`, { token: a.token }),
    );
    await ok(submittedTxSchema, signAndSubmit(ctx.app, a, prepared));
    const after = await ok(balanceSchema, call(ctx.app, 'GET', '/v1/me/balance', a));
    expect(BigInt(after.usdc) - BigInt(before.usdc)).toBe(100_000_000n);
    // Not an entrant: nothing to refund.
    await fails(
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/claim`, {
        token: (await signIn(ctx.app, Keypair.random())).token,
      }),
      404,
      'not_found',
    );
  });
});
