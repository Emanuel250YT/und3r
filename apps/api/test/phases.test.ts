import { TransactionBuilder } from '@stellar/stellar-sdk';
import {
  ballotSchema,
  balanceSchema,
  entryListSchema,
  entrySchema,
  poolSplit,
  preparedTxSchema,
  resultsPageSchema,
  submittedTxSchema,
  tournamentDetailSchema,
  tournamentSchema,
  type Tournament,
} from '@und3r/core';
import { afterEach, describe, expect, it } from 'vitest';
import { BELOW_MINIMUM, NOBODY_ENTERED } from '@/chain/gateway';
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
  signInMany,
  upload,
  type Signed,
  type TestContext,
} from '@test/helpers';

let ctx: TestContext;
afterEach(async () => ctx?.close());

const USDC = 10_000_000n;

const phase = (t: Tournament, to: string) =>
  call(ctx.app, 'POST', `/v1/admin/tournaments/${t.id}/phase`, {
    token: ctx.admin.token,
    body: { to },
  });

const schedule = (t: Tournament, endsAt: Date | string) =>
  call(ctx.app, 'PATCH', `/v1/admin/tournaments/${t.id}/schedule`, {
    token: ctx.admin.token,
    body: { endsAt: typeof endsAt === 'string' ? endsAt : endsAt.toISOString() },
  });

const advance = (t: Tournament) =>
  call(ctx.app, 'POST', `/v1/admin/tournaments/${t.id}/advance`, { token: ctx.admin.token });

const view = async (t: Tournament) =>
  (await ok(tournamentDetailSchema, call(ctx.app, 'GET', `/v1/tournaments/${t.id}`))).tournament;

async function submitWork(user: Signed, entryId: string, i: number) {
  await ok(
    entrySchema,
    upload(
      ctx.app,
      'PUT',
      `/v1/entries/${entryId}/submission`,
      user.token,
      { title: `Work ${i}` },
      { data: await png(32, 32, i), contentType: 'image/png' },
    ),
  );
}

/** Pays an entry on-chain without telling the API (an entrant whose sync never ran). */
async function enterWithoutSync(user: Signed, t: Tournament) {
  const fake = ctx.fake!;
  const prepared = await fake.prepareEnter({ user: user.address, id: BigInt(t.id), count: 1 });
  const tx = TransactionBuilder.fromXDR(prepared.xdr, prepared.networkPassphrase);
  tx.sign(user.keypair);
  await fake.submit(tx.toXdr(), user.address);
}

