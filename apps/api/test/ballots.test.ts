import { ballotSchema, entrySchema, tournamentDetailSchema, type Tournament } from '@und3r/core';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { entries } from '@/db/schema';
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
  signIn,
  signInMany,
  upload,
  type Signed,
  type TestContext,
} from '@test/helpers';

let ctx: TestContext;
afterEach(async () => ctx?.close());

/** A 50-slot tournament in voting where `submitters` of the 50 entrants uploaded. */
async function votingTournament(submitters = 50) {
  const category = await createCategory(ctx, { slug: 'photo', mediaType: 'image' });
  const t = await createTournament(ctx, { categoryId: category.id, slots: 50 });
  const users = await signInMany(ctx.app, 50);
  const entryOf = new Map<string, string>();
  for (const user of users) entryOf.set(user.address, (await enter(ctx.app, user, t.id))[0].id);
  for (const user of users.slice(0, submitters)) {
    await ok(
      entrySchema,
      upload(
        ctx.app,
        'PUT',
        `/v1/entries/${entryOf.get(user.address)}/submission`,
        user.token,
        {
          title: user.address.slice(0, 6),
        },
        { data: await png(16, 16) },
      ),
    );
  }
  ctx.clock.advance(24 * HOUR);
  await ctx.app.services.lifecycle.tick();
  return { t, users, entryOf };
}

const ballot = (t: Tournament, user: Signed, more = false) =>
  ok(
    ballotSchema,
    call(ctx.app, more ? 'POST' : 'GET', `/v1/tournaments/${t.id}/ballot${more ? '/more' : ''}`, {
      token: user.token,
    }),
  );

describe('ballots', () => {
  it('deals other entrants’ works, least shown first, never twice', async () => {
    ctx = await setup({ ballotBatchSize: 5 });
    const { t, users, entryOf } = await votingTournament();

    // While unseen works remain, every voter is dealt works nobody was shown yet.
    const dealt = new Set<string>();
    for (const user of users.slice(0, 9)) {
      const b = await ballot(t, user);
      expect(b.assigned).toBe(5);
      expect(b.remaining).toBe(49 - 5);
      for (const card of b.cards) {
        expect(card.entryId).not.toBe(entryOf.get(user.address));
        expect(dealt.has(card.entryId)).toBe(false);
        dealt.add(card.entryId);
      }
      // GET again does not deal more.
      expect((await ballot(t, user)).assigned).toBe(5);
    }

    // One voter goes through the whole field: 49 cards, no duplicates, never their own.
    const voter = users[20];
    let b = await ballot(t, voter);
    while (b.remaining > 0) b = await ballot(t, voter, true);
    const ids = b.cards.map((c) => c.entryId);
    expect(ids).toHaveLength(49);
    expect(new Set(ids).size).toBe(49);
    expect(ids).not.toContain(entryOf.get(voter.address));
    expect((await ballot(t, voter, true)).assigned).toBe(49);

    // Impressions stay balanced.
    const rows = await ctx.database.db
      .select({ impressions: entries.impressions })
      .from(entries)
      .where(eq(entries.tournamentId, Number(t.id)));
    const counts = rows.map((r) => r.impressions);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(2);
  });

  it('skips entries without a work and disqualified ones', async () => {
    ctx = await setup({ ballotBatchSize: 100 });
    const { t, users, entryOf } = await votingTournament(40);
    const banned = entryOf.get(users[0].address)!;
    await call(ctx.app, 'POST', `/v1/admin/entries/${banned}/disqualify`, {
      token: ctx.admin.token,
      body: { reason: 'copied' },
    });
    const b = await ballot(t, users[45]);
    expect(b.assigned).toBe(39);
    expect(b.cards.map((c) => c.entryId)).not.toContain(banned);
  });

  it('records votes and lets the voter change them', async () => {
    ctx = await setup({ ballotBatchSize: 5 });
    const { t, users, entryOf } = await votingTournament();
    const voter = users[3];
    const b = await ballot(t, voter);
    const card = b.cards[0];
    const vote = (entryId: string, value: string, token = voter.token) =>
      call(ctx.app, 'PUT', `/v1/tournaments/${t.id}/votes/${entryId}`, { token, body: { value } });

    let after = await ok(ballotSchema, vote(card.entryId, 'yes'));
    expect(after.cards[0].vote).toBe('yes');
    expect(after.voted).toBe(1);
    after = await ok(ballotSchema, vote(card.entryId, 'no'));
    expect(after.cards[0].vote).toBe('no');
    expect(after.voted).toBe(1);

    await fails(vote(card.entryId, 'maybe'), 400, 'invalid_request');
    // Not on the ballot (their own entry, or one not dealt to them).
    await fails(vote(entryOf.get(voter.address)!, 'yes'), 404, 'not_found');
    const d = await ok(
      tournamentDetailSchema,
      call(ctx.app, 'GET', `/v1/tournaments/${t.id}`, { token: voter.token }),
    );
    expect(d.me?.ballot).toEqual({ assigned: 5, voted: 1 });

    // Outsiders cannot vote; nobody votes after the voting phase.
    const outsider = await signIn(ctx.app);
    await fails(
      call(ctx.app, 'GET', `/v1/tournaments/${t.id}/ballot`, { token: outsider.token }),
      403,
      'not_participant',
    );
    await fails(vote(card.entryId, 'yes', outsider.token), 403, 'not_participant');
    ctx.clock.advance(24 * HOUR);
    await fails(vote(card.entryId, 'yes'), 409, 'phase_closed');
    await fails(call(ctx.app, 'GET', `/v1/tournaments/${t.id}/ballot`), 401, 'unauthorized');
  });
});
