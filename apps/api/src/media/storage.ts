import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, normalize, sep } from 'node:path';

/** Where uploaded media lives. URLs are relative (`/media/...`) and served by the API. */
export interface MediaStorage {
  /** Stores `data` under `key` and returns its URL. */
  put(key: string, data: Buffer): Promise<string>;
  /** Moves a local file (an upload's temp file) under `key` and returns its URL. */
  putFile(key: string, path: string): Promise<string>;
  delete(key: string): Promise<void>;
  /** A fresh path for an upload's temp file. */
  tempPath(): string;
}

export const MEDIA_URL_PREFIX = '/media/';

/** Files on the local disk (`.data/media`), served at `/media/` by @fastify/static. */
export class LocalDiskStorage implements MediaStorage {
  constructor(readonly root: string) {
    mkdirSync(root, { recursive: true });
  }

  async put(key: string, data: Buffer): Promise<string> {
    const path = this.pathOf(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
    return MEDIA_URL_PREFIX + key;
  }

  async putFile(key: string, source: string): Promise<string> {
    const path = this.pathOf(key);
    await mkdir(dirname(path), { recursive: true });
    try {
      await rename(source, path);
    } catch {
      await copyFile(source, path);
      await rm(source, { force: true });
    }
    return MEDIA_URL_PREFIX + key;
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }

  tempPath(): string {
    return join(this.root, 'tmp', randomBytes(12).toString('hex'));
  }

  private pathOf(key: string): string {
    const path = normalize(join(this.root, key));
    if (!path.startsWith(normalize(this.root) + sep)) throw new Error(`bad media key: ${key}`);
    return path;
  }
}