describe('closing registration early', () => {
  it('runs a tournament on the entries taken: pool, settlement and claims add up', async () => {
    ctx = await setup({ ballotBatchSize: 10 });
    const fake = ctx.fake!;
    const category = await createCategory(ctx, { slug: 'ink', mediaType: 'image' });
    const t = await createTournament(ctx, { categoryId: category.id, slots: 50, entryFeeUsd: 10 });
    // While open the card shows the full tournament's pool.
    expect(t.prizePool).toBe(poolSplit(50, 10).prizePool.toString());

    const users = await signInMany(ctx.app, 8);
    const entryOf = new Map<string, string>();
    for (const user of users.slice(0, 7)) {
      entryOf.set(user.address, (await enter(ctx.app, user, t.id))[0].id);
    }
    // 32 more paid on-chain but the API never synced them: they still count, for the start
    // minimum and for the pool.
    await enterOnChain(ctx, t.id, 32);
    expect((await view(t)).entriesCount).toBe(7);

    // 39 of 50: one short of the minimum, 40 (80% of the slots). It stays open.
    expect(t.minEntries).toBe(40);
    expect(await fails(phase(t, 'submission'), 409, 'below_minimum')).toMatch(
      /^39 of 50 entries: a tournament starts with at least 40 /,
    );
    await fails(advance(t), 409, 'below_minimum');
    await fails(phase(t, 'finished'), 409, 'below_minimum');
    expect((await view(t)).status).toBe('open');
    expect((await ctx.chain.getTournament(BigInt(t.id)))?.status).toBe('open');

    // The eighth user pays on-chain too (and never syncs either): 40, the minimum.
    await enterWithoutSync(users[7], t);
    const closed = await ok(tournamentSchema, phase(t, 'submission'));
    expect(closed).toMatchObject({ status: 'submission', entriesCount: 40 });
    expect(closed.filledAt).not.toBeNull();
    expect(closed.prizePool).toBe(poolSplit(40, 10).prizePool.toString());
    expect(BigInt(closed.prizePool)).toBe((40n * 10n * USDC * 9n) / 10n);
    expect((await ctx.chain.getTournament(BigInt(t.id)))?.status).toBe('full');
    await fails(
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/enter`, {
        token: users[0].token,
        body: { count: 1 },
      }),
      409,
      'phase_closed',
    );
    // A later sync of a synced entrant does not bring the count back down.
    await ok(
      entryListSchema,
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/entries/sync`, { token: users[1].token }),
    );
    expect((await view(t)).entriesCount).toBe(40);

    // Five of the seven synced entrants upload their work.
    const submitters = users.slice(0, 5);
    for (const [i, user] of submitters.entries()) {
      await submitWork(user, entryOf.get(user.address)!, i);
    }

    const voting = await ok(tournamentSchema, phase(t, 'voting'));
    expect(voting.status).toBe('voting');
    expect(voting.votingEndsAt).not.toBeNull();
    for (const user of users.slice(0, 7)) {
      const ballot = await ok(
        ballotSchema,
        call(ctx.app, 'GET', `/v1/tournaments/${t.id}/ballot`, { token: user.token }),
      );
      for (const card of ballot.cards) {
        await ok(
          ballotSchema,
          call(ctx.app, 'PUT', `/v1/tournaments/${t.id}/votes/${card.entryId}`, {
            token: user.token,
            body: { value: card.title === 'Work 0' ? 'yes' : 'no' },
          }),
        );
      }
    }

    const finished = await ok(tournamentSchema, phase(t, 'finished'));
    expect(finished.status).toBe('finished');
    const pool = poolSplit(40, 10).prizePool;
    expect(finished.prizePool).toBe(pool.toString());
    const onChain = await ctx.chain.getTournament(BigInt(t.id));
    expect(onChain).toMatchObject({ status: 'settled', entries: 40, prizePool: pool });
    expect(fake.treasuryBalance()).toBe(poolSplit(40, 10).platformFee);

    const results = await ok(
      resultsPageSchema,
      call(ctx.app, 'GET', `/v1/tournaments/${t.id}/results?limit=200`),
    );
    expect(results.total).toBe(5);
    expect(results.items[0].title).toBe('Work 0');
    expect(results.items.reduce((sum, r) => sum + BigInt(r.prize), 0n)).toBe(pool);

    // Every winner claims; the pool is paid out exactly.
    let paid = 0n;
    for (const r of results.items.filter((x) => BigInt(x.prize) > 0n)) {
      const user = users.find((u) => u.address === r.author.address)!;
      const before = await ok(balanceSchema, call(ctx.app, 'GET', '/v1/me/balance', user));
      const prepared = await ok(
        preparedTxSchema,
        call(ctx.app, 'POST', `/v1/tournaments/${t.id}/claim`, { token: user.token }),
      );
      await ok(submittedTxSchema, signAndSubmit(ctx.app, user, prepared));
      const after = await ok(balanceSchema, call(ctx.app, 'GET', '/v1/me/balance', user));
      expect(BigInt(after.usdc) - BigInt(before.usdc)).toBe(BigInt(r.prize));
      paid += BigInt(r.prize);
    }
    expect(paid).toBe(pool);
    expect(fake.poolBalance()).toBe(0n);
    expect((await ctx.chain.getTournament(BigInt(t.id)))?.claimed).toBe(pool);
  });

  it('refuses to close a tournament nobody entered', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'ink', mediaType: 'image' });
    const t = await createTournament(ctx, { categoryId: category.id });
    expect(await fails(phase(t, 'submission'), 409, 'conflict')).toBe(NOBODY_ENTERED);
    expect(await fails(phase(t, 'finished'), 409, 'conflict')).toBe(NOBODY_ENTERED);
    expect(await fails(advance(t), 409, 'conflict')).toBe(NOBODY_ENTERED);
    expect((await view(t)).status).toBe('open');
    expect((await ctx.chain.getTournament(BigInt(t.id)))?.status).toBe('open');
    // Cancelling is the way out.
    const cancelled = await ok(
      tournamentSchema,
      call(ctx.app, 'POST', `/v1/admin/tournaments/${t.id}/cancel`, { token: ctx.admin.token }),
    );
    expect(cancelled.status).toBe('cancelled');
    await fails(phase(t, 'submission'), 409, 'phase_closed');
  });

  it('advance from open closes registration early, once the minimum is in', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'ink', mediaType: 'image' });
    const t = await createTournament(ctx, { categoryId: category.id, slots: 100, entryFeeUsd: 1 });
    expect(t.minEntries).toBe(80);
    const users = await signInMany(ctx.app, 3);
    for (const user of users) await enter(ctx.app, user, t.id);
    await enterOnChain(ctx, t.id, 76);
    expect(await fails(advance(t), 409, 'below_minimum')).toMatch(/^79 of 100 entries/);
    await enterOnChain(ctx, t.id, 1);
    const moved = await ok(tournamentSchema, advance(t));
    expect(moved).toMatchObject({ status: 'submission', entriesCount: 80 });
    expect(moved.prizePool).toBe(poolSplit(80, 1).prizePool.toString());
    expect((await ctx.chain.getTournament(BigInt(t.id)))?.status).toBe('full');
  });

  it('a full tournament the contract already closed moves on without another close', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'ink', mediaType: 'image' });
    const t = await createTournament(ctx, { categoryId: category.id, slots: 100, entryFeeUsd: 1 });
    const [user] = await signInMany(ctx.app, 1);
    await enter(ctx.app, user, t.id);
    await enterOnChain(ctx, t.id, 79);
    await ctx.chain.closeRegistration({ id: BigInt(t.id) });
    const moved = await ok(tournamentSchema, phase(t, 'submission'));
    expect(moved).toMatchObject({ status: 'submission', entriesCount: 80 });
  });
});

