import { join } from 'node:path';
import { STROOPS_PER_UNIT } from '@und3r/core';
import { FakeGateway } from '@/chain/fake-gateway';
import type { ChainGateway } from '@/chain/gateway';
import { StellarGateway } from '@/chain/stellar-gateway';
import type { Config } from '@/config';
import type { Clock } from '@/lib/clock';

/** The gateway `config.chain` asks for: the Stellar network, or the persisted fake chain. */
export async function createChainGateway(config: Config, clock: Clock): Promise<ChainGateway> {
  if (config.chain.mode === 'stellar') return StellarGateway.connect(config.chain);
  return new FakeGateway({
    clock,
    file: join(config.dataDir, 'fake-chain.json'),
    networkPassphrase: config.chain.networkPassphrase,
    faucetAmount: BigInt(config.faucetAmountUsd) * STROOPS_PER_UNIT,
  });
}
