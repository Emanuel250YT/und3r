import { describe, expect, it } from 'vitest';
import { sniffImage, sniffVideo } from '@/media/formats';
import { parseTags } from '@/modules/entries/service';
import { mp4, png } from '@test/helpers';

const bytes = (...parts: (string | number[])[]) =>
  Buffer.concat(
    parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))),
  );

describe('format sniffing', () => {
  it('recognises images by their magic bytes', async () => {
    expect(sniffImage(await png())).toBe('png');
    expect(sniffImage(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(sniffImage(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '))).toBe('webp');
    expect(sniffImage(bytes('GIF89a'))).toBe('gif');
    expect(sniffImage(bytes('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull();
    expect(sniffImage(mp4())).toBeNull();
  });

  it('recognises videos by their magic bytes', () => {
    expect(sniffVideo(mp4())).toBe('mp4');
    expect(sniffVideo(bytes([0, 0, 0, 0x14], 'ftypqt  ', [0, 0, 0, 0]))).toBe('quicktime');
    expect(sniffVideo(bytes([0, 0, 0, 8], 'wide'))).toBe('quicktime');
    expect(sniffVideo(bytes([0x1a, 0x45, 0xdf, 0xa3, 0x01]))).toBe('webm');
    expect(sniffVideo(bytes('RIFF', [0, 0, 0, 0], 'AVI '))).toBeNull();
    expect(sniffVideo(Buffer.alloc(0))).toBeNull();
  });
});

describe('tags', () => {
  it('reads JSON arrays and comma or space lists, without #', () => {
    expect(parseTags(undefined)).toEqual([]);
    expect(parseTags('["noche", "#luz"]')).toEqual(['noche', 'luz']);
    expect(parseTags('#arte, tinta  papel')).toEqual(['arte', 'tinta', 'papel']);
    expect(() => parseTags('[not json')).toThrow();
  });
});