describe('admin phase control', () => {
  it('jumps from open straight to voting, and from open straight to finished', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'ink', mediaType: 'image' });
    const users = await signInMany(ctx.app, 4);

    const a = await createTournament(ctx, { categoryId: category.id, slots: 50, entryFeeUsd: 1 });
    for (const user of users) await enter(ctx.app, user, a.id);
    await enterOnChain(ctx, a.id, 36);
    const voting = await ok(tournamentSchema, phase(a, 'voting'));
    expect(voting).toMatchObject({ status: 'voting', entriesCount: 40 });
    expect(voting.filledAt).not.toBeNull();
    expect(voting.submissionEndsAt).not.toBeNull();
    expect(voting.votingEndsAt).not.toBeNull();

    const b = await createTournament(ctx, { categoryId: category.id, slots: 50, entryFeeUsd: 25 });
    for (const [i, user] of users.entries()) {
      const [entry] = await enter(ctx.app, user, b.id);
      if (i < 2) await submitWork(user, entry.id, i);
    }
    await enterOnChain(ctx, b.id, 36);
    const finished = await ok(tournamentSchema, phase(b, 'finished'));
    expect(finished.status).toBe('finished');
    expect(finished.finishedAt).not.toBeNull();
    const pool = poolSplit(40, 25).prizePool;
    expect(finished.prizePool).toBe(pool.toString());
    const results = await ok(
      resultsPageSchema,
      call(ctx.app, 'GET', `/v1/tournaments/${b.id}/results`),
    );
    expect(results.items.reduce((sum, r) => sum + BigInt(r.prize), 0n)).toBe(pool);
    expect(await ctx.chain.getTournament(BigInt(b.id))).toMatchObject({
      status: 'settled',
      prizePool: pool,
    });
  });

  it('steps forward from submission and voting, and refuses to go back', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'ink', mediaType: 'image' });
    const users = await signInMany(ctx.app, 2);
    const t = await createTournament(ctx, { categoryId: category.id, slots: 50, entryFeeUsd: 1 });
    for (const [i, user] of users.entries()) {
      const [entry] = await enter(ctx.app, user, t.id);
      await submitWork(user, entry.id, i);
    }
    await enterOnChain(ctx, t.id, 38);
    await ok(tournamentSchema, phase(t, 'submission'));

    expect(await fails(phase(t, 'submission'), 409, 'phase_closed')).toBe(
      'the tournament is already in submission',
    );
    expect((await ok(tournamentSchema, phase(t, 'voting'))).status).toBe('voting');
    expect(await fails(phase(t, 'submission'), 409, 'phase_closed')).toBe(
      'the tournament is already past submission',
    );
    await fails(phase(t, 'voting'), 409, 'phase_closed');
    await fails(phase(t, 'open'), 400, 'invalid_request');
    await fails(phase(t, 'finalizing'), 400, 'invalid_request');

    expect((await ok(tournamentSchema, phase(t, 'finished'))).status).toBe('finished');
    await fails(phase(t, 'finished'), 409, 'phase_closed');
    await fails(phase(t, 'voting'), 409, 'phase_closed');

    // From submission straight to finished, through voting.
    const other = await createTournament(ctx, { categoryId: category.id, slots: 50 });
    const [entry] = await enter(ctx.app, users[0], other.id);
    await submitWork(users[0], entry.id, 9);
    await enterOnChain(ctx, other.id, 39);
    await ok(tournamentSchema, phase(other, 'submission'));
    const done = await ok(tournamentSchema, phase(other, 'finished'));
    expect(done.status).toBe('finished');
    expect(done.votingEndsAt).not.toBeNull();

    await fails(
      call(ctx.app, 'POST', '/v1/admin/tournaments/999/phase', {
        token: ctx.admin.token,
        body: { to: 'voting' },
      }),
      404,
      'not_found',
    );
  });

  it('cancels instead of settling when nobody submitted', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'ink', mediaType: 'image' });
    const t = await createTournament(ctx, { categoryId: category.id, slots: 50, entryFeeUsd: 1 });
    const users = await signInMany(ctx.app, 2);
    for (const user of users) await enter(ctx.app, user, t.id);
    await enterOnChain(ctx, t.id, 38);
    const cancelled = await ok(tournamentSchema, phase(t, 'finished'));
    expect(cancelled.status).toBe('cancelled');
    expect((await ctx.chain.getTournament(BigInt(t.id)))?.status).toBe('cancelled');
    await fails(phase(t, 'finished'), 409, 'phase_closed');
  });
});

