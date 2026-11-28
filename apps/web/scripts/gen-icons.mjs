// Writes public/favicon.svg and the PWA icons from the traced logo mark
// (src/components/brand/logo-paths.ts): `node apps/web/scripts/gen-icons.mjs`.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const web = fileURLToPath(new URL('../', import.meta.url));
const paths = readFileSync(`${web}src/components/brand/logo-paths.ts`, 'utf8');
const m = /MARK = \{ width: ([\d.]+), height: ([\d.]+), d: '([^']+)'/.exec(paths);
if (!m) throw new Error('MARK not found in logo-paths.ts');
const [w, h, d] = [Number(m[1]), Number(m[2]), m[3]];

/** The mark centred on a navy rounded square, `fill` of the square's height. */
function icon(size, fill, radius) {
  const scale = (size * fill) / h;
  const x = (size - w * scale) / 2;
  const y = (size - h * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" rx="${radius}" fill="#08213f"/><path transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(5)})" fill="#1a9bd3" fill-rule="evenodd" d="${d}"/></svg>`;
}

writeFileSync(`${web}public/favicon.svg`, icon(64, 0.72, 16));
for (const size of [192, 512]) {
  // maskable: full-bleed background, the mark inside the safe zone
  await sharp(Buffer.from(icon(size, 0.56, 0))).png().toFile(`${web}public/icon-${size}.png`);
}
console.log('favicon and icons written');
