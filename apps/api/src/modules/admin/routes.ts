import { disqualifySchema, pageQuerySchema } from '@und3r/core';
import type { FastifyInstance } from 'fastify';
import { requireAdmin } from '@/http/auth';
import { parse, parseTournamentId } from '@/http/validate';
import type { Services } from '@/services';

export function adminRoutes(app: FastifyInstance, s: Services): void {
  app.get<{ Params: { id: string } }>('/admin/tournaments/:id/entries', async (request) => {
    requireAdmin(request);
    const { offset, limit } = parse(pageQuerySchema, request.query);
    return { items: await s.admin.entries(parseTournamentId(request.params.id), offset, limit) };
  });

  app.post<{ Params: { entryId: string } }>(
    '/admin/entries/:entryId/disqualify',
    async (request) => {
      requireAdmin(request);
      const { reason } = parse(disqualifySchema, request.body);
      return s.admin.disqualify(request.params.entryId, reason);
    },
  );

  app.post<{ Params: { entryId: string } }>(
    '/admin/entries/:entryId/reinstate',
    async (request) => {
      requireAdmin(request);
      return s.admin.reinstate(request.params.entryId);
    },
  );
}
