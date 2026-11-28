import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

/** Paths that belong to the API, never to the web app. */
const API_PREFIXES = ['/v1/', '/media/'];

/**
 * Serves the web app's build (`WEB_DIR`, production): the app, `/v1` and
 * `/media` share one origin. Hashed files under `assets/` are cached for a
 * year; everything else is revalidated so a deploy shows up on the next load.
 */
export async function registerWebApp(app: FastifyInstance, root: string): Promise<void> {
  if (!existsSync(join(root, 'index.html'))) {
    throw new Error(`WEB_DIR: no index.html in ${root} (build the web app first)`);
  }
  await app.register(fastifyStatic, {
    root,
    prefix: '/',
    cacheControl: false,
    setHeaders: (reply, path) => {
      reply.header(
        'cache-control',
        path.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
    },
  });
}

/** Client-side routes (`/t/42/vote`, `/u/luna`): page loads that no file or API route matched. */
export function isAppRoute(request: FastifyRequest): boolean {
  return (
    (request.method === 'GET' || request.method === 'HEAD') &&
    !API_PREFIXES.some((prefix) => request.url.startsWith(prefix)) &&
    (request.headers.accept ?? '').includes('text/html')
  );
}

/** The app shell for a client-side route. */
export function sendAppShell(reply: FastifyReply, root: string): FastifyReply {
  return reply.sendFile('index.html', root);
}
