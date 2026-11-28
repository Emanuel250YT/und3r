import type { Balance, PreparedTx, SubmittedTx } from '@und3r/core';
import type { ChainGateway } from '@/chain/gateway';
import type { UserRow } from '@/db/schema';
import { forbidden } from '@/lib/errors';

/** Balances and the testnet faucet. */
export class WalletService {
  constructor(private readonly chain: ChainGateway) {}

  async balance(user: UserRow): Promise<Balance> {
    const b = await this.chain.balance(user.address);
    return {
      address: user.address,
      accountExists: b.accountExists,
      hasTrustline: b.hasTrustline,
      usdc: b.usdc.toString(),
      xlm: b.xlm.toString(),
    };
  }

  /** The changeTrust transaction for the token, or `{ xdr: null }` when the trustline exists. */
  async trustline(user: UserRow): Promise<PreparedTx | { xdr: null }> {
    this.assertFaucet();
    return (await this.chain.prepareTrustline(user.address)) ?? { xdr: null };
  }

  async faucet(user: UserRow): Promise<SubmittedTx> {
    this.assertFaucet();
    return { hash: await this.chain.faucet(user.address) };
  }

  private assertFaucet(): void {
    if (!this.chain.info().faucet) throw forbidden('the faucet only runs on testnet');
  }
}
