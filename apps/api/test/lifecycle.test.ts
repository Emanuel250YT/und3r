import {
  ballotSchema,
  balanceSchema,
  claimListSchema,
  entrySchema,
  poolSplit,
  preparedTxSchema,
  resultsPageSchema,
  submittedTxSchema,
  tournamentDetailSchema,
  type Tournament,
} from '@und3r/core';
import { afterEach, describe, expect, it } from 'vitest';
import {
  call,
  createCategory,
  createTournament,
  enter,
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

const detail = (t: Tournament | string, token?: string) =>
  ok(
    tournamentDetailSchema,
    call(ctx.app, 'GET', `/v1/tournaments/${typeof t === 'string' ? t : t.id}`, { token }),
  );

describe('a tournament from creation to every winner claiming', () => {
  it('fills, collects works, votes, settles and pays the whole pool', async () => {
    ctx = await setup({ ballotBatchSize: 10 });
    const fake = ctx.fake!;
    const category = await createCategory(ctx, { slug: 'drawing', mediaType: 'image' });
    const t = await createTournament(ctx, {
      categoryId: category.id,
      slots: 50,
      entryFeeUsd: 10,
      submissionHours: 48,
      votingHours: 24,
    });
    expect(t.status).toBe('open');
    expect(t.maxPerUser).toBe(1);
    expect(t.prizePool).toBe(poolSplit(50, 10).prizePool.toString());

    const users = await signInMany(ctx.app, 50);
    const entryOf = new Map<string, string>();
    for (const [i, user] of users.entries()) {
      if (i === 49) {
        // One slot left: two entries are refused, and so is a second entry of an entrant.
        await fails(
          call(ctx.app, 'POST', `/v1/tournaments/${t.id}/enter`, {
            token: user.token,
            body: { count: 2 },
          }),
          409,
          'entry_limit',
        );
        await fails(
          call(ctx.app, 'POST', `/v1/tournaments/${t.id}/enter`, {
            token: users[0].token,
            body: { count: 1 },
          }),
          409,
          'entry_limit',
        );
      }
      const entries = await enter(ctx.app, user, t.id, 1);
      expect(entries).toHaveLength(1);
      entryOf.set(user.address, entries[0].id);
    }

    // The last entry filled it: submission starts without waiting for the scheduler.
    let d = await detail(t, users[0].token);
    expect(d.tournament.status).toBe('submission');
    expect(d.tournament.entriesCount).toBe(50);
    expect(d.tournament.filledAt).not.toBeNull();
    expect(d.me).toMatchObject({ entries: 1, submitted: 0 });
    await fails(
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/enter`, {
        token: users[0].token,
        body: { count: 1 },
      }),
      409,
      'phase_closed',
    );

    // 45 entrants upload; 5 never do (they are not ranked).
    const submitters = users.slice(0, 45);
    for (const [i, user] of submitters.entries()) {
      const entry = await ok(
        entrySchema,
        upload(
          ctx.app,
          'PUT',
          `/v1/entries/${entryOf.get(user.address)}/submission`,
          user.token,
          { title: `Work ${i}`, tags: 'ink,night' },
          { data: await png(32, 32, i), contentType: 'image/png', filename: `w${i}.png` },
        ),
      );
      expect(entry.submission?.media.url).toMatch(/^\/media\/entries\/.+\.webp$/);
    }

    // The ballot is closed until voting.
    await fails(
      call(ctx.app, 'GET', `/v1/tournaments/${t.id}/ballot`, { token: users[0].token }),
      409,
      'phase_closed',
    );

    ctx.clock.advance(48 * HOUR);
    await ctx.app.services.lifecycle.tick();
    d = await detail(t);
    expect(d.tournament.status).toBe('voting');
    expect(d.tournament.previews.length).toBe(4);

    // Everyone votes on their ballot: works with a low index get more yeses.
    const indexOf = new Map(submitters.map((u, i) => [entryOf.get(u.address)!, i]));
    for (const user of users) {
      const first = await ok(
        ballotSchema,
        call(ctx.app, 'GET', `/v1/tournaments/${t.id}/ballot`, { token: user.token }),
      );
      expect(first.assigned).toBe(10);
      const ballot = await ok(
        ballotSchema,
        call(ctx.app, 'POST', `/v1/tournaments/${t.id}/ballot/more`, { token: user.token }),
      );
      for (const card of ballot.cards) {
        expect(card.entryId).not.toBe(entryOf.get(user.address));
        const value = (indexOf.get(card.entryId) ?? 99) < 15 ? 'yes' : 'no';
        await ok(
          ballotSchema,
          call(ctx.app, 'PUT', `/v1/tournaments/${t.id}/votes/${card.entryId}`, {
            token: user.token,
            body: { value },
          }),
        );
      }
    }

    ctx.clock.advance(24 * HOUR);
    await ctx.app.services.lifecycle.tick();
    d = await detail(t);
    expect(d.tournament.status).toBe('finished');
    expect(d.podium.map((p) => p.rank)).toEqual([1, 2, 3]);
    const onChain = await ctx.chain.getTournament(BigInt(t.id));
    expect(onChain?.status).toBe('settled');

    // Results: the 45 works are ranked; the prizes add up to the pool.
    const results = await ok(
      resultsPageSchema,
      call(ctx.app, 'GET', `/v1/tournaments/${t.id}/results?limit=200`),
    );
    expect(results.total).toBe(45);
    const pool = poolSplit(50, 10).prizePool;
    expect(results.items.reduce((sum, r) => sum + BigInt(r.prize), 0n)).toBe(pool);
    expect(results.items.filter((r) => BigInt(r.prize) > 0n)).toHaveLength(22);
    expect(indexOf.get(results.items[0].entryId)).toBeLessThan(15);

    // The platform's 10% went to the treasury at settlement.
    expect(fake.treasuryBalance()).toBe(poolSplit(50, 10).platformFee);

    // Every winner claims with its proof.
    const prizeOf = new Map(results.items.map((r) => [r.author.address, BigInt(r.prize)]));
    let paid = 0n;
    for (const user of users) {
      const prize = prizeOf.get(user.address) ?? 0n;
      const before = await ok(balanceSchema, call(ctx.app, 'GET', '/v1/me/balance', user));
      if (prize === 0n) {
        await fails(
          call(ctx.app, 'POST', `/v1/tournaments/${t.id}/claim`, { token: user.token }),
          404,
          'not_found',
        );
        continue;
      }
      const claims = await ok(claimListSchema, call(ctx.app, 'GET', '/v1/me/claims', user));
      expect(claims.items).toEqual([
        expect.objectContaining({ kind: 'prize', amount: prize.toString(), status: 'available' }),
      ]);
      const prepared = await ok(
        preparedTxSchema,
        call(ctx.app, 'POST', `/v1/tournaments/${t.id}/claim`, { token: user.token }),
      );
      const { hash } = await ok(submittedTxSchema, signAndSubmit(ctx.app, user, prepared));
      const after = await ok(balanceSchema, call(ctx.app, 'GET', '/v1/me/balance', user));
      expect(BigInt(after.usdc) - BigInt(before.usdc)).toBe(prize);
      const claimed = await ok(claimListSchema, call(ctx.app, 'GET', '/v1/me/claims', user));
      expect(claimed.items[0]).toMatchObject({ status: 'claimed', txHash: hash });
      const mine = await detail(t, user.token);
      expect(mine.me?.claim?.status).toBe('claimed');
      await fails(
        call(ctx.app, 'POST', `/v1/tournaments/${t.id}/claim`, { token: user.token }),
        409,
        'conflict',
      );
      paid += prize;
    }
    expect(paid).toBe(pool);
    expect(fake.poolBalance()).toBe(0n);
    const settled = await ctx.chain.getTournament(BigInt(t.id));
    expect(settled?.claimed).toBe(pool);
  });

  it('cancels a tournament nobody submitted to, and everyone gets a refund', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'dance', mediaType: 'video' });
    const t = await createTournament(ctx, { categoryId: category.id, slots: 50, entryFeeUsd: 25 });
    const users = await signInMany(ctx.app, 50);
    for (const user of users) await enter(ctx.app, user, t.id);
    expect((await detail(t)).tournament.status).toBe('submission');

    ctx.clock.advance(24 * HOUR);
    await ctx.app.services.lifecycle.tick();
    expect((await detail(t)).tournament.status).toBe('voting');
    ctx.clock.advance(24 * HOUR);
    await ctx.app.services.lifecycle.tick();
    expect((await detail(t)).tournament.status).toBe('cancelled');
    expect((await ctx.chain.getTournament(BigInt(t.id)))?.status).toBe('cancelled');

    await refundAll(t, users, 25n * 10_000_000n);
    expect(ctx.fake!.poolBalance()).toBe(0n);
  });
});

/** Every user claims its refund; balances come back whole. */
async function refundAll(t: Tournament, users: Signed[], perEntry: bigint) {
  for (const user of users) {
    const claims = await ok(claimListSchema, call(ctx.app, 'GET', '/v1/me/claims', user));
    expect(claims.items).toEqual([
      expect.objectContaining({ kind: 'refund', amount: perEntry.toString(), status: 'available' }),
    ]);
    const before = await ok(balanceSchema, call(ctx.app, 'GET', '/v1/me/balance', user));
    const prepared = await ok(
      preparedTxSchema,
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/claim`, { token: user.token }),
    );
    await ok(submittedTxSchema, signAndSubmit(ctx.app, user, prepared));
    const after = await ok(balanceSchema, call(ctx.app, 'GET', '/v1/me/balance', user));
    expect(BigInt(after.usdc) - BigInt(before.usdc)).toBe(perEntry);
    await fails(
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/claim`, { token: user.token }),
      409,
      'conflict',
    );
  }
}
