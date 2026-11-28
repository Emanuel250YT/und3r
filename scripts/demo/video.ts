/**
 * Short looping clips for the video categories, in the app's cartoon style:
 * a dancer (dance), a spinning record with an equaliser (music video) and a
 * bouncing character over scrolling hills (animation). Frames are SVG
 * rendered by sharp, encoded to H.264 by ffmpeg (must be on PATH). Every
 * motion is periodic over the loop, so the clip repeats seamlessly.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { between, circle, ellipse, pick, rect, seeded, type Rng } from '@/demo/art';

export type ClipKind = 'dance' | 'music' | 'bounce';

const W = 540;
const H = 960;
const FPS = 16;
const FRAMES = 48; // a 3 s loop, played twice per file
const INK = '#08213f';
const TAU = Math.PI * 2;

const n = (v: number) => Math.round(v * 10) / 10;
const doc = (body: string, defs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${defs}</defs>${body}</svg>`;
const ink = (width: number) =>
  `stroke="${INK}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"`;

const BACKDROPS = [
  ['#ffdde8', '#ff9fb2'],
  ['#dcf1fc', '#7ad3f5'],
  ['#e7e2ff', '#b9b3f5'],
  ['#fff1bd', '#ffc53d'],
  ['#d6f8e8', '#3ddc97'],
  ['#ffe4d4', '#ff8a5c'],
];
const SKINS = ['#f6d0b1', '#eab68f', '#d49a6a', '#b97a56', '#8d5a3b', '#5e3a24'];
const CLOTHES = ['#1a9bd3', '#3ddc97', '#ff5a7e', '#ffc53d', '#7a6fd6', '#ff8a5c', '#08213f'];

/** A limb from `from`, two segments, angles in radians (0 = down). */
function limb(
  from: [number, number],
  a1: number,
  a2: number,
  len: number,
  color: string,
  width: number,
) {
  const elbow: [number, number] = [from[0] + Math.sin(a1) * len, from[1] + Math.cos(a1) * len];
  const hand: [number, number] = [
    elbow[0] + Math.sin(a1 + a2) * len,
    elbow[1] + Math.cos(a1 + a2) * len,
  ];
  const d = `M${n(from[0])} ${n(from[1])}L${n(elbow[0])} ${n(elbow[1])}L${n(hand[0])} ${n(hand[1])}`;
  return {
    hand,
    svg: `<path d="${d}" fill="none" ${ink(width + 12)}/><path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"/>`,
  };
}

