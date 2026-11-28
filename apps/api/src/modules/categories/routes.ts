import { categoryInputSchema } from '@und3r/core';
import type { FastifyInstance } from 'fastify';
import { requireAdmin } from '@/http/auth';
import { parse } from '@/http/validate';
import type { CategoriesService } from '@/modules/categories/service';

export function categoryRoutes(app: FastifyInstance, categories: CategoriesService): void {
  app.get('/categories', async () => ({ items: await categories.list() }));

  app.post('/admin/categories', async (request) => {
    requireAdmin(request);
    return categories.create(parse(categoryInputSchema, request.body));
  });
}
