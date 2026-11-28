import { createWriteStream } from 'node:fs';
import { mkdir, open, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { FastifyRequest } from 'fastify';
import { invalid } from '@/lib/errors';
import { MB } from '@/media/formats';
import type { MediaStorage } from '@/media/storage';

export interface UploadedFile {
  /** Temp file holding the bytes; call `discard` when done with it. */
  path: string;
  size: number;
  /** The first bytes, for format sniffing. */
  head: Buffer;
  discard(): Promise<void>;
}

export interface MultipartUpload {
  fields: Record<string, string>;
  file: UploadedFile | null;
}

const HEAD_BYTES = 64;

const tooLarge = (maxBytes: number) => invalid(`file: larger than ${Math.round(maxBytes / MB)} MB`);

/**
 * Reads a multipart request: text fields and at most one `file` part, which is
 * streamed to a temp file (never held in memory) and capped at `maxBytes`.
 */
export async function readMultipart(
  request: FastifyRequest,
  storage: MediaStorage,
  maxBytes: number,
): Promise<MultipartUpload> {
  if (!request.isMultipart()) throw invalid('expected a multipart/form-data body');
  const fields: Record<string, string> = {};
  let file: UploadedFile | null = null;
  try {
    const parts = request.parts({
      limits: { fileSize: maxBytes, files: 1, fields: 20, fieldSize: 16 * 1024 },
    });
    for await (const part of parts) {
      if (part.type === 'field') {
        if (typeof part.value === 'string') fields[part.fieldname] = part.value;
        continue;
      }
      if (part.fieldname !== 'file' || file) {
        part.file.resume();
        continue;
      }
      const path = storage.tempPath();
      await mkdir(dirname(path), { recursive: true });
      file = { path, size: 0, head: Buffer.alloc(0), discard: () => rm(path, { force: true }) };
      await pipeline(part.file, createWriteStream(path));
      if (part.file.truncated) throw tooLarge(maxBytes);
      file.size = part.file.bytesRead;
      file.head = await readHead(path);
    }
  } catch (err) {
    await file?.discard();
    if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') throw tooLarge(maxBytes);
    throw err;
  }
  return { fields, file };
}

async function readHead(path: string): Promise<Buffer> {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}
