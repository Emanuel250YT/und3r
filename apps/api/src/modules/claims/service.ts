import type { Claim, PreparedTx } from '@und3r/core';
import { feeStroops } from '@und3r/core';
import type { ChainCall, ChainGateway } from '@/chain/gateway';
import type { Db } from '@/db/client';
import type { ClaimRow, TournamentRow, UserRow } from '@/db/schema';
import type { Clock } from '@/lib/clock';
import { conflict, notFound, phaseClosed } from '@/lib/errors';
import { findClaim, markClaimed, upsertRefundClaim, userClaims } from '@/modules/claims/repository';
import { findTournament } from '@/modules/tournaments/repository';
import { findUserByAddress } from '@/modules/users/repository';

export function claimDto(claim: ClaimRow, tournament: TournamentRow): Claim {
  return {
    tournamentId: String(tournament.id),
    tournamentTitle: tournament.title,
    kind: claim.kind,
    amount: claim.amount.toString(),
    status: claim.claimedAt ? 'claimed' : 'available',
    txHash: claim.txHash,
  };
}

/** Prizes of finished tournaments and refunds of cancelled ones. */
export class ClaimsService {
  constructor(
    private readonly db: Db,
    private readonly chain: ChainGateway,
    private readonly clock: Clock,
  ) {}

  /** The user's claims, with the on-chain claimed status of the open ones. */
  async list(user: UserRow): Promise<Claim[]> {
    const rows = await userClaims(this.db, user.id);
    const out: Claim[] = [];
    for (const { claim, tournament } of rows) {
      let current = claim;
      if (!claim.claimedAt) {
        const id = BigInt(tournament.id);
        const done =
          claim.kind === 'prize'
            ? await this.chain.isClaimed(id, user.address)
            : await this.chain.isRefunded(id, user.address);
        if (done) {
          const at = this.clock.now();
          await markClaimed(this.db, tournament.id, user.id, claim.kind, null, at);
          current = { ...claim, claimedAt: at };
        }
      }
      out.push(claimDto(current, tournament));
    }
    return out;
  }

  /** The `claim` (finished) or `refund` (cancelled) transaction for the user's wallet. */
  async prepare(user: UserRow, tournamentId: number): Promise<PreparedTx> {
    const t = await findTournament(this.db, tournamentId);
    if (!t) throw notFound('tournament not found');
    const id = BigInt(t.id);
    if (t.status === 'finished') {
      const claim = await findClaim(this.db, t.id, user.id, 'prize');
      if (!claim) throw notFound('you have no prize in this tournament');
      if (claim.claimedAt || (await this.chain.isClaimed(id, user.address))) {
        throw conflict('this prize was already claimed');
      }
      return this.chain.prepareClaim({
        user: user.address,
        id,
        amount: claim.amount,
        proof: (claim.proof ?? []).map((p) => Buffer.from(p, 'hex')),
      });
    }
    if (t.status === 'cancelled') {
      const entries = await this.chain.entriesOf(id, user.address);
      if (entries === 0) throw notFound('you have no entries to refund in this tournament');
      if (await this.chain.isRefunded(id, user.address)) {
        throw conflict('these entries were already refunded');
      }
      await upsertRefundClaim(
        this.db,
        t.id,
        user.id,
        feeStroops(t.entryFeeUsd) * BigInt(entries),
        this.clock.now(),
      );
      return this.chain.prepareRefund({ user: user.address, id });
    }
    throw phaseClosed('prizes are claimed once the tournament is finished');
  }

  /** Caches the hash of a claim or refund that landed on-chain. */
  async recordCall(call: ChainCall, hash: string): Promise<void> {
    if (call.fn !== 'claim' && call.fn !== 'refund') return;
    const user = await findUserByAddress(this.db, call.user);
    if (!user) return;
    const kind = call.fn === 'claim' ? 'prize' : 'refund';
    await markClaimed(this.db, Number(call.id), user.id, kind, hash, this.clock.now());
  }
}
