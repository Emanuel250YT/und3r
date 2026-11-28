import { join } from 'node:path';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { ChainGateway } from '@/chain/gateway';
import type { Config } from '@/config';
import type { Db } from '@/db/client';
import { registerAuth } from '@/http/auth';
import { errorBody, registerErrorHandler } from '@/http/error-handler';
import { registerWebApp } from '@/http/web-app';
import { systemClock, type Clock } from '@/lib/clock';
import { VIDEO_MAX_BYTES } from '@/media/formats';
import { LocalDiskStorage, type MediaStorage } from '@/media/storage';
import { adminRoutes } from '@/modules/admin/routes';
import { authRoutes } from '@/modules/auth/routes';
import { ballotRoutes } from '@/modules/ballots/routes';
import { categoryRoutes } from '@/modules/categories/routes';
import { claimRoutes } from '@/modules/claims/routes';
import { entryRoutes } from '@/modules/entries/routes';
import { resultRoutes } from '@/modules/results/routes';
import { systemRoutes } from '@/modules/system/routes';
import { templateRoutes } from '@/modules/templates/routes';
import { tournamentRoutes } from '@/modules/tournaments/routes';
import { userRoutes } from '@/modules/users/routes';
import { walletRoutes } from '@/modules/wallet/routes';
import { createServices, type Services } from '@/services';

declare module 'fastify' {
  interface FastifyInstance {
    services: Services;
  }
}

export interface AppDeps {
  config: Config;
  db: Db;
  chain: ChainGateway;
  clock?: Clock;
  /** Media storage; `.data/media` on the local disk by default. */
  storage?: MediaStorage;
  logger?: FastifyServerOptions['logger'];
  /** Cards per ballot batch (tests use small batches). */
  ballotBatchSize?: number;
}

/** Builds the HTTP app. Starting the scheduler is the caller's choice (`main.ts` does). */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config, db, chain } = deps;
  const clock = deps.clock ?? systemClock;
  const storage = deps.storage ?? new LocalDiskStorage(join(config.dataDir, 'media'));

  const app = Fastify({
    logger: deps.logger ?? false,
    trustProxy: config.trustProxy,
    bodyLimit: 1024 * 1024,
  });

  const services = createServices({
    db,
    chain,
    clock,
    storage,
    log: app.log,
    ballotBatchSize: deps.ballotBatchSize,
    auth: {
      jwtSecret: config.jwtSecret,
      webAuthSecret: config.webAuthSecret,
      homeDomain: config.homeDomain,
      webAuthDomain: config.webAuthDomain,
      adminAddresses: config.adminAddresses,
    },
  });
  app.decorate('services', services);

  registerErrorHandler(app, config.webDir);
  await app.register(cors, {
    origin: config.corsOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      ...errorBody('rate_limited', `too many requests, retry in ${context.after}`),
    }),
  });
  await app.register(multipart, {
    limits: { fileSize: VIDEO_MAX_BYTES, files: 1, fields: 20, fieldSize: 16 * 1024 },
  });
  if (storage instanceof LocalDiskStorage) {
    await app.register(fastifyStatic, {
      root: storage.root,
      prefix: '/media/',
      decorateReply: false,
      index: false,
      immutable: true,
      maxAge: '365d',
    });
  }
  registerAuth(app, services.auth);

  await app.register(
    async (v1) => {
      systemRoutes(v1, chain);
      authRoutes(v1, services.auth, config.rateLimits.authPerMinute);
      categoryRoutes(v1, services.categories);
      tournamentRoutes(v1, services);
      resultRoutes(v1, services);
      entryRoutes(v1, services);
      ballotRoutes(v1, services);
      claimRoutes(v1, services);
      userRoutes(v1, services);
      walletRoutes(v1, services, config.rateLimits.faucetPerHour);
      adminRoutes(v1, services);
      templateRoutes(v1, services);
    },
    { prefix: '/v1' },
  );

  if (config.webDir) await registerWebApp(app, config.webDir);

  app.addHook('onClose', async () => {
    await services.lifecycle.stop();
  });
  return app;
}
