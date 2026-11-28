import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  entryListSchema,
  entrySchema,
  preparedTxSchema,
  submittedTxSchema,
  tournamentDetailSchema,
} from '@und3r/core';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  call,
  createCategory,
  createTournament,
  enter,
  fails,
  HOUR,
  mp4,
  ok,
  png,
  setup,
  signAndSubmit,
  signIn,
  upload,
  type TestContext,
} from '@test/helpers';

let ctx: TestContext;
beforeEach(async () => {
  ctx = await setup();
});
afterEach(async () => ctx.close());

const mediaPath = (url: string) => join(ctx.dataDir, 'media', url.replace(/^\/media\//, ''));

describe('entering', () => {
  it('caps an account at 1% of the slots', async () => {
    const category = await createCategory(ctx, { slug: 'art', mediaType: 'image' });
    const t = await createTournament(ctx, { categoryId: category.id, slots: 250 });
    expect(t.maxPerUser).toBe(2);
    const user = await signIn(ctx.app);
    await fails(
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/enter`, {
        token: user.token,
        body: { count: 3 },
      }),
      409,
      'entry_limit',
    );
    const entries = await enter(ctx.app, user, t.id, 2);
    expect(entries.map((e) => e.number)).toEqual([1, 2]);
    await fails(
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/enter`, {
        token: user.token,
        body: { count: 1 },
      }),
      409,
      'entry_limit',
    );
    const mine = await ok(
      entryListSchema,
      call(ctx.app, 'GET', `/v1/tournaments/${t.id}/entries/me`, { token: user.token }),
    );
    expect(mine.items).toHaveLength(2);
    const d = await ok(
      tournamentDetailSchema,
      call(ctx.app, 'GET', `/v1/tournaments/${t.id}`, { token: user.token }),
    );
    expect(d.tournament.entriesCount).toBe(2);
    expect(d.me).toMatchObject({ entries: 2, submitted: 0, claim: null });
  });

  it('enforces the caps on-chain too, and never applies a transaction twice', async () => {
    const category = await createCategory(ctx, { slug: 'art', mediaType: 'image' });
    const t = await createTournament(ctx, { categoryId: category.id, slots: 50 });
    const user = await signIn(ctx.app);
    const first = await ok(
      preparedTxSchema,
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/enter`, {
        token: user.token,
        body: { count: 1 },
      }),
    );
    const second = await ok(
      preparedTxSchema,
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/enter`, {
        token: user.token,
        body: { count: 1 },
      }),
    );
    await ok(submittedTxSchema, signAndSubmit(ctx.app, user, first));
    // The second prepared entry now breaks the 1% cap: the chain refuses it.
    await fails(signAndSubmit(ctx.app, user, second), 409, 'entry_limit');
    await fails(signAndSubmit(ctx.app, user, first), 409, 'conflict');
    const synced = await ok(
      entryListSchema,
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/entries/sync`, { token: user.token }),
    );
    expect(synced.items).toHaveLength(1);
  });

  it('only accepts transactions signed by the caller', async () => {
    const category = await createCategory(ctx, { slug: 'art', mediaType: 'image' });
    const t = await createTournament(ctx, { categoryId: category.id, slots: 50 });
    const [alice, bob] = [await signIn(ctx.app), await signIn(ctx.app)];
    const prepared = await ok(
      preparedTxSchema,
      call(ctx.app, 'POST', `/v1/tournaments/${t.id}/enter`, {
        token: alice.token,
        body: { count: 1 },
      }),
    );
    // Bob posts Alice's transaction signed by himself, then signed by Alice.
    await fails(signAndSubmit(ctx.app, { ...bob }, prepared), 403, 'forbidden');
    await fails(signAndSubmit(ctx.app, { ...alice, token: bob.token }, prepared), 403, 'forbidden');
    // Unsigned.
    await fails(
      call(ctx.app, 'POST', '/v1/tx', { token: alice.token, body: { xdr: prepared.xdr } }),
      403,
      'forbidden',
    );
    await fails(
      call(ctx.app, 'POST', '/v1/tx', { token: alice.token, body: { xdr: 'garbage' } }),
      400,
      'invalid_request',
    );
  });

  it('refuses entries to unknown or closed tournaments', async () => {
    const user = await signIn(ctx.app);
    await fails(
      call(ctx.app, 'POST', '/v1/tournaments/999/enter', { token: user.token, body: { count: 1 } }),
      404,
      'not_found',
    );
    await fails(
      call(ctx.app, 'POST', '/v1/tournaments/abc/enter', { token: user.token, body: { count: 1 } }),
      404,
      'not_found',
    );
    await fails(
      call(ctx.app, 'POST', '/v1/tournaments/1/enter', { token: user.token, body: { count: 0 } }),
      400,
      'invalid_request',
    );
  });
});

describe('submissions', () => {
  async function entered(mediaType: 'image' | 'video') {
    const category = await createCategory(ctx, { slug: mediaType, mediaType });
    const t = await createTournament(ctx, { categoryId: category.id, slots: 50 });
    const user = await signIn(ctx.app);
    const [entry] = await enter(ctx.app, user, t.id);
    return { t, user, entry, url: `/v1/entries/${entry.id}/submission` };
  }

  it('re-encodes images to webp of at most 2048 px, without metadata', async () => {
    const { user, url } = await entered('image');
    const big = await sharp({
      create: { width: 3000, height: 1200, channels: 3, background: '#88aaff' },
    })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Copyright: 'secret' } } })
      .toBuffer();
    const entry = await ok(
      entrySchema,
      upload(
        ctx.app,
        'PUT',
        url,
        user.token,
        { title: 'Ciudad', tags: '["noche","#luz"]' },
        {
          data: big,
          contentType: 'image/jpeg',
        },
      ),
    );
    expect(entry.submission).toMatchObject({ title: 'Ciudad', tags: ['noche', 'luz'] });
    const file = readFileSync(mediaPath(entry.submission!.media.url));
    const meta = await sharp(file).metadata();
    expect(meta.format).toBe('webp');
    expect([meta.width, meta.height]).toEqual([2048, 819]);
    expect(meta.exif).toBeUndefined();

    const served = await call(ctx.app, 'GET', entry.submission!.media.url);
    expect(served.statusCode).toBe(200);
    expect(served.headers['content-type']).toBe('image/webp');
  });

  it('replaces the previous work on re-upload', async () => {
    const { user, url } = await entered('image');
    const first = await ok(
      entrySchema,
      upload(ctx.app, 'PUT', url, user.token, { title: 'One' }, { data: await png() }),
    );
    const second = await ok(
      entrySchema,
      upload(
        ctx.app,
        'PUT',
        url,
        user.token,
        { title: 'Two', tags: 'a, b' },
        { data: await png() },
      ),
    );
    expect(second.submission).toMatchObject({ title: 'Two', tags: ['a', 'b'] });
    expect(existsSync(mediaPath(first.submission!.media.url))).toBe(false);
    expect(existsSync(mediaPath(second.submission!.media.url))).toBe(true);
  });

  it('checks the bytes, not the declared type', async () => {
    const { user, url } = await entered('image');
    const fake = Buffer.from('<?php echo "not an image"; ?>'.repeat(10));
    await fails(
      upload(
        ctx.app,
        'PUT',
        url,
        user.token,
        { title: 'x' },
        {
          data: fake,
          contentType: 'image/png',
          filename: 'x.png',
        },
      ),
      400,
      'invalid_request',
    );
    // A video in an image category.
    await fails(
      upload(
        ctx.app,
        'PUT',
        url,
        user.token,
        { title: 'x' },
        { data: mp4(), contentType: 'video/mp4' },
      ),
      400,
      'invalid_request',
    );
    // No file, no title.
    await fails(upload(ctx.app, 'PUT', url, user.token, { title: 'x' }), 400, 'invalid_request');
    await fails(
      upload(ctx.app, 'PUT', url, user.token, {}, { data: await png() }),
      400,
      'invalid_request',
    );
    // Too many tags.
    await fails(
      upload(
        ctx.app,
        'PUT',
        url,
        user.token,
        { title: 'x', tags: 'a,b,c,d,e,f,g' },
        {
          data: await png(),
        },
      ),
      400,
      'invalid_request',
    );
  });

  it('refuses images over 15 MB', async () => {
    const { user, url } = await entered('image');
    const header = await png();
    const huge = Buffer.concat([header, Buffer.alloc(15 * 1024 * 1024 + 10)]);
    await fails(
      upload(ctx.app, 'PUT', url, user.token, { title: 'big' }, { data: huge }),
      400,
      'invalid_request',
    );
  });

  it('stores videos as they are', async () => {
    const { user, url } = await entered('video');
    const data = mp4();
    const entry = await ok(
      entrySchema,
      upload(
        ctx.app,
        'PUT',
        url,
        user.token,
        { title: 'Baile' },
        {
          data,
          contentType: 'application/octet-stream',
        },
      ),
    );
    expect(entry.submission?.media).toMatchObject({ type: 'video', posterUrl: null });
    expect(entry.submission?.media.url).toMatch(/\.mp4$/);
    expect(readFileSync(mediaPath(entry.submission!.media.url)).equals(data)).toBe(true);
    await fails(
      upload(ctx.app, 'PUT', url, user.token, { title: 'x' }, { data: await png() }),
      400,
      'invalid_request',
    );
  });

  it("refuses someone else's entry and closes at submissionEndsAt", async () => {
    const { t, user, url } = await entered('image');
    const other = await signIn(ctx.app);
    await fails(
      upload(ctx.app, 'PUT', url, other.token, { title: 'x' }, { data: await png() }),
      403,
      'forbidden',
    );
    await fails(
      upload(
        ctx.app,
        'PUT',
        '/v1/entries/nope/submission',
        user.token,
        { title: 'x' },
        {
          data: await png(),
        },
      ),
      404,
      'not_found',
    );
    // Fill the tournament, then let the submission phase run out.
    const users = [];
    for (let i = 0; i < 49; i++) users.push(await signIn(ctx.app));
    for (const u of users) await enter(ctx.app, u, t.id);
    await ok(
      entrySchema,
      upload(ctx.app, 'PUT', url, user.token, { title: 'in time' }, { data: await png() }),
    );
    ctx.clock.advance(24 * HOUR);
    await fails(
      upload(ctx.app, 'PUT', url, user.token, { title: 'late' }, { data: await png() }),
      409,
      'phase_closed',
    );
  });
});
