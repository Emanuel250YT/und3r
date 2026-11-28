import { submitTxSchema } from '@und3r/core';
import type { FastifyInstance } from 'fastify';
import { requireUser } from '@/http/auth';
import { parse } from '@/http/validate';
import type { Services } from '@/services';

export function walletRoutes(app: FastifyInstance, s: Services, faucetPerHour: number): void {
  // One faucet budget per account (or per IP when signed out, which the route rejects anyway).
  const faucetLimit = {
    max: faucetPerHour,
    timeWindow: '1 hour',
    keyGenerator: (request: { user: { id: string } | null; ip: string }) =>
      request.user?.id ?? request.ip,
  };

  app.get('/me/balance', async (request) => s.wallet.balance(requireUser(request)));

  app.post('/faucet/trustline', { config: { rateLimit: faucetLimit } }, async (request) =>
    s.wallet.trustline(requireUser(request)),
  );

  app.post('/faucet', { config: { rateLimit: faucetLimit } }, async (request) =>
    s.wallet.faucet(requireUser(request)),
  );

  app.post('/tx', async (request) => {
    const user = requireUser(request);
    const { xdr } = parse(submitTxSchema, request.body);
    return s.tx.submit(user, xdr);
  });
}
