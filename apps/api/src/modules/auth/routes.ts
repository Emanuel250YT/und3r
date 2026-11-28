import { challengeRequestSchema, verifyRequestSchema } from '@und3r/core';
import type { FastifyInstance } from 'fastify';
import { parse } from '@/http/validate';
import type { AuthService } from '@/modules/auth/service';

export function authRoutes(app: FastifyInstance, auth: AuthService, perMinute: number): void {
  const rateLimit = { max: perMinute, timeWindow: '1 minute' };

  app.post('/auth/challenge', { config: { rateLimit } }, async (request) => {
    const body = parse(challengeRequestSchema, request.body);
    return auth.challenge(body.address);
  });

  app.post('/auth/verify', { config: { rateLimit } }, async (request) => {
    const body = parse(verifyRequestSchema, request.body);
    return auth.verify(body.transaction);
  });
}
