import { castVoteSchema } from '@und3r/core';
import type { FastifyInstance } from 'fastify';
import { requireUser } from '@/http/auth';
import { parse, parseTournamentId } from '@/http/validate';
import type { Services } from '@/services';

export function ballotRoutes(app: FastifyInstance, s: Services): void {
  app.get<{ Params: { id: string } }>('/tournaments/:id/ballot', async (request) => {
    const user = requireUser(request);
    return s.ballots.get(user, parseTournamentId(request.params.id));
  });

  app.post<{ Params: { id: string } }>('/tournaments/:id/ballot/more', async (request) => {
    const user = requireUser(request);
    return s.ballots.more(user, parseTournamentId(request.params.id));
  });

  app.put<{ Params: { id: string; entryId: string } }>(
    '/tournaments/:id/votes/:entryId',
    async (request) => {
      const user = requireUser(request);
      const { value } = parse(castVoteSchema, request.body);
      return s.ballots.vote(
        user,
        parseTournamentId(request.params.id),
        request.params.entryId,
        value,
      );
    },
  );
}
