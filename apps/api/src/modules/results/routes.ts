import { pageQuerySchema } from '@und3r/core';
import type { FastifyInstance } from 'fastify';
import { parse, parseTournamentId } from '@/http/validate';
import type { Services } from '@/services';

export function resultRoutes(app: FastifyInstance, s: Services): void {
  app.get<{ Params: { id: string } }>('/tournaments/:id/results', async (request) => {
    const { offset, limit } = parse(pageQuerySchema, request.query);
    return s.results.page(parseTournamentId(request.params.id), offset, limit);
  });
}
