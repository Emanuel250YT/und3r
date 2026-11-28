import { templateInputSchema } from '@und3r/core';
import type { FastifyInstance } from 'fastify';
import { requireAdmin } from '@/http/auth';
import { parse } from '@/http/validate';
import type { Services } from '@/services';

export function templateRoutes(app: FastifyInstance, s: Services): void {
  app.get('/admin/templates', async (request) => {
    requireAdmin(request);
    return { items: await s.templates.list() };
  });

  app.post('/admin/templates', async (request) => {
    requireAdmin(request);
    const template = await s.templates.create(parse(templateInputSchema, request.body));
    s.lifecycle.kick();
    return template;
  });

  app.patch<{ Params: { id: string } }>('/admin/templates/:id', async (request) => {
    requireAdmin(request);
    const patch = parse(templateInputSchema.partial(), request.body);
    // `.partial()` keeps the defaults of the full schema; apply only what was sent.
    const sent = Object.fromEntries(
      Object.entries(patch).filter(([k]) => k in (request.body as object)),
    );
    const template = await s.templates.update(request.params.id, sent);
    s.lifecycle.kick();
    return template;
  });
}