function danceFrame(r: Rng, t: number): string {
  const [light, strong] = pick(r, BACKDROPS);
  const skin = pick(r, SKINS);
  const shirt = pick(r, CLOTHES);
  const pants = pick(
    r,
    CLOTHES.filter((c) => c !== shirt),
  );
  const move = Math.floor(r() * 3);
  const sparkles = Array.from({ length: 8 }, () => [r() * W, r() * H * 0.6, r()] as const);
  const rays = Array.from({ length: 12 }, (_, i) => {
    const a0 = (i / 12) * TAU + t * (TAU / 12);
    const a1 = a0 + TAU / 24;
    const R = 900;
    return i % 2
      ? ''
      : `<path d="M270 520L${n(270 + Math.cos(a0) * R)} ${n(520 + Math.sin(a0) * R)}L${n(270 + Math.cos(a1) * R)} ${n(520 + Math.sin(a1) * R)}Z" fill="${strong}" opacity="0.45"/>`;
  }).join('');
  const beat = Math.floor(t * 8) % 2;
  let floor = '';
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 3; j++)
      floor += `<path d="${rect(i * 90, 780 + j * 60, 90, 60)}" fill="${(i + j + beat) % 2 ? strong : light}"/>`;
  const bounce = Math.abs(Math.sin(TAU * t * 2)) * 26;
  const hipY = 620 - bounce;
  const sway = Math.sin(TAU * t) * (move === 2 ? 40 : 14);
  const hip: [number, number] = [270 + sway, hipY];
  const swing = (k: number, ph: number) => Math.sin(TAU * (t * k + ph));
  // angles for the right side (positive = outwards); the left side mirrors them
  const arms = [0, 0.5].map((ph) =>
    move === 0
      ? [Math.PI * 0.8 + swing(2, ph) * 0.25, -0.5 + swing(2, ph + 0.25) * 0.5]
      : move === 1
        ? [Math.PI * (0.3 + 0.55 * Math.max(0, swing(1, ph))), 0.2]
        : [0.5 + swing(2, ph) * 0.4, -1.4],
  );
  const legs = [0, 0.5].map((ph) => [0.15 + swing(2, ph) * 0.2, -Math.max(0, swing(2, ph)) * 0.6]);
  const shoulderY = hipY - 150;
  const side = (i: number) => (i ? 1 : -1);
  const legSvg = legs
    .map(
      ([a1, a2], i) =>
        limb([hip[0] + side(i) * 26, hipY], side(i) * a1, side(i) * a2, 85, pants, 34).svg,
    )
    .join('');
  const armSvg = arms
    .map(
      ([a1, a2], i) =>
        limb([hip[0] + side(i) * 52, shoulderY + 10], side(i) * a1, side(i) * a2, 70, skin, 24).svg,
    )
    .join('');
  const headY = shoulderY - 70;
  const twinkle = sparkles
    .map(([x, y, ph]) => {
      const o = 0.5 + 0.5 * Math.sin(TAU * (t * 2 + ph));
      return `<path d="M${n(x)} ${n(y - 16)}L${n(x + 5)} ${n(y - 5)}L${n(x + 16)} ${n(y)}L${n(x + 5)} ${n(y + 5)}L${n(x)} ${n(y + 16)}L${n(x - 5)} ${n(y + 5)}L${n(x - 16)} ${n(y)}L${n(x - 5)} ${n(y - 5)}Z" fill="#ffffff" opacity="${n(o)}"/>`;
    })
    .join('');
  return doc(
    `<rect width="${W}" height="${H}" fill="${light}"/>${rays}${twinkle}${floor}` +
      `<path d="${ellipse(hip[0], 812, 90 - bounce, 16)}" fill="${INK}" opacity="0.25"/>` +
      legSvg +
      `<path d="M${n(hip[0] - 60)} ${n(shoulderY)}h120l-14 ${n(hipY - shoulderY + 10)}h-92Z" fill="${shirt}" ${ink(8)}/>` +
      armSvg +
      `<path d="${circle(hip[0], headY, 56)}" fill="${skin}" ${ink(8)}/>` +
      `<path d="M${n(hip[0] - 58)} ${n(headY - 6)}C${n(hip[0] - 56)} ${n(headY - 76)} ${n(hip[0] + 56)} ${n(headY - 76)} ${n(hip[0] + 58)} ${n(headY - 6)}C${n(hip[0] + 30)} ${n(headY - 30)} ${n(hip[0] - 30)} ${n(headY - 30)} ${n(hip[0] - 58)} ${n(headY - 6)}Z" fill="${INK}"/>` +
      `<path d="M${n(hip[0] - 30)} ${n(headY + 4)}q10 -10 20 0M${n(hip[0] + 10)} ${n(headY + 4)}q10 -10 20 0M${n(hip[0] - 16)} ${n(headY + 24)}q16 14 32 0" fill="none" ${ink(6)}/>`,
  );
}

function musicFrame(r: Rng, t: number): string {
  const [light, strong] = pick(r, BACKDROPS);
  const label = pick(r, CLOTHES);
  const bars = Array.from({ length: 12 }, () => [1 + Math.floor(r() * 3), r()] as const);
  const notes = Array.from(
    { length: 6 },
    () => [r() * W, r() * H, r() < 0.5 ? strong : label] as const,
  );
  const pulse = 1 + 0.06 * Math.sin(TAU * t * 4);
  let rings = '';
  for (let k = 1; k <= 3; k++)
    rings += `<path d="${circle(270, 380, 210 * k * 0.55 * pulse + 60)}" fill="none" stroke="${strong}" stroke-width="10" opacity="${0.5 / k}"/>`;
  let grooves = '';
  for (let k = 0; k < 6; k++)
    grooves += `<path d="${circle(270, 380, 80 + k * 15)}" fill="none" stroke="#ffffff" stroke-opacity="0.12" stroke-width="2"/>`;
  const spin = TAU * t * 2;
  const mark = `<path d="${circle(270 + Math.cos(spin) * 38, 380 + Math.sin(spin) * 38, 10)}" fill="${INK}"/>`;
  const shine = `<path d="M${n(270 + Math.cos(spin + 0.4) * 150)} ${n(380 + Math.sin(spin + 0.4) * 150)}A150 150 0 0 1 ${n(270 + Math.cos(spin + 1.1) * 150)} ${n(380 + Math.sin(spin + 1.1) * 150)}" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="8" stroke-linecap="round"/>`;
  const barSvg = bars
    .map(([k, ph], i) => {
      const h = 50 + 200 * Math.abs(Math.sin(TAU * (t * k + ph)));
      return `<path d="${rect(30 + i * 41, 900 - h, 30, h)}" fill="${i % 2 ? strong : label}" ${ink(5)}/>`;
    })
    .join('');
  const noteSvg = notes
    .map(([x, y0, color]) => {
      const y = (((y0 - t * H) % H) + H) % H;
      return `<path d="${ellipse(x, y, 16, 12)}" fill="${color}" ${ink(4)}/><path d="M${n(x + 14)} ${n(y)}V${n(y - 60)}l26 12" fill="none" ${ink(5)}/>`;
    })
    .join('');
  return doc(
    `<rect width="${W}" height="${H}" fill="${light}"/>${rings}${noteSvg}` +
      `<path d="${circle(270, 380, 175)}" fill="${INK}"/>${grooves}${shine}` +
      `<path d="${circle(270, 380, 62)}" fill="${label}" ${ink(5)}/>${mark}<path d="${circle(270, 380, 8)}" fill="${light}"/>` +
      barSvg,
  );
}

