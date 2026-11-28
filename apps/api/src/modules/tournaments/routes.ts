import {
  createTournamentSchema,
  enterRequestSchema,
  scheduleSchema,
  setPhaseSchema,
  tournamentQuerySchema,
} from '@und3r/core';
import type { FastifyInstance } from 'fastify';
import { requireAdmin, requireUser } from '@/http/auth';
import { parse, parseIsoDate, parseTournamentId } from '@/http/validate';
import type { Services } from '@/services';

type IdParams = { id: string };

export function tournamentRoutes(app: FastifyInstance, s: Services): void {
  app.get('/tournaments', async (request) => {
    const query = parse(tournamentQuerySchema, request.query);
    return { items: await s.tournaments.list(query, request.user) };
  });

  app.get<{ Params: IdParams }>('/tournaments/:id', async (request) =>
    s.tournaments.detail(parseTournamentId(request.params.id), request.user),
  );

  app.get<{ Params: IdParams }>('/tournaments/:id/entries/me', async (request) => {
    const user = requireUser(request);
    return { items: await s.entries.mine(user, parseTournamentId(request.params.id)) };
  });

  app.post<{ Params: IdParams }>('/tournaments/:id/enter', async (request) => {
    const user = requireUser(request);
    const { count } = parse(enterRequestSchema, request.body);
    return s.entries.prepareEnter(user, parseTournamentId(request.params.id), count);
  });

  app.post<{ Params: IdParams }>('/tournaments/:id/entries/sync', async (request) => {
    const user = requireUser(request);
    return { items: await s.entries.sync(user, parseTournamentId(request.params.id)) };
  });

  // --- admin ---------------------------------------------------------------------------------

  app.post('/admin/tournaments', async (request) => {
    requireAdmin(request);
    return s.tournaments.createByAdmin(parse(createTournamentSchema, request.body));
  });

  app.post<{ Params: IdParams }>('/admin/tournaments/:id/advance', async (request) => {
    requireAdmin(request);
    return s.tournaments.view(await s.lifecycle.advance(parseTournamentId(request.params.id)));
  });

  app.post<{ Params: IdParams }>('/admin/tournaments/:id/phase', async (request) => {
    requireAdmin(request);
    const { to } = parse(setPhaseSchema, request.body);
    return s.tournaments.view(await s.lifecycle.setPhase(parseTournamentId(request.params.id), to));
  });

  app.patch<{ Params: IdParams }>('/admin/tournaments/:id/schedule', async (request) => {
    requireAdmin(request);
    const { endsAt } = parse(scheduleSchema, request.body);
    const id = parseTournamentId(request.params.id);
    return s.tournaments.view(await s.lifecycle.reschedule(id, parseIsoDate(endsAt, 'endsAt')));
  });

  app.post<{ Params: IdParams }>('/admin/tournaments/:id/cancel', async (request) => {
    requireAdmin(request);
    const t = await s.tournaments.get(parseTournamentId(request.params.id));
    return s.tournaments.view(await s.lifecycle.cancel(t));
  });
}
