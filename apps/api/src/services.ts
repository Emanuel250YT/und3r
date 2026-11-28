import type { FastifyBaseLogger } from 'fastify';
import type { ChainGateway } from '@/chain/gateway';
import type { Db } from '@/db/client';
import type { Clock } from '@/lib/clock';
import type { MediaStorage } from '@/media/storage';
import { AdminService } from '@/modules/admin/service';
import { AuthService, type AuthSettings } from '@/modules/auth/service';
import { BallotsService } from '@/modules/ballots/service';
import { CategoriesService } from '@/modules/categories/service';
import { ClaimsService } from '@/modules/claims/service';
import { EntriesService } from '@/modules/entries/service';
import { Finalizer } from '@/modules/results/finalizer';
import { ResultsService } from '@/modules/results/service';
import { TemplatesService } from '@/modules/templates/service';
import { TournamentsService } from '@/modules/tournaments/service';
import { TxService } from '@/modules/tx/service';
import { UsersService } from '@/modules/users/service';
import { WalletService } from '@/modules/wallet/service';
import { Lifecycle } from '@/scheduler/lifecycle';

export interface ServiceDeps {
  db: Db;
  chain: ChainGateway;
  clock: Clock;
  storage: MediaStorage;
  auth: Omit<AuthSettings, 'networkPassphrase'>;
  log: FastifyBaseLogger;
  /** Cards per ballot batch (BALLOT_BATCH_SIZE by default). */
  ballotBatchSize?: number;
}

/** The composition root: every service, wired once. */
export function createServices(deps: ServiceDeps) {
  const { db, chain, clock, storage, log } = deps;
  const auth = new AuthService(
    db,
    { ...deps.auth, networkPassphrase: chain.info().networkPassphrase },
    clock,
  );
  const tournaments = new TournamentsService(db, chain, clock);
  const templates = new TemplatesService(db, tournaments, clock);
  const finalizer = new Finalizer(db, clock);
  const lifecycle = new Lifecycle(db, chain, templates, finalizer, clock, log);
  const entries = new EntriesService(db, chain, storage, clock);
  entries.onFill(lifecycle);
  const claims = new ClaimsService(db, chain, clock);
  return {
    auth,
    users: new UsersService(db, storage),
    categories: new CategoriesService(db, clock),
    tournaments,
    templates,
    lifecycle,
    entries,
    ballots: new BallotsService(db, clock, deps.ballotBatchSize),
    results: new ResultsService(db),
    claims,
    tx: new TxService(chain, entries, claims, log),
    wallet: new WalletService(chain),
    admin: new AdminService(db),
  };
}

export type Services = ReturnType<typeof createServices>;
