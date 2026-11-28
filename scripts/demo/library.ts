/**
 * Real works for the ghosts: images and clips by other people (Creative Commons via Openverse
 * and Wikimedia Commons, the Mixkit Free License), picked by hand per category and theme in
 * library.json and credited in docs/demo-credits.md. Fetched when a ghost uploads.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { pick, type Rng } from '@/demo/art';
import library from '@/demo/library.json' with { type: 'json' };
import { run } from '@/demo/video';

export interface LibraryItem {
  url: string;
  title: string;
  creator: string;
  license: string;
  page: string;
  /** Seconds into the source video where the clip starts. */
  start?: number;
}

interface Pool {
  /** Themes (a regular expression) the pool is meant for; none = any theme. */
  match?: string;
  items: LibraryItem[];
}

const LIBRARY: Record<string, Pool[]> = library;
const AGENT = 'und3r-demo/1.0 (hackathon demo ghosts)';
const CLIP_SECONDS = 8;

/** Items handed out in this run, so a tournament never gets the same work twice. */
const handedOut = new Set<string>();

/** An unused item for the category, from the pools that match the theme first; null when none is left. */
export function libraryItem(r: Rng, category: string, theme: string): LibraryItem | null {
  if (process.env.UND3R_DEMO_ART === 'generated') return null;
  const pools = LIBRARY[category] ?? [];
  const ordered = [
    ...pools.filter((p) => p.match && new RegExp(p.match, 'i').test(theme)),
    ...pools.filter((p) => !p.match),
  ];
  for (const pool of ordered) {
    const free = pool.items.filter((item) => !handedOut.has(item.url));
    if (free.length > 0) {
      const item = pick(r, free);
      handedOut.add(item.url);
      return item;
    }
  }
  return null;
}

/** The item's image as a JPEG, at most 2048 px a side. */
export async function libraryImage(item: LibraryItem): Promise<Buffer> {
  const res = await fetch(item.url, {
    headers: { 'User-Agent': AGENT },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`${item.url} → ${res.status}`);
  return sharp(Buffer.from(await res.arrayBuffer()))
    .rotate()
    .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();
}

/** Eight seconds of the item's video from `start`: H.264, at most 640 px a side, no audio. */
export async function libraryClip(item: LibraryItem): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'und3r-clip-'));
  try {
    const out = join(dir, 'clip.mp4');
    await run('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-user_agent',
      AGENT,
      '-ss',
      String(item.start ?? 1),
      '-i',
      item.url,
      '-t',
      String(CLIP_SECONDS),
      '-an',
      '-vf',
      'scale=640:640:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '27',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      out,
    ]);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
