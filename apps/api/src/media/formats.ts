import sharp from 'sharp';

/**
 * Upload formats, recognised by their magic bytes (never by the declared
 * mimetype), and the image re-encoding: webp, oriented, metadata stripped.
 */

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'gif';
export type VideoFormat = 'mp4' | 'quicktime' | 'webm';

export const MB = 1024 * 1024;
export const IMAGE_MAX_BYTES = 15 * MB;
export const VIDEO_MAX_BYTES = 150 * MB;
export const AVATAR_MAX_BYTES = 5 * MB;
export const IMAGE_MAX_SIDE = 2048;
export const AVATAR_SIDE = 256;

export const VIDEO_EXTENSIONS: Record<VideoFormat, string> = {
  mp4: 'mp4',
  quicktime: 'mov',
  webm: 'webm',
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const EBML_SIGNATURE = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);

const ascii = (head: Buffer, start: number, end: number) =>
  head.subarray(start, end).toString('latin1');

export function sniffImage(head: Buffer): ImageFormat | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (head.length >= 8 && head.subarray(0, 8).equals(PNG_SIGNATURE)) return 'png';
  if (head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') {
    return 'webp';
  }
  if (head.length >= 6 && /^GIF8[79]a$/.test(ascii(head, 0, 6))) return 'gif';
  return null;
}

/** Atoms a QuickTime file may start with when it has no `ftyp` box. */
const QUICKTIME_ATOMS = new Set(['moov', 'mdat', 'wide', 'free', 'skip', 'pnot']);

export function sniffVideo(head: Buffer): VideoFormat | null {
  if (head.length >= 4 && head.subarray(0, 4).equals(EBML_SIGNATURE)) return 'webm';
  if (head.length >= 12 && ascii(head, 4, 8) === 'ftyp') {
    // ISO base media: the `qt  ` brand is QuickTime, every other brand is mp4.
    return ascii(head, 8, 12) === 'qt  ' ? 'quicktime' : 'mp4';
  }
  if (head.length >= 8 && QUICKTIME_ATOMS.has(ascii(head, 4, 8))) return 'quicktime';
  return null;
}

/** Re-encodes an image to webp, at most `IMAGE_MAX_SIDE` px a side, oriented, metadata stripped. */
export async function encodeImage(input: Buffer | string, format: ImageFormat): Promise<Buffer> {
  const animated = format === 'gif' || format === 'webp';
  return sharp(input, { animated, limitInputPixels: 100_000_000 })
    .autoOrient()
    .resize(IMAGE_MAX_SIDE, IMAGE_MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 86 })
    .toBuffer();
}

/** A square 256 px webp avatar. */
export async function encodeAvatar(input: Buffer | string): Promise<Buffer> {
  return sharp(input, { limitInputPixels: 100_000_000 })
    .autoOrient()
    .resize(AVATAR_SIDE, AVATAR_SIDE, { fit: 'cover', position: 'attention' })
    .webp({ quality: 85 })
    .toBuffer();
}
