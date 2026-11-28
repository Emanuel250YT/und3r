import { join } from 'node:path';
import { buildApp } from '@/app';
import { createChainGateway } from '@/chain/factory';
import { loadConfig } from '@/config';
import { openDatabase } from '@/db/client';
import { systemClock } from '@/lib/clock';

async function main(): Promise<void> {
  const config = loadConfig();
  const database = await openDatabase({
    url: config.databaseUrl ?? undefined,
    pgliteDir: config.databaseUrl ? undefined : join(config.dataDir, 'pglite'),
  });
  const chain = await createChainGateway(config, systemClock);
  const app = await buildApp({
    config,
    db: database.db,
    chain,
    clock: systemClock,
    logger: { level: config.logLevel },
  });

  const info = chain.info();
  app.log.info(
    { chain: info.mode, network: info.network, contract: info.contractId },
    'chain gateway ready',
  );

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, 'shutting down');
    await app.close();
    await database.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: config.host, port: config.port });
  if (config.schedulerEnabled) app.services.lifecycle.start(config.schedulerIntervalMs);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
