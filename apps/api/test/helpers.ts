import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import {
  categorySchema,
  challengeSchema,
  entryListSchema,
  preparedTxSchema,
  sessionSchema,
  submittedTxSchema,
  tournamentSchema,
  type Category,
  type Entry,
  type Me,
  type Tournament,
} from '@und3r/core';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import sharp from 'sharp';
import { expect } from 'vitest';
import type { z } from 'zod';
import { buildApp } from '@/app';
import { FakeGateway } from '@/chain/fake-gateway';
import type { ChainGateway } from '@/chain/gateway';
import { loadConfig, type Config } from '@/config';
import { openDatabase, type Database } from '@/db/client';
import { ManualClock } from '@/lib/clock';

export interface TestContext {
  app: FastifyInstance;
  chain: ChainGateway;
  fake: FakeGateway | null;
  clock: ManualClock;
  config: Config;
  database: Database;
  dataDir: string;
  admin: Signed;
  close(): Promise<void>;
}

export interface Signed {
  keypair: Keypair;
  address: string;
  token: string;
  user: Me;
}

export interface SetupOptions {
  env?: Record<string, string>;
  ballotBatchSize?: number;
  /** A chain to use instead of a fresh in-memory fake. */
  chain?: (clock: ManualClock) => ChainGateway | Promise<ChainGateway>;
  dataDir?: string;
  clock?: ManualClock;
}