function bounceFrame(r: Rng, t: number): string {
  const [light, strong] = pick(r, BACKDROPS);
  const body = pick(
    r,
    CLOTHES.filter((c) => c !== INK),
  );
  const hills = pick(r, ['#3ddc97', '#7ad3f5', '#b9b3f5', '#ffb3c7']);
  const cloudYs = Array.from({ length: 3 }, () => between(r, 90, 300));
  const hops = 2 + Math.floor(r() * 2);
  const ground = 760;
  // hills and clouds scroll one screen per loop, drawn twice for the wrap
  let scenery = '';
  for (const offset of [0, W]) {
    const x0 = offset - t * W;
    scenery += `<path d="M${n(x0)} ${ground + 20}Q${n(x0 + W * 0.25)} ${ground - 120} ${n(x0 + W * 0.5)} ${ground + 20}T${n(x0 + W)} ${ground + 20}V${H}H${n(x0)}Z" fill="${hills}" opacity="0.6"/>`;
    cloudYs.forEach((y, i) => {
      const cx = x0 + ((i + 0.5) / 3) * W;
      scenery += `<path d="${ellipse(cx, y, 60, 22)}${ellipse(cx + 26, y - 16, 34, 26)}" fill="#ffffff" opacity="0.9"/>`;
    });
  }
  const p = (t * hops) % 1;
  const height = 4 * p * (1 - p);
  const R = 70;
  const squash = p < 0.08 || p > 0.92 ? 0.78 : 1 + 0.1 * Math.sin(Math.PI * height);
  const rx = R / Math.sqrt(squash);
  const ry = R * squash;
  const cy = ground - ry - height * 380;
  const look = Math.sin(TAU * t * hops) * 6;
  return doc(
    `<rect width="${W}" height="${H}" fill="${light}"/>${scenery}` +
      `<path d="${rect(0, ground, W, H - ground)}" fill="${strong}"/>` +
      `<path d="${ellipse(270, ground + 10, 70 * (1 - height * 0.5), 14)}" fill="${INK}" opacity="${n(0.3 - height * 0.15)}"/>` +
      `<path d="${ellipse(270, cy, rx, ry)}" fill="${body}" ${ink(8)}/>` +
      `<path d="${circle(250 + look, cy - ry * 0.15, 13)}${circle(294 + look, cy - ry * 0.15, 13)}" fill="#ffffff" ${ink(5)}/>` +
      `<path d="${circle(253 + look, cy - ry * 0.12, 6)}${circle(297 + look, cy - ry * 0.12, 6)}" fill="${INK}"/>` +
      `<path d="M${n(254 + look)} ${n(cy + ry * 0.25)}q18 ${n(14 * squash)} 36 0" fill="none" ${ink(6)}/>`,
  );
}

const FRAME: Record<ClipKind, (r: Rng, t: number) => string> = {
  dance: danceFrame,
  music: musicFrame,
  bounce: bounceFrame,
};

/** Runs a tool (ffmpeg), rejecting with the tail of its stderr. */
export function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => (err += String(d)));
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}: ${err.slice(-400)}`)),
    );
  });
}

/** An mp4 clip (540×960, 6 s, no audio), deterministic per seed. */
export async function clip(kind: ClipKind, seed: string): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'und3r-clip-'));
  try {
    for (let i = 0; i < FRAMES; i++) {
      // a fresh generator per frame: the same constants, a different t
      const svg = FRAME[kind](seeded(`${kind}:${seed}`), i / FRAMES);
      await writeFile(
        join(dir, `f${String(i).padStart(3, '0')}.png`),
        await sharp(Buffer.from(svg)).png().toBuffer(),
      );
    }
    const out = join(dir, 'clip.mp4');
    await run('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-framerate',
      String(FPS),
      '-i',
      join(dir, 'f%03d.png'),
      '-vf',
      `loop=loop=1:size=${FRAMES}:start=0`,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '28',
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
