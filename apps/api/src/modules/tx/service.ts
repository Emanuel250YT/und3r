import type { SubmittedTx } from '@und3r/core';
import type { FastifyBaseLogger } from 'fastify';
import type { ChainGateway } from '@/chain/gateway';
import type { UserRow } from '@/db/schema';
import type { ClaimsService } from '@/modules/claims/service';
import type { EntriesService } from '@/modules/entries/service';

/** Submits transactions the caller's wallet signed, then records what they did. */
export class TxService {
  constructor(
    private readonly chain: ChainGateway,
    private readonly entries: EntriesService,
    private readonly claims: ClaimsService,
    private readonly log: Pick<FastifyBaseLogger, 'warn'>,
  ) {}

  async submit(user: UserRow, xdr: string): Promise<SubmittedTx> {
    const result = await this.chain.submit(xdr, user.address);
    for (const call of result.calls) {
      try {
        if (call.fn === 'enter') await this.entries.syncAddress(call.user, Number(call.id));
        if (call.fn === 'claim' || call.fn === 'refund')
          await this.claims.recordCall(call, result.hash);
      } catch (err) {
        // The transaction landed; the client's own sync (or the next read) catches up.
        this.log.warn({ err, hash: result.hash }, 'post-submit bookkeeping failed');
      }
    }
    return { hash: result.hash };
  }
}
