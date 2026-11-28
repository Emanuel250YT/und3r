import type { AppConfig } from '@und3r/core';
import { ENTRY_FEES_USD, MAX_ENTRY_SHARE_BPS, PLATFORM_FEE_BPS, SLOT_SIZES } from '@und3r/core';
import type { FastifyInstance } from 'fastify';
import type { ChainGateway } from '@/chain/gateway';

export function systemRoutes(app: FastifyInstance, chain: ChainGateway): void {
  app.get('/health', async () => ({ ok: true as const }));

  app.get('/config', async (): Promise<AppConfig> => {
    const info = chain.info();
    return {
      network: info.network,
      networkPassphrase: info.networkPassphrase,
      rpcUrl: info.rpcUrl,
      contractId: info.contractId,
      token: info.token,
      faucet: info.faucet,
      rules: {
        slotSizes: [...SLOT_SIZES],
        entryFeesUsd: [...ENTRY_FEES_USD],
        platformFeeBps: PLATFORM_FEE_BPS,
        maxEntryShareBps: MAX_ENTRY_SHARE_BPS,
      },
    };
  });
}
