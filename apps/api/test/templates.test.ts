import { templateSchema, tournamentListSchema } from '@und3r/core';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  call,
  createCategory,
  enter,
  fails,
  ok,
  setup,
  signInMany,
  type TestContext,
} from '@test/helpers';

let ctx: TestContext;
afterEach(async () => ctx?.close());

const templateList = z.object({ items: z.array(templateSchema) });

describe('templates (sit & go)', () => {
  it('keeps one open tournament per active template, rotating themes', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, {
      slug: 'drawing',
      mediaType: 'image',
      name: 'Dibujo',
    });
    const template = await ok(
      templateSchema,
      call(ctx.app, 'POST', '/v1/admin/templates', {
        token: ctx.admin.token,
        body: {
          categoryId: category.id,
          slots: 50,
          entryFeeUsd: 1,
          themes: ['La profundidad del amor', 'Ciudad de noche'],
        },
      }),
    );
    expect(template).toMatchObject({ active: true, openTournamentId: null, submissionHours: 48 });

    await ctx.app.services.lifecycle.tick();
    await ctx.app.services.lifecycle.tick();
    let open = await ok(tournamentListSchema, call(ctx.app, 'GET', '/v1/tournaments?status=open'));
    expect(open.items).toHaveLength(1);
    const first = open.items[0];
    expect(first).toMatchObject({ origin: 'auto', theme: 'La profundidad del amor', slots: 50 });
    expect(first.title).toBe(`Dibujo #${first.id}`);
    expect((await ctx.chain.getTournament(BigInt(first.id)))?.status).toBe('open');

    let templates = await ok(
      templateList,
      call(ctx.app, 'GET', '/v1/admin/templates', { token: ctx.admin.token }),
    );
    expect(templates.items[0].openTournamentId).toBe(first.id);

    // Fill it: the next tick opens the next one with the next theme.
    const users = await signInMany(ctx.app, 50);
    for (const user of users) await enter(ctx.app, user, first.id);
    await ctx.app.services.lifecycle.tick();
    open = await ok(tournamentListSchema, call(ctx.app, 'GET', '/v1/tournaments?status=open'));
    expect(open.items).toHaveLength(1);
    expect(open.items[0].id).not.toBe(first.id);
    expect(open.items[0].theme).toBe('Ciudad de noche');
    const live = await ok(
      tournamentListSchema,
      call(ctx.app, 'GET', '/v1/tournaments?status=live'),
    );
    expect(live.items.map((t) => t.id)).toEqual([first.id]);

    // Deactivated: nothing new opens once its tournament fills.
    await ok(
      templateSchema,
      call(ctx.app, 'PATCH', `/v1/admin/templates/${template.id}`, {
        token: ctx.admin.token,
        body: { active: false },
      }),
    );
    templates = await ok(
      templateList,
      call(ctx.app, 'GET', '/v1/admin/templates', { token: ctx.admin.token }),
    );
    expect(templates.items[0]).toMatchObject({ active: false, slots: 50, entryFeeUsd: 1 });
    expect(templates.items[0].themes).toHaveLength(2);
  });

  it('validates template input', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'drawing', mediaType: 'image' });
    const post = (body: object) =>
      call(ctx.app, 'POST', '/v1/admin/templates', { token: ctx.admin.token, body });
    await fails(
      post({ categoryId: category.id, slots: 51, entryFeeUsd: 1, themes: ['a'] }),
      400,
      'invalid_request',
    );
    await fails(
      post({ categoryId: category.id, slots: 50, entryFeeUsd: 2, themes: ['a'] }),
      400,
      'invalid_request',
    );
    await fails(
      post({ categoryId: category.id, slots: 50, entryFeeUsd: 1, themes: [] }),
      400,
      'invalid_request',
    );
    await fails(
      post({ categoryId: 'nope', slots: 50, entryFeeUsd: 1, themes: ['a'] }),
      400,
      'invalid_request',
    );
    await fails(
      call(ctx.app, 'PATCH', '/v1/admin/templates/nope', { token: ctx.admin.token, body: {} }),
      404,
      'not_found',
    );
  });

  it('replaces an open tournament the chain does not know (a reset chain)', async () => {
    ctx = await setup();
    const category = await createCategory(ctx, { slug: 'drawing', mediaType: 'image' });
    await call(ctx.app, 'POST', '/v1/admin/templates', {
      token: ctx.admin.token,
      body: { categoryId: category.id, slots: 50, entryFeeUsd: 1, themes: ['Uno', 'Dos'] },
    });
    await ctx.app.services.lifecycle.tick();
    const [first] = (
      await ok(tournamentListSchema, call(ctx.app, 'GET', '/v1/tournaments?status=open'))
    ).items;

    const getTournament = ctx.chain.getTournament.bind(ctx.chain);
    ctx.chain.getTournament = async (id) => (id === BigInt(first.id) ? null : getTournament(id));
    await ctx.app.services.lifecycle.tick();
    const open = await ok(
      tournamentListSchema,
      call(ctx.app, 'GET', '/v1/tournaments?status=open'),
    );
    expect(open.items.map((t) => t.theme)).toEqual(['Dos']);
    const cancelled = await ok(
      tournamentListSchema,
      call(ctx.app, 'GET', '/v1/tournaments?status=cancelled'),
    );
    expect(cancelled.items.map((t) => t.id)).toEqual([first.id]);
  });
});
