import type { FastifyInstance } from 'fastify';
import { requireUser } from '@/http/auth';
import { parseTournamentId } from '@/http/validate';
import type { Services } from '@/services';

export function claimRoutes(app: FastifyInstance, s: Services): void {
  app.get('/me/claims', async (request) => {
    const user = requireUser(request);
    return { items: await s.claims.list(user) };
  });

  app.post<{ Params: { id: string } }>('/tournaments/:id/claim', async (request) => {
    const user = requireUser(request);
    return s.claims.prepare(user, parseTournamentId(request.params.id));
  });
}
