import { updateMeSchema, userQuerySchema } from '@und3r/core';
import type { FastifyInstance } from 'fastify';
import { requireUser } from '@/http/auth';
import { parse } from '@/http/validate';
import type { Services } from '@/services';

export function userRoutes(app: FastifyInstance, s: Services): void {
  app.get('/me', async (request) => s.users.me(requireUser(request)));

  app.patch('/me', async (request) => {
    const user = requireUser(request);
    return s.users.update(user, parse(updateMeSchema, request.body));
  });

  app.post('/me/avatar', async (request) => {
    const user = requireUser(request);
    return s.users.setAvatar(user, request);
  });

  app.get('/users', async (request) => {
    const { q } = parse(userQuerySchema, request.query);
    return { items: await s.users.search(q) };
  });

  app.get<{ Params: { handle: string } }>('/users/:handle', async (request) =>
    s.users.profile(request.params.handle),
  );
}