describe('stage schedule', () => {
  it('moves the end of submission and of voting; the scheduler follows', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'ink', mediaType: 'image' });
    const t = await createTournament(ctx, {
      categoryId: category.id,
      slots: 50,
      submissionHours: 24,
      votingHours: 24,
    });
    const users = await signInMany(ctx.app, 2);
    for (const [i, user] of users.entries()) {
      const [entry] = await enter(ctx.app, user, t.id);
      await submitWork(user, entry.id, i);
    }
    await enterOnChain(ctx, t.id, 38);

    // Open: nothing to reschedule yet.
    await fails(schedule(t, new Date(ctx.clock.now().getTime() + HOUR)), 409, 'phase_closed');
    await ok(tournamentSchema, phase(t, 'submission'));

    // Submission: longer than its 24 hours.
    const start = ctx.clock.now().getTime();
    const submissionEnd = new Date(start + 30 * HOUR);
    const moved = await ok(tournamentSchema, schedule(t, submissionEnd));
    expect(moved.submissionEndsAt).toBe(submissionEnd.toISOString());
    ctx.clock.advance(24 * HOUR);
    await ctx.app.services.lifecycle.tick();
    expect((await view(t)).status).toBe('submission');
    // ... then shorter again.
    const sooner = new Date(ctx.clock.now().getTime() + HOUR);
    await ok(tournamentSchema, schedule(t, sooner));
    ctx.clock.advance(HOUR);
    await ctx.app.services.lifecycle.tick();
    const voting = await view(t);
    expect(voting.status).toBe('voting');
    expect(voting.submissionEndsAt).toBe(sooner.toISOString());

    // Voting: ends in 30 minutes instead of 24 hours.
    const votingEnd = new Date(ctx.clock.now().getTime() + HOUR / 2);
    expect((await ok(tournamentSchema, schedule(t, votingEnd))).votingEndsAt).toBe(
      votingEnd.toISOString(),
    );
    ctx.clock.advance(HOUR / 4);
    await ctx.app.services.lifecycle.tick();
    expect((await view(t)).status).toBe('voting');
    ctx.clock.advance(HOUR / 4);
    await ctx.app.services.lifecycle.tick();
    expect((await view(t)).status).toBe('finished');
    await fails(schedule(t, new Date(ctx.clock.now().getTime() + HOUR)), 409, 'phase_closed');
  });

  it('refuses a time in the past or not a date', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'ink', mediaType: 'image' });
    const t = await createTournament(ctx, { categoryId: category.id, slots: 50 });
    const [user] = await signInMany(ctx.app, 1);
    await enter(ctx.app, user, t.id);
    await enterOnChain(ctx, t.id, 39);
    await ok(tournamentSchema, phase(t, 'submission'));
    const now = ctx.clock.now().getTime();
    expect(await fails(schedule(t, new Date(now - HOUR)), 400, 'invalid_request')).toBe(
      'endsAt: must be in the future',
    );
    await fails(schedule(t, new Date(now)), 400, 'invalid_request');
    expect(await fails(schedule(t, 'tomorrow'), 400, 'invalid_request')).toBe('endsAt: not a date');
    await fails(
      call(ctx.app, 'PATCH', `/v1/admin/tournaments/${t.id}/schedule`, {
        token: ctx.admin.token,
        body: {},
      }),
      400,
      'invalid_request',
    );
  });
});

