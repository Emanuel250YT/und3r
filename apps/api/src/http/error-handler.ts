import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { isAppRoute, sendAppShell } from '@/http/web-app';
import { DomainError, type ErrorCode } from '@/lib/errors';

export function errorBody(code: ErrorCode | string, message: string) {
  return { error: { code, message } };
}

function zodMessage(err: ZodError): string {
  return err.issues
    .slice(0, 5)
    .map((i) => (i.path.length > 0 ? `${i.path.join('.')}: ${i.message}` : i.message))
    .join('; ');
}

/**
 * Maps every failure to docs/API.md's error body. With `webDir` (the web
 * build), page loads of client-side routes get the app shell instead of a 404.
 */
export function registerErrorHandler(app: FastifyInstance, webDir: string | null = null): void {
  app.setErrorHandler((err: FastifyError | Error, request, reply) => {
    if (err instanceof DomainError) {
      return reply.status(err.status).send(errorBody(err.code, err.message));
    }
    if (err instanceof ZodError) {
      return reply.status(400).send(errorBody('invalid_request', zodMessage(err)));
    }
    const status = (err as FastifyError).statusCode ?? 500;
    if (status === 429) {
      return reply.status(429).send(errorBody('rate_limited', 'too many requests, slow down'));
    }
    if (status === 413) {
      return reply.status(400).send(errorBody('invalid_request', 'the upload is too large'));
    }
    if (status >= 400 && status < 500) {
      const code =
        status === 401 ? 'unauthorized' : status === 404 ? 'not_found' : 'invalid_request';
      return reply
        .status(status === 401 || status === 404 ? status : 400)
        .send(errorBody(code, err.message));
    }
    request.log.error({ err }, 'request failed');
    return reply.status(500).send(errorBody('internal', 'something went wrong'));
  });

  app.setNotFoundHandler((request, reply) => {
    if (webDir && isAppRoute(request)) return sendAppShell(reply, webDir);
    return reply
      .status(404)
      .send(errorBody('not_found', `no route for ${request.method} ${request.url}`));
  });
}
