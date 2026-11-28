import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import { challengeSchema, meSchema } from '@und3r/core';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '@/app';
import { FakeGateway } from '@/chain/fake-gateway';
import { loadConfig } from '@/config';
import { ManualClock } from '@/lib/clock';
import { call, fails, ok, setup, signIn, type TestContext } from '@test/helpers';

let ctx: TestContext;
afterEach(async () => ctx?.close());

describe('SEP-10 sign-in', () => {
  it('signs in with a challenge signed by the account and creates the user once', async () => {
    ctx = await setup();
    const keypair = Keypair.random();
    const first = await signIn(ctx.app, keypair);
    expect(first.user.address).toBe(keypair.publicKey());
    expect(first.user.role).toBe('user');
    const me = await ok(meSchema, call(ctx.app, 'GET', '/v1/me', { token: first.token }));
    expect(me.id).toBe(first.user.id);

    const second = await signIn(ctx.app, keypair);
    expect(second.user.id).toBe(first.user.id);
  });

  it('gives the admin role to ADMIN_ADDRESSES', async () => {
    ctx = await setup();
    expect(ctx.admin.user.role).toBe('admin');
  });

  it('drops the admin role as soon as the address leaves ADMIN_ADDRESSES', async () => {
    ctx = await setup();
    // A restart with an empty ADMIN_ADDRESSES: the old admin token now belongs to a user.
    const config = loadConfig({ NODE_ENV: 'test', DATA_DIR: ctx.dataDir, CHAIN: 'fake' });
    const clock = new ManualClock(ctx.clock.now());
    const restarted = await buildApp({
      config,
      db: ctx.database.db,
      chain: new FakeGateway({ clock }),
      clock,
    });
    try {
      const me = await ok(meSchema, call(restarted, 'GET', '/v1/me', { token: ctx.admin.token }));
      expect(me.role).toBe('user');
      await fails(
        call(restarted, 'GET', '/v1/admin/tournaments/1/entries', { token: ctx.admin.token }),
        403,
        'forbidden',
      );
    } finally {
      await restarted.close();
    }
  });

  it('refuses a challenge signed by another key', async () => {
    ctx = await setup();
    const keypair = Keypair.random();
    const challenge = await ok(
      challengeSchema,
      call(ctx.app, 'POST', '/v1/auth/challenge', { body: { address: keypair.publicKey() } }),
    );
    const tx = TransactionBuilder.fromXDR(challenge.transaction, challenge.networkPassphrase);
    tx.sign(Keypair.random());
    await fails(
      call(ctx.app, 'POST', '/v1/auth/verify', { body: { transaction: tx.toXdr() } }),
      401,
      'unauthorized',
    );
  });

  it('refuses an unsigned challenge and garbage', async () => {
    ctx = await setup();
    const challenge = await ok(
      challengeSchema,
      call(ctx.app, 'POST', '/v1/auth/challenge', {
        body: { address: Keypair.random().publicKey() },
      }),
    );
    await fails(
      call(ctx.app, 'POST', '/v1/auth/verify', { body: { transaction: challenge.transaction } }),
      401,
      'unauthorized',
    );
    await fails(
      call(ctx.app, 'POST', '/v1/auth/verify', { body: { transaction: 'AAAA' } }),
      401,
      'unauthorized',
    );
    await fails(call(ctx.app, 'POST', '/v1/auth/verify', { body: {} }), 400, 'invalid_request');
  });

  it('refuses an invalid address', async () => {
    ctx = await setup();
    await fails(
      call(ctx.app, 'POST', '/v1/auth/challenge', { body: { address: 'G'.repeat(56) } }),
      400,
      'invalid_request',
    );
  });

  it('answers 401 without a token or with a bad one', async () => {
    ctx = await setup();
    await fails(call(ctx.app, 'GET', '/v1/me'), 401, 'unauthorized');
    await fails(call(ctx.app, 'GET', '/v1/me', { token: 'nope' }), 401, 'unauthorized');
  });

  it('expires tokens after 30 days', async () => {
    ctx = await setup();
    const user = await signIn(ctx.app);
    ctx.clock.advance(29 * 24 * 3_600_000);
    await ok(meSchema, call(ctx.app, 'GET', '/v1/me', { token: user.token }));
    ctx.clock.advance(2 * 24 * 3_600_000);
    await fails(call(ctx.app, 'GET', '/v1/me', { token: user.token }), 401, 'unauthorized');
  });

  it('keeps sessions across restarts (the JWT secret persists in the data dir)', async () => {
    ctx = await setup();
    const user = await signIn(ctx.app);
    // A second app on the same data dir and database, as after a restart.
    const config = loadConfig({ NODE_ENV: 'test', DATA_DIR: ctx.dataDir, CHAIN: 'fake' });
    const clock = new ManualClock(ctx.clock.now());
    const restarted = await buildApp({
      config,
      db: ctx.database.db,
      chain: new FakeGateway({ clock }),
      clock,
    });
    try {
      const me = await ok(meSchema, call(restarted, 'GET', '/v1/me', { token: user.token }));
      expect(me.id).toBe(user.user.id);
    } finally {
      await restarted.close();
    }
  });

  it('rate-limits the auth routes', async () => {
    ctx = await setup({ env: { RATE_LIMIT_AUTH_PER_MINUTE: '3' } });
    // Each route counts on its own; the admin's sign-in used 1 of the 3 challenges.
    const address = Keypair.random().publicKey();
    for (let i = 0; i < 2; i++) {
      await ok(challengeSchema, call(ctx.app, 'POST', '/v1/auth/challenge', { body: { address } }));
    }
    await fails(
      call(ctx.app, 'POST', '/v1/auth/challenge', { body: { address } }),
      429,
      'rate_limited',
    );
  });
});
