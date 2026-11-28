import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { UserRow } from '@/db/schema';
import { forbidden, unauthorized } from '@/lib/errors';
import type { AuthService } from '@/modules/auth/service';

declare module 'fastify' {
  interface FastifyRequest {
    /** The signed-in user, or null. */
    user: UserRow | null;
  }
}

/** Resolves `Authorization: Bearer <token>` on every request (invalid tokens mean signed out). */
export function registerAuth(app: FastifyInstance, auth: AuthService): void {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (request) => {
    const header = request.headers.authorization;
    if (header && /^bearer /i.test(header)) {
      request.user = await auth.authenticate(header.slice(7).trim());
    }
  });
}

export function requireUser(request: FastifyRequest): UserRow {
  if (!request.user) throw unauthorized();
  return request.user;
}

export function requireAdmin(request: FastifyRequest): UserRow {
  const user = requireUser(request);
  if (user.role !== 'admin') throw forbidden('admins only');
  return user;
}
