import type { FastifyInstance } from 'fastify';
import { requireUser } from '@/http/auth';
import type { Services } from '@/services';

export function entryRoutes(app: FastifyInstance, s: Services): void {
  app.put<{ Params: { entryId: string } }>('/entries/:entryId/submission', async (request) => {
    const user = requireUser(request);
    return s.entries.submit(user, request.params.entryId, request);
  });
}