/** An app on an in-memory PGlite, a fake chain and a manual clock, with a signed-in admin. */
export async function setup(options: SetupOptions = {}): Promise<TestContext> {
  const dataDir = options.dataDir ?? mkdtempSync(join(tmpdir(), 'und3r-api-'));
  const adminKeypair = Keypair.random();
  const config = loadConfig({
    NODE_ENV: 'test',
    DATA_DIR: dataDir,
    CHAIN: 'fake',
    ADMIN_ADDRESSES: adminKeypair.publicKey(),
    RATE_LIMIT_AUTH_PER_MINUTE: '100000',
    RATE_LIMIT_FAUCET_PER_HOUR: '100000',
    RATE_LIMIT_TX_PER_MINUTE: '100000',
    ...options.env,
  });
  const database = await openDatabase();
  const clock = options.clock ?? new ManualClock(Date.now());
  const chain = options.chain ? await options.chain(clock) : new FakeGateway({ clock });
  const app = await buildApp({
    config,
    db: database.db,
    chain,
    clock,
    ballotBatchSize: options.ballotBatchSize,
  });
  await app.ready();
  const admin = await signIn(app, adminKeypair);
  return {
    app,
    chain,
    fake: chain instanceof FakeGateway ? chain : null,
    clock,
    config,
    database,
    dataDir,
    admin,
    async close() {
      await app.close();
      await database.close();
      if (!options.dataDir) rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export function bearer(token: string | undefined): Record<string, string> {
  return token ? { authorization: `Bearer ${token}` } : {};
}

export async function call(
  app: FastifyInstance,
  method: InjectOptions['method'],
  url: string,
  options: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<LightMyRequestResponse> {
  return app.inject({
    method,
    url,
    headers: { ...bearer(options.token), ...options.headers },
    ...(options.body === undefined
      ? {}
      : Buffer.isBuffer(options.body)
        ? { payload: options.body }
        : { payload: options.body as object }),
  });
}

/** Calls the route, expects `status` and parses the body with `schema`. */
export async function ok<S extends z.ZodType>(
  schema: S,
  response: Promise<LightMyRequestResponse> | LightMyRequestResponse,
  status = 200,
): Promise<z.output<S>> {
  const res = await response;
  expect(res.statusCode, res.body).toBe(status);
  return schema.parse(res.json());
}

/** Expects an error response with `code`. */
export async function fails(
  response: Promise<LightMyRequestResponse> | LightMyRequestResponse,
  status: number,
  code: string,
): Promise<string> {
  const res = await response;
  expect(res.statusCode, res.body).toBe(status);
  const body = res.json() as { error: { code: string; message: string } };
  expect(body.error.code, body.error.message).toBe(code);
  return body.error.message;
}

/** SEP-10 sign-in with a real challenge signed by `keypair`. */
export async function signIn(app: FastifyInstance, keypair = Keypair.random()): Promise<Signed> {
  const challenge = await ok(
    challengeSchema,
    call(app, 'POST', '/v1/auth/challenge', { body: { address: keypair.publicKey() } }),
  );
  const tx = TransactionBuilder.fromXDR(challenge.transaction, challenge.networkPassphrase);
  tx.sign(keypair);
  const session = await ok(
    sessionSchema,
    call(app, 'POST', '/v1/auth/verify', { body: { transaction: tx.toXdr() } }),
  );
  return { keypair, address: keypair.publicKey(), token: session.token, user: session.user };
}

export async function signInMany(app: FastifyInstance, n: number): Promise<Signed[]> {
  const out: Signed[] = [];
  for (let i = 0; i < n; i++) out.push(await signIn(app));
  return out;
}

/** Signs a prepared transaction with the user's key and posts it to /v1/tx. */
export async function signAndSubmit(
  app: FastifyInstance,
  user: Signed,
  prepared: { xdr: string; networkPassphrase: string },
): Promise<LightMyRequestResponse> {
  const tx = TransactionBuilder.fromXDR(prepared.xdr, prepared.networkPassphrase);
  tx.sign(user.keypair);
  return call(app, 'POST', '/v1/tx', { token: user.token, body: { xdr: tx.toXdr() } });
}

/** enter → sign → /v1/tx → entries/sync. */
export async function enter(
  app: FastifyInstance,
  user: Signed,
  tournamentId: string,
  count = 1,
): Promise<Entry[]> {
  const prepared = await ok(
    preparedTxSchema,
    call(app, 'POST', `/v1/tournaments/${tournamentId}/enter`, {
      token: user.token,
      body: { count },
    }),
  );
  await ok(submittedTxSchema, signAndSubmit(app, user, prepared));
  const synced = await ok(
    entryListSchema,
    call(app, 'POST', `/v1/tournaments/${tournamentId}/entries/sync`, { token: user.token }),
  );
  return synced.items;
}

/**
 * `n` new accounts pay one entry each of tournament `tournamentId` on the fake
 * chain without telling the API (entrants whose sync never ran). They count
 * on-chain, so a test reaches a tournament's start minimum cheaply.
 */
export async function enterOnChain(
  ctx: TestContext,
  tournamentId: string,
  n: number,
): Promise<void> {
  const fake = ctx.fake;
  if (!fake) throw new Error('enterOnChain needs the fake chain');
  for (let i = 0; i < n; i++) {
    const keypair = Keypair.random();
    const prepared = await fake.prepareEnter({
      user: keypair.publicKey(),
      id: BigInt(tournamentId),
      count: 1,
    });
    const tx = TransactionBuilder.fromXDR(prepared.xdr, prepared.networkPassphrase);
    tx.sign(keypair);
    await fake.submit(tx.toXdr(), keypair.publicKey());
  }
}

export async function createCategory(
  ctx: TestContext,
  input: Partial<Category> & { slug: string; mediaType: 'image' | 'video' },
): Promise<Category> {
  return ok(
    categorySchema,
    call(ctx.app, 'POST', '/v1/admin/categories', {
      token: ctx.admin.token,
      body: { name: input.slug, accent: 'lavender', ...input },
    }),
  );
}

export async function createTournament(
  ctx: TestContext,
  input: Record<string, unknown> & { categoryId: string },
): Promise<Tournament> {
  return ok(
    tournamentSchema,
    call(ctx.app, 'POST', '/v1/admin/tournaments', {
      token: ctx.admin.token,
      body: {
        title: 'Test tournament',
        theme: 'La profundidad del amor',
        slots: 50,
        entryFeeUsd: 1,
        submissionHours: 24,
        votingHours: 24,
        ...input,
      },
    }),
  );
}

export interface UploadFile {
  data: Buffer;
  filename?: string;
  contentType?: string;
}

/** A multipart/form-data body (the `file` part last, like most clients send it). */
export async function multipart(
  fields: Record<string, string>,
  file?: UploadFile,
): Promise<{ payload: Buffer; headers: Record<string, string> }> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (file) {
    form.append(
      'file',
      new Blob([new Uint8Array(file.data)], {
        type: file.contentType ?? 'application/octet-stream',
      }),
      file.filename ?? 'upload.bin',
    );
  }
  const res = new Response(form);
  return {
    payload: Buffer.from(await res.arrayBuffer()),
    headers: { 'content-type': res.headers.get('content-type')! },
  };
}

export async function upload(
  app: FastifyInstance,
  method: 'PUT' | 'POST',
  url: string,
  token: string,
  fields: Record<string, string>,
  file?: UploadFile,
): Promise<LightMyRequestResponse> {
  const body = await multipart(fields, file);
  return app.inject({
    method,
    url,
    headers: { ...bearer(token), ...body.headers },
    payload: body.payload,
  });
}

export async function png(width = 64, height = 64, seed = 0): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: (seed * 37) % 256, g: (seed * 91) % 256, b: 120 },
    },
  })
    .png()
    .toBuffer();
}

/** The first bytes of an mp4 (an ISO-BMFF `ftyp` box) and some padding. */
export function mp4(): Buffer {
  const ftyp = Buffer.concat([
    Buffer.from([0, 0, 0, 0x18]),
    Buffer.from('ftypisom', 'latin1'),
    Buffer.from([0, 0, 2, 0]),
    Buffer.from('isomiso2', 'latin1'),
  ]);
  return Buffer.concat([ftyp, Buffer.alloc(2048, 7)]);
}

export const HOUR = 3_600_000;
