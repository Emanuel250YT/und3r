import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, setup, type TestContext } from '@test/helpers';

const SHELL = '<!doctype html><div id="root"></div>';
const HTML = { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };

describe('web app on the API origin (WEB_DIR)', () => {
  let ctx: TestContext;
  let webDir: string;

  beforeAll(async () => {
    webDir = mkdtempSync(join(tmpdir(), 'und3r-web-'));
    mkdirSync(join(webDir, 'assets'));
    writeFileSync(join(webDir, 'index.html'), SHELL);
    writeFileSync(join(webDir, 'assets', 'index-abc123.js'), 'console.log(1)');
    writeFileSync(join(webDir, 'manifest.webmanifest'), '{}');
    ctx = await setup({ env: { WEB_DIR: webDir } });
  });
  afterAll(async () => {
    await ctx.close();
    rmSync(webDir, { recursive: true, force: true });
  });

  it('serves the app shell at / and for client-side routes, revalidated on every load', async () => {
    for (const url of ['/', '/t/42/vote', '/u/luna?tab=works']) {
      const res = await call(ctx.app, 'GET', url, { headers: HTML });
      expect(res.statusCode, url).toBe(200);
      expect(res.body).toBe(SHELL);
      expect(res.headers['cache-control']).toBe('no-cache');
    }
  });

  it('caches hashed assets for a year and revalidates the rest', async () => {
    const asset = await call(ctx.app, 'GET', '/assets/index-abc123.js');
    expect(asset.statusCode).toBe(200);
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const manifest = await call(ctx.app, 'GET', '/manifest.webmanifest');
    expect(manifest.statusCode).toBe(200);
    expect(manifest.headers['cache-control']).toBe('no-cache');
  });

  it('keeps the API and missing files as JSON 404s', async () => {
    const health = await call(ctx.app, 'GET', '/v1/health');
    expect(health.json()).toEqual({ ok: true });
    for (const [url, headers] of [
      ['/v1/nope', HTML],
      ['/media/missing.png', HTML],
      ['/assets/missing.js', {}],
    ] as const) {
      const res = await call(ctx.app, 'GET', url, { headers });
      expect(res.statusCode, url).toBe(404);
      expect(res.json()).toMatchObject({ error: { code: 'not_found' } });
    }
  });
});
