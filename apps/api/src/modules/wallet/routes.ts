import { submitTxSchema } from '@und3r/core';
import type { FastifyInstance } from 'fastify';
import { requireUser } from '@/http/auth';
import { parse } from '@/http/validate';
import type { Config } from '@/config';
import type { Services } from '@/services';

export function walletRoutes(
  app: FastifyInstance,
  s: Services,
  limits: Config['rateLimits'],
): void {
  // Budgets per account (or per IP when signed out, which the routes reject anyway).
  const perAccount = (request: { user: { id: string } | null; ip: string }) =>
    request.user?.id ?? request.ip;
  const faucetLimit = { max: limits.faucetPerHour, timeWindow: '1 hour', keyGenerator: perAccount };
  // The sponsor pays every submitted transaction's fee.
  const txLimit = { max: limits.txPerMinute, timeWindow: '1 minute', keyGenerator: perAccount };

  app.get('/me/balance', async (request) => s.wallet.balance(requireUser(request)));

  app.post('/faucet/trustline', { config: { rateLimit: faucetLimit } }, async (request) =>
    s.wallet.trustline(requireUser(request)),
  );

  app.post('/faucet', { config: { rateLimit: faucetLimit } }, async (request) =>
    s.wallet.faucet(requireUser(request)),
  );

  app.post('/tx', { config: { rateLimit: txLimit } }, async (request) => {
    const user = requireUser(request);
    const { xdr } = parse(submitTxSchema, request.body);
    return s.tx.submit(user, xdr);
  });
}