describe('the fake contract close', () => {
  it('follows the contract: only open, at least the minimum, then full', async () => {
    ctx = await setup();
    const fake = ctx.fake!;
    await expect(fake.closeRegistration({ id: 7n })).rejects.toMatchObject({ code: 'conflict' });
    await fake.createTournament({ id: 7n, slots: 50, entryFee: USDC, deadline: 0n });
    await expect(fake.closeRegistration({ id: 7n })).rejects.toMatchObject({
      code: 'conflict',
      contractError: 'NoEntries',
      message: NOBODY_ENTERED,
    });
    const [user] = await signInMany(ctx.app, 1);
    const prepared = await fake.prepareEnter({ user: user.address, id: 7n, count: 1 });
    const tx = TransactionBuilder.fromXDR(prepared.xdr, prepared.networkPassphrase);
    tx.sign(user.keypair);
    await fake.submit(tx.toXdr(), user.address);
    await enterOnChain(ctx, '7', 38);
    await expect(fake.closeRegistration({ id: 7n })).rejects.toMatchObject({
      code: 'below_minimum',
      contractError: 'BelowMinimum',
      message: BELOW_MINIMUM,
    });
    await enterOnChain(ctx, '7', 1);
    await fake.closeRegistration({ id: 7n });
    expect(await fake.getTournament(7n)).toMatchObject({ status: 'full', entries: 40 });
    await expect(fake.closeRegistration({ id: 7n })).rejects.toMatchObject({
      code: 'phase_closed',
      contractError: 'NotOpen',
    });
    await expect(fake.prepareEnter({ user: user.address, id: 7n, count: 1 })).rejects.toMatchObject(
      { contractError: 'NotOpen' },
    );
  });
});
