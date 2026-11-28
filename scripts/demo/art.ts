/**
 * Procedural artwork for the demo ghosts, deterministic per seed: scenes (a
 * night city, a landscape, a portrait, a creature…) drawn in a few hands (ink
 * on paper, flat, flat with outlines, painterly), 3D-looking renders, cartoon
 * avatars and colour-graded photos. Everything is SVG rendered by sharp.
 */
import sharp, { type OverlayOptions } from 'sharp';

export type Rng = () => number;

/** mulberry32 seeded from an FNV-1a hash of the seed. */
export function seeded(seed: string): Rng {
  let a = 2166136261;
  for (const ch of seed) a = Math.imul(a ^ ch.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const pick = <T>(r: Rng, items: readonly T[]): T => items[Math.floor(r() * items.length)];
export const between = (r: Rng, a: number, b: number) => a + r() * (b - a);

// --- geometry ---------------------------------------------------------------------------

type Pt = [number, number];
const n = (v: number) => Math.round(v * 10) / 10;

export const circle = (x: number, y: number, r: number) =>
  `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`;
export const ellipse = (x: number, y: number, rx: number, ry: number) =>
  `M${n(x - rx)} ${n(y)}a${n(rx)} ${n(ry)} 0 1 0 ${n(2 * rx)} 0a${n(rx)} ${n(ry)} 0 1 0 ${n(-2 * rx)} 0Z`;
export const rect = (x: number, y: number, w: number, h: number) =>
  `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`;
export const poly = (pts: Pt[], close = true) =>
  'M' + pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L') + (close ? 'Z' : '');
export const line = (x1: number, y1: number, x2: number, y2: number) =>
  `M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}`;
export const heart = (x: number, y: number, s: number) =>
  `M${n(x)} ${n(y + s * 0.9)}C${n(x - s * 1.7)} ${n(y - s * 0.1)} ${n(x - s * 0.9)} ${n(y - s * 1.25)} ${n(x)} ${n(y - s * 0.42)}` +
  `C${n(x + s * 0.9)} ${n(y - s * 1.25)} ${n(x + s * 1.7)} ${n(y - s * 0.1)} ${n(x)} ${n(y + s * 0.9)}Z`;

function rotate(pts: Pt[], cx: number, cy: number, angle: number): Pt[] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return pts.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
}

/** Catmull-Rom through the points, as cubic Béziers. */
export function smooth(pts: Pt[], closed: boolean): string {
  const len = pts.length;
  const at = (i: number) =>
    closed ? pts[(i + len) % len] : pts[Math.max(0, Math.min(len - 1, i))];
  let d = `M${n(pts[0][0])} ${n(pts[0][1])}`;
  for (let i = 0; i < (closed ? len : len - 1); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d +=
      `C${n(p1[0] + (p2[0] - p0[0]) / 6)} ${n(p1[1] + (p2[1] - p0[1]) / 6)} ` +
      `${n(p2[0] - (p3[0] - p1[0]) / 6)} ${n(p2[1] - (p3[1] - p1[1]) / 6)} ${n(p2[0])} ${n(p2[1])}`;
  }
  return closed ? d + 'Z' : d;
}

export function blob(r: Rng, x: number, y: number, radius: number, points = 8, wobble = 0.22) {
  const pts: Pt[] = [];
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const rr = radius * (1 - wobble + r() * wobble * 2);
    pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
  }
  return smooth(pts, true);
}

/** A wavy edge at `top`, filled down past the bottom. */
function band(r: Rng, top: number, amp: number, W: number, H: number, waves = 2.5): string {
  const pts: Pt[] = [];
  const phase = r() * Math.PI * 2;
  for (let i = 0; i <= 8; i++) {
    const x = (i / 8) * (W + 80) - 40;
    pts.push([
      x,
      top + Math.sin(phase + (i / 8) * Math.PI * waves) * amp + (r() - 0.5) * amp * 0.5,
    ]);
  }
  return smooth(pts, false) + `L${W + 40} ${H + 40}L-40 ${H + 40}Z`;
}

function ridge(r: Rng, base: number, height: number, W: number, H: number, peaks: number): string {
  const pts: Pt[] = [[-40, base]];
  const step = (W + 80) / (peaks * 2);
  for (let i = 1; i < peaks * 2; i++) {
    const x = -40 + i * step + (r() - 0.5) * step * 0.6;
    const y = i % 2 ? base - height * (0.55 + r() * 0.45) : base - height * r() * 0.35;
    pts.push([x, y]);
  }
  pts.push([W + 40, base], [W + 40, H + 40], [-40, H + 40]);
  return poly(pts);
}

function cloud(r: Rng, x: number, y: number, w: number): string {
  const pts: Pt[] = [];
  const bumps = 4 + Math.floor(r() * 3);
  for (let i = 0; i <= bumps; i++) {
    const t = i / bumps;
    pts.push([x - w / 2 + t * w, y - Math.sin(t * Math.PI) * w * (0.18 + r() * 0.14)]);
  }
  pts.push([x + w / 2, y + w * 0.08], [x - w / 2, y + w * 0.08]);
  return smooth(pts, true);
}

// --- palettes ----------------------------------------------------------------------------

export interface Palette {
  sky: [string, string];
  far: string;
  mid: string;
  near: string;
  dark: string;
  light: string;
  accent: string;
  white: string;
  skin: string;
}
type Tone = Exclude<keyof Palette, 'sky'> | 'sky';

const SKINS = ['#f6d0b1', '#eab68f', '#d49a6a', '#b97a56', '#8d5a3b', '#5e3a24'];

const PALETTES = {
  night: [
    {
      sky: ['#0b1736', '#2a3a7a'],
      far: '#33498f',
      mid: '#22336b',
      near: '#121d42',
      dark: '#0a1230',
      light: '#ffd76a',
      accent: '#ff6f9f',
      white: '#e8eeff',
      skin: '',
    },
    {
      sky: ['#1a0f3a', '#5a2d82'],
      far: '#6b3fa0',
      mid: '#3e2370',
      near: '#22124a',
      dark: '#140a2e',
      light: '#ffe08a',
      accent: '#3ddcc6',
      white: '#f1e9ff',
      skin: '',
    },
    {
      sky: ['#06213f', '#1a6fa8'],
      far: '#1b5f96',
      mid: '#123f6b',
      near: '#08213f',
      dark: '#04142a',
      light: '#ffc53d',
      accent: '#3ddc97',
      white: '#dcf1fc',
      skin: '',
    },
  ],
  day: [
    {
      sky: ['#bfe6ff', '#fff4d6'],
      far: '#9db7e6',
      mid: '#86cfa4',
      near: '#3f9470',
      dark: '#24425e',
      light: '#ffd23f',
      accent: '#ff7b5c',
      white: '#ffffff',
      skin: '',
    },
    {
      sky: ['#ffd9c2', '#fff3e0'],
      far: '#e6a3b5',
      mid: '#f2b880',
      near: '#c0645a',
      dark: '#4a2c40',
      light: '#fff1a8',
      accent: '#5b8def',
      white: '#fffaf3',
      skin: '',
    },
    {
      sky: ['#d8f3ef', '#fdf7e3'],
      far: '#a7d7c5',
      mid: '#74b49b',
      near: '#2e7d6b',
      dark: '#1d3b45',
      light: '#ffcf56',
      accent: '#ef6f6c',
      white: '#ffffff',
      skin: '',
    },
    {
      sky: ['#e7e2ff', '#ffe4ef'],
      far: '#b9b3f5',
      mid: '#ffb3c7',
      near: '#7a6fd6',
      dark: '#2f2a63',
      light: '#fff1bd',
      accent: '#3ddc97',
      white: '#ffffff',
      skin: '',
    },
  ],
  sunset: [
    {
      sky: ['#ff8a65', '#ffd59e'],
      far: '#c06c84',
      mid: '#6c5b7b',
      near: '#355c7d',
      dark: '#1f2d4a',
      light: '#fff3b0',
      accent: '#f8b195',
      white: '#fff6ee',
      skin: '',
    },
    {
      sky: ['#f45d7a', '#ffc371'],
      far: '#b33f74',
      mid: '#7a2d6e',
      near: '#3c1e5a',
      dark: '#1e0f33',
      light: '#ffeaa0',
      accent: '#3fd0d4',
      white: '#fff1f1',
      skin: '',
    },
  ],
  synth: [
    {
      sky: ['#14002e', '#ff3d7f'],
      far: '#6a2c91',
      mid: '#3a1166',
      near: '#12002b',
      dark: '#0a0018',
      light: '#ffe66d',
      accent: '#00f5d4',
      white: '#ffd6f5',
      skin: '',
    },
    {
      sky: ['#000f2e', '#00a6c7'],
      far: '#3a2fb0',
      mid: '#1f1a6e',
      near: '#0b0a33',
      dark: '#05041a',
      light: '#fff07a',
      accent: '#ff4fd8',
      white: '#c7f9ff',
      skin: '',
    },
  ],
  ocean: [
    {
      sky: ['#8be0ff', '#0a2a5e'],
      far: '#4fb3e0',
      mid: '#2a7ab8',
      near: '#174f8a',
      dark: '#0a2448',
      light: '#fff2a8',
      accent: '#ff5a7e',
      white: '#e9fbff',
      skin: '',
    },
    {
      sky: ['#a8f0e0', '#0d3b4f'],
      far: '#5ccfb8',
      mid: '#2a9d8f',
      near: '#1d6670',
      dark: '#0d3340',
      light: '#ffe08a',
      accent: '#ff7aa2',
      white: '#effffb',
      skin: '',
    },
  ],
  pop: [
    {
      sky: ['#fff1bd', '#ffe4d4'],
      far: '#ffb3c7',
      mid: '#7ad3f5',
      near: '#5b5fef',
      dark: '#08213f',
      light: '#ffffff',
      accent: '#ff5a5f',
      white: '#ffffff',
      skin: '',
    },
    {
      sky: ['#d6f8e8', '#dcf1fc'],
      far: '#9fe3c7',
      mid: '#ffc53d',
      near: '#1a9bd3',
      dark: '#08213f',
      light: '#fff9e6',
      accent: '#ff5a7e',
      white: '#ffffff',
      skin: '',
    },
    {
      sky: ['#ffe1e9', '#e7e2ff'],
      far: '#c6b8ff',
      mid: '#ff9fb2',
      near: '#6a4cff',
      dark: '#1d1540',
      light: '#fff4b8',
      accent: '#1fc2e0',
      white: '#ffffff',
      skin: '',
    },
  ],
} satisfies Record<string, (Omit<Palette, 'sky'> & { sky: string[] })[]>;
type PaletteSet = keyof typeof PALETTES;

function palette(r: Rng, set: PaletteSet): Palette {
  const p = pick(r, PALETTES[set]);
  return { ...p, sky: [p.sky[0], p.sky[1]], skin: pick(r, SKINS) };
}

// --- scenes -------------------------------------------------------------------------------

interface Item {
  d: string;
  tone: Tone;
  /** Stroke width: an open line instead of a filled shape. */
  stroke?: number;
  opacity?: number;
  /** Small marks (stars, windows): never outlined. */
  detail?: boolean;
}

class Scene {
  items: Item[] = [];
  constructor(
    readonly r: Rng,
    readonly W: number,
    readonly H: number,
  ) {}
  fill(d: string, tone: Tone, opts: { opacity?: number; detail?: boolean } = {}) {
    this.items.push({ d, tone, ...opts });
  }
  line(d: string, tone: Tone, width: number, opacity?: number) {
    this.items.push({ d, tone, stroke: width, opacity });
  }
}

export const SCENES = [
  'city',
  'landscape',
  'sea',
  'portrait',
  'faceless',
  'creature',
  'future',
  'depth',
  'wind',
  'abstract',
] as const;
export type SceneName = (typeof SCENES)[number];

const SCENE_PALETTES: Record<SceneName, PaletteSet[]> = {
  city: ['night'],
  landscape: ['day', 'sunset', 'day'],
  sea: ['day', 'sunset', 'ocean'],
  portrait: ['pop', 'day', 'sunset'],
  faceless: ['pop', 'day', 'sunset'],
  creature: ['pop', 'day', 'synth'],
  future: ['synth'],
  depth: ['ocean'],
  wind: ['day', 'sunset', 'pop'],
  abstract: ['pop', 'day', 'sunset', 'synth'],
};

function stars(s: Scene, count: number, maxY: number) {
  for (let i = 0; i < count; i++)
    s.fill(circle(s.r() * s.W, s.r() * maxY, between(s.r, 1.5, 3.5)), 'white', {
      opacity: 0.8,
      detail: true,
    });
}

function city(s: Scene) {
  const { r, W, H } = s;
  const ground = H * between(r, 0.8, 0.86);
  stars(s, 45, H * 0.5);
  const mx = between(r, 0.15, 0.85) * W;
  const my = between(r, 0.1, 0.22) * H;
  const mr = between(r, 55, 100);
  s.fill(circle(mx, my, mr), 'light');
  if (r() < 0.5) s.fill(circle(mx + mr * 0.4, my - mr * 0.2, mr * 0.85), 'sky');
  for (let x = -20; x < W;) {
    const w = between(r, 60, 130);
    const h = between(r, 0.25, 0.55) * H;
    s.fill(rect(x, ground - h, w, h + 10), 'far');
    if (r() < 0.25)
      s.line(line(x + w / 2, ground - h, x + w / 2, ground - h - between(r, 30, 80)), 'far', 5);
    x += w + between(r, -10, 6);
  }
  for (let x = -30; x < W;) {
    const w = between(r, 110, 220);
    const h = between(r, 0.18, 0.42) * H;
    const top = ground - h;
    if (r() < 0.3)
      s.fill(
        poly([
          [x, top + 2],
          [x + w / 2, top - between(r, 30, 70)],
          [x + w, top + 2],
        ]),
        'near',
      );
    s.fill(rect(x, top, w, h + 10), 'near');
    const cols = Math.max(2, Math.floor((w - 24) / 34));
    const rows = Math.floor((h - 30) / 46);
    const cw = (w - 24) / cols;
    for (let row = 0; row < rows; row++)
      for (let c = 0; c < cols; c++)
        if (r() < 0.38)
          s.fill(rect(x + 12 + c * cw + cw * 0.2, top + 22 + row * 46, cw * 0.6, 24), 'light', {
            detail: true,
          });
    x += w + between(r, 4, 30);
  }
  s.fill(rect(-10, ground, W + 20, H - ground + 10), 'dark');
  const lane = ground + (H - ground) * 0.5;
  for (let x = 20; x < W; x += 110) s.line(line(x, lane, x + 60, lane), 'light', 6);
  if (r() < 0.35)
    for (let i = 0; i < 70; i++) {
      const x = r() * W;
      const y = r() * H;
      s.line(line(x, y, x - 8, y + 34), 'white', 2, 0.5);
    }
}

function tree(s: Scene, x: number, y: number, size: number) {
  const { r } = s;
  if (r() < 0.5) {
    s.line(line(x, y, x, y - size * 0.9), 'dark', size * 0.12);
    s.fill(
      blob(r, x, y - size * 1.05, size * 0.5, 7, 0.15),
      pick(r, ['mid', 'dark', 'accent'] as const),
    );
  } else {
    s.line(line(x, y, x, y - size * 0.4), 'dark', size * 0.1);
    s.fill(
      poly([
        [x - size * 0.4, y - size * 0.3],
        [x, y - size * 1.5],
        [x + size * 0.4, y - size * 0.3],
      ]),
      'dark',
    );
  }
}

function landscape(s: Scene) {
  const { r, W, H } = s;
  const horizon = H * between(r, 0.45, 0.58);
  s.fill(
    circle(between(r, 0.2, 0.8) * W, horizon - between(r, 160, 360), between(r, 60, 120)),
    'light',
  );
  for (let i = 0; i < 2 + Math.floor(r() * 3); i++)
    s.fill(cloud(r, r() * W, between(r, 0.08, 0.35) * H, between(r, 160, 300)), 'white', {
      opacity: 0.95,
    });
  s.fill(ridge(r, horizon, H * 0.22, W, H, 3 + Math.floor(r() * 3)), 'far');
  s.fill(band(r, horizon + 40, 40, W, H), 'mid');
  if (r() < 0.5) {
    const hx = between(r, 0.2, 0.75) * W;
    const hy = horizon + 70;
    s.fill(rect(hx, hy - 90, 120, 90), 'white');
    s.fill(
      poly([
        [hx - 14, hy - 88],
        [hx + 60, hy - 150],
        [hx + 134, hy - 88],
      ]),
      'accent',
    );
    s.fill(rect(hx + 18, hy - 50, 28, 50), 'dark', { detail: true });
    s.fill(rect(hx + 66, hy - 70, 34, 28), 'light', { detail: true });
  }
  s.fill(band(r, horizon + H * 0.22, 50, W, H), 'near');
  if (r() < 0.5) {
    const px = between(r, 0.35, 0.65) * W;
    s.fill(
      poly([
        [px - 30, horizon + H * 0.22],
        [px + 10, horizon + H * 0.22],
        [px + 230, H + 20],
        [px - 200, H + 20],
      ]),
      'light',
      { opacity: 0.9 },
    );
  }
  for (let i = 0; i < 3 + Math.floor(r() * 5); i++) {
    const near = r() < 0.5;
    tree(
      s,
      r() * W,
      near ? horizon + H * between(r, 0.3, 0.42) : horizon + H * between(r, 0.08, 0.16),
      near ? between(r, 150, 240) : between(r, 70, 110),
    );
  }
}

function sea(s: Scene) {
  const { r, W, H } = s;
  const horizon = H * between(r, 0.42, 0.55);
  const sx = between(r, 0.25, 0.75) * W;
  s.fill(circle(sx, horizon - between(r, 0, 120), between(r, 70, 130)), 'light');
  for (let i = 0; i < 1 + Math.floor(r() * 3); i++)
    s.fill(cloud(r, r() * W, between(r, 0.08, 0.3) * H, between(r, 160, 280)), 'white', {
      opacity: 0.9,
    });
  s.fill(band(r, horizon, 5, W, H, 1), 'far');
  for (let i = 0; i < 6; i++) {
    const y = horizon + 20 + i * 26;
    s.line(line(sx - 90 + i * 12, y, sx + 90 - i * 12, y), 'light', 6, 0.8);
  }
  s.fill(band(r, horizon + H * 0.14, 18, W, H, 4), 'mid');
  s.fill(band(r, horizon + H * 0.3, 28, W, H, 3), 'near');
  for (let i = 0; i < 5; i++) {
    const y = horizon + H * between(r, 0.18, 0.45);
    const x = r() * W;
    s.line(
      smooth(
        [
          [x, y],
          [x + 40, y - 12],
          [x + 80, y],
        ],
        false,
      ),
      'white',
      5,
      0.8,
    );
  }
  if (r() < 0.45) {
    const lx = r() < 0.5 ? W * 0.12 : W * 0.78;
    const base = horizon + H * 0.12;
    s.fill(blob(r, lx, base + 30, 120, 7, 0.2), 'dark');
    s.fill(
      poly([
        [lx - 40, base],
        [lx - 26, base - 260],
        [lx + 26, base - 260],
        [lx + 40, base],
      ]),
      'white',
    );
    for (let k = 0; k < 3; k++)
      s.fill(rect(lx - 38 + k * 2, base - 70 - k * 70, 76 - k * 4, 26), 'accent');
    s.fill(rect(lx - 30, base - 310, 60, 50), 'light');
    s.fill(
      poly([
        [lx - 40, base - 310],
        [lx, base - 350],
        [lx + 40, base - 310],
      ]),
      'dark',
    );
  } else {
    const bx = between(r, 0.2, 0.7) * W;
    const by = horizon + H * 0.2;
    s.fill(
      poly([
        [bx, by],
        [bx + 220, by],
        [bx + 180, by + 50],
        [bx + 40, by + 50],
      ]),
      'dark',
    );
    s.fill(
      poly([
        [bx + 110, by - 8],
        [bx + 110, by - 230],
        [bx + 210, by - 8],
      ]),
      'white',
    );
    s.fill(
      poly([
        [bx + 100, by - 8],
        [bx + 100, by - 180],
        [bx + 30, by - 8],
      ]),
      'accent',
    );
  }
  for (let i = 0; i < 3 + Math.floor(r() * 4); i++) {
    const x = r() * W;
    const y = between(r, 0.1, 0.35) * H;
    const w = between(r, 18, 34);
    s.line(
      poly(
        [
          [x - w, y - w * 0.5],
          [x, y],
          [x + w, y - w * 0.5],
        ],
        false,
      ),
      'dark',
      5,
    );
  }
}

function portrait(s: Scene, faceless: boolean) {
  const { r, W, H } = s;
  s.fill(
    circle(between(r, 0.3, 0.7) * W, H * between(r, 0.3, 0.45), W * between(r, 0.3, 0.42)),
    'accent',
    { opacity: 0.9 },
  );
  if (r() < 0.6)
    s.fill(rect(r() < 0.5 ? -20 : W * 0.62, H * between(r, 0.05, 0.4), W * 0.4, H * 0.5), 'far');
  for (let i = 0; i < 4; i++)
    s.fill(
      blob(r, r() * W, r() * H, between(r, 20, 50), 6, 0.3),
      pick(r, ['light', 'mid', 'far'] as const),
      { opacity: 0.8 },
    );
  const cx = W / 2 + between(r, -40, 40);
  const hy = H * 0.42;
  const hr = W * between(r, 0.17, 0.21);
  const hair = r();
  if (hair < 0.35) s.fill(ellipse(cx, hy + hr * 0.7, hr * 1.25, hr * 1.7), 'dark');
  s.fill(rect(cx - hr * 0.32, hy + hr * 0.6, hr * 0.64, H * 0.84 - hy - hr * 0.6), 'skin');
  s.fill(ellipse(cx, H * 1.02, W * 0.42, H * 0.24), 'near');
  s.fill(ellipse(cx, hy, hr * 0.86, hr), 'skin');
  if (hair < 0.65) s.fill(ellipse(cx, hy - hr * 0.55, hr * 0.98, hr * 0.62), 'dark');
  else if (hair < 0.85) {
    s.fill(circle(cx, hy - hr * 1.2, hr * 0.45), 'dark');
    s.fill(ellipse(cx, hy - hr * 0.6, hr * 0.9, hr * 0.5), 'dark');
  } else
    for (let a = 0; a < 9; a++) {
      const ang = Math.PI + (a / 8) * Math.PI;
      s.fill(
        circle(cx + Math.cos(ang) * hr * 0.85, hy - hr * 0.1 + Math.sin(ang) * hr * 0.95, hr * 0.3),
        'dark',
      );
    }
  if (r() < 0.5) {
    const fx = cx + hr * 0.7;
    const fy = hy - hr * 0.7;
    for (let p = 0; p < 5; p++)
      s.fill(
        circle(fx + Math.cos((p / 5) * 6.28) * 16, fy + Math.sin((p / 5) * 6.28) * 16, 13),
        'light',
        { detail: true },
      );
    s.fill(circle(fx, fy, 9), 'accent', { detail: true });
  }
  s.line(
    poly(
      [
        [cx - hr * 0.5, H * 0.82],
        [cx, H * 0.9],
        [cx + hr * 0.5, H * 0.82],
      ],
      false,
    ),
    'dark',
    5,
  );
  if (faceless) return;
  const ey = hy + hr * 0.1;
  if (r() < 0.5) {
    for (const side of [-1, 1])
      s.line(
        `M${n(cx + side * hr * 0.38 - 22)} ${n(ey)}Q${n(cx + side * hr * 0.38)} ${n(ey + 16)} ${n(cx + side * hr * 0.38 + 22)} ${n(ey)}`,
        'dark',
        5,
      );
  } else
    for (const side of [-1, 1])
      s.fill(circle(cx + side * hr * 0.38, ey, 9), 'dark', { detail: true });
  s.line(
    `M${n(cx)} ${n(ey + 10)}Q${n(cx + 18)} ${n(ey + hr * 0.42)} ${n(cx)} ${n(ey + hr * 0.45)}`,
    'dark',
    4,
  );
  s.line(
    `M${n(cx - 28)} ${n(hy + hr * 0.62)}Q${n(cx)} ${n(hy + hr * 0.78)} ${n(cx + 28)} ${n(hy + hr * 0.62)}`,
    'dark',
    5,
  );
  for (const side of [-1, 1])
    s.fill(circle(cx + side * hr * 0.55, ey + hr * 0.32, 18), 'accent', {
      opacity: 0.45,
      detail: true,
    });
}

function creature(s: Scene) {
  const { r, W, H } = s;
  const ground = H * 0.78;
  stars(s, 10, H * 0.4);
  s.fill(band(r, ground, 20, W, H), 'near');
  const bx = W / 2 + between(r, -60, 60);
  const by = H * 0.52;
  const br = W * between(r, 0.24, 0.31);
  const body = pick(r, ['accent', 'mid', 'far'] as const);
  s.fill(ellipse(bx, ground + 30, br * 1.1, 34), 'dark', { opacity: 0.3 });
  const legs = 2 + Math.floor(r() * 3);
  for (let i = 0; i < legs; i++) {
    const lx = bx - br * 0.6 + (i / Math.max(1, legs - 1)) * br * 1.2;
    s.line(
      smooth(
        [
          [lx, by + br * 0.5],
          [lx + between(r, -30, 30), by + br * 0.9],
          [lx + between(r, -20, 20), ground + 20],
        ],
        false,
      ),
      body,
      34,
    );
  }
  for (const side of [-1, 1])
    s.line(
      smooth(
        [
          [bx + side * br * 0.85, by],
          [bx + side * br * 1.3, by - between(r, -40, 120)],
          [bx + side * br * 1.5, by - between(r, 60, 220)],
        ],
        false,
      ),
      body,
      26,
    );
  if (r() < 0.6)
    for (const side of [-1, 1])
      s.fill(
        poly([
          [bx + side * br * 0.3, by - br * 0.75],
          [bx + side * br * 0.6, by - br * 1.45],
          [bx + side * br * 0.7, by - br * 0.6],
        ]),
        'light',
      );
  s.fill(blob(r, bx, by, br, 9, 0.16), body);
  s.fill(blob(r, bx, by + br * 0.35, br * 0.52, 7, 0.12), 'white', { opacity: 0.85 });
  for (let i = 0; i < 4 + Math.floor(r() * 5); i++)
    s.fill(
      circle(bx + between(r, -0.7, 0.7) * br, by + between(r, -0.6, 0.1) * br, between(r, 8, 22)),
      'dark',
      { opacity: 0.2, detail: true },
    );
  const eyes = 1 + Math.floor(r() * 5);
  for (let i = 0; i < eyes; i++) {
    const t = eyes === 1 ? 0.5 : i / (eyes - 1);
    const ex = bx + (t - 0.5) * br * 1.1;
    const ey = by - br * 0.3 - Math.sin(t * Math.PI) * br * 0.15;
    const er = eyes === 1 ? br * 0.32 : between(r, br * 0.12, br * 0.2);
    s.fill(circle(ex, ey, er), 'white');
    s.fill(circle(ex + er * 0.15, ey + er * 0.1, er * 0.5), 'dark', { detail: true });
    s.fill(circle(ex - er * 0.1, ey - er * 0.2, er * 0.16), 'white', { detail: true });
  }
  const my = by + br * 0.12;
  s.line(
    `M${n(bx - br * 0.4)} ${n(my)}Q${n(bx)} ${n(my + br * 0.35)} ${n(bx + br * 0.4)} ${n(my)}`,
    'dark',
    7,
  );
  for (const tx of [-0.18, 0.12])
    s.fill(
      poly([
        [bx + tx * br, my + br * 0.1],
        [bx + (tx + 0.1) * br, my + br * 0.12],
        [bx + (tx + 0.05) * br, my + br * 0.24],
      ]),
      'white',
      { detail: true },
    );
}

function future(s: Scene) {
  const { r, W, H } = s;
  const horizon = H * between(r, 0.58, 0.64);
  stars(s, 60, horizon * 0.7);
  const sx = W / 2 + between(r, -80, 80);
  const sr = W * between(r, 0.25, 0.32);
  const sy = horizon - sr * 0.45;
  s.fill(circle(sx, sy, sr), 'light');
  for (let i = 0; i < 6; i++) {
    const y = sy + sr * 0.05 + i * sr * 0.16;
    s.fill(rect(sx - sr - 4, y, sr * 2 + 8, 6 + i * 4), 'sky');
  }
  if (r() < 0.7) {
    const px = r() < 0.5 ? W * 0.2 : W * 0.8;
    const py = H * between(r, 0.12, 0.25);
    const pr = between(r, 45, 90);
    s.fill(circle(px, py, pr), 'mid');
    s.line(ellipse(px, py, pr * 1.8, pr * 0.35), 'light', 6);
    s.fill(circle(px + pr * 1.9, py - pr * 0.9, pr * 0.22), 'accent', { detail: true });
  }
  s.fill(ridge(r, horizon, H * 0.12, W, H, 4), 'far');
  for (let i = 0; i < 3 + Math.floor(r() * 4); i++) {
    const x = r() * W;
    const w = between(r, 24, 50);
    const h = between(r, 160, 380);
    s.fill(
      poly([
        [x - w / 2, horizon + 4],
        [x - w / 2, horizon - h],
        [x, horizon - h - w],
        [x + w / 2, horizon - h],
        [x + w / 2, horizon + 4],
      ]),
      'near',
    );
    s.fill(circle(x, horizon - h + 10, 6), 'accent', { detail: true });
  }
  s.fill(rect(-10, horizon, W + 20, H - horizon + 10), 'dark');
  const vx = W / 2;
  for (let i = -10; i <= 10; i++)
    s.line(line(vx + i * 14, horizon, vx + i * W * 0.16, H + 20), 'accent', 3, 0.8);
  for (let k = 1; k <= 10; k++) {
    const y = horizon + (H - horizon) * (k / 10) ** 2;
    s.line(line(-10, y, W + 10, y), 'accent', 3, 0.8);
  }
  if (r() < 0.5) {
    const ux = between(r, 0.2, 0.8) * W;
    const uy = H * between(r, 0.2, 0.35);
    s.fill(ellipse(ux, uy - 14, 36, 30), 'accent');
    s.fill(ellipse(ux, uy, 90, 22), 'white');
  }
}

function depth(s: Scene) {
  const { r, W, H } = s;
  for (let i = 0; i < 4; i++) {
    const x = r() * W;
    s.fill(
      poly([
        [x, -10],
        [x + 80, -10],
        [x + 260 + r() * 200, H * 0.8],
        [x + 120 + r() * 100, H * 0.8],
      ]),
      'white',
      { opacity: 0.1 },
    );
  }
  const hx = W / 2 + between(r, -120, 120);
  const hy = H * between(r, 0.55, 0.7);
  const hs = between(r, 90, 140);
  for (const k of [2.4, 1.8]) s.line(circle(hx, hy, hs * k), 'light', 4, 0.5);
  s.fill(heart(hx, hy, hs), 'accent');
  if (r() < 0.5) s.fill(heart(hx + hs * 1.6, hy - hs * 1.4, hs * 0.35), 'accent', { opacity: 0.8 });
  for (let i = 0; i < 22; i++)
    s.line(
      circle(hx + between(r, -160, 160), hy - between(r, 60, H * 0.6), between(r, 5, 18)),
      'white',
      3,
      0.7,
    );
  for (let i = 0; i < 3 + Math.floor(r() * 4); i++) {
    const fx = r() * W;
    const fy = between(r, 0.15, 0.6) * H;
    const dir = r() < 0.5 ? 1 : -1;
    s.fill(ellipse(fx, fy, 34, 16), 'light');
    s.fill(
      poly([
        [fx - dir * 30, fy],
        [fx - dir * 56, fy - 16],
        [fx - dir * 56, fy + 16],
      ]),
      'light',
    );
  }
  s.fill(band(r, H * 0.88, 18, W, H), 'dark');
  for (let i = 0; i < 7; i++) {
    const x = r() * W;
    const pts: Pt[] = [];
    for (let k = 0; k <= 4; k++)
      pts.push([x + Math.sin(k * 1.4 + i) * 22, H * 0.92 - k * between(r, 40, 70)]);
    s.line(smooth(pts, false), 'near', 14);
  }
}

function wind(s: Scene) {
  const { r, W, H } = s;
  if (r() < 0.5) s.fill(circle(between(r, 0.1, 0.9) * W, H * 0.15, between(r, 50, 90)), 'light');
  for (let i = 0; i < 2; i++)
    s.fill(cloud(r, r() * W, between(r, 0.1, 0.3) * H, between(r, 180, 280)), 'white', {
      opacity: 0.9,
    });
  const ground = H * 0.8;
  s.fill(band(r, ground, 30, W, H), 'near');
  const tx = between(r, 0.12, 0.3) * W;
  s.line(
    smooth(
      [
        [tx, ground + 20],
        [tx + 20, ground - 160],
        [tx + 90, ground - 300],
      ],
      false,
    ),
    'dark',
    24,
  );
  s.fill(blob(r, tx + 150, ground - 340, 130, 8, 0.25), 'mid');
  for (let i = 0; i < 6; i++) {
    const y = between(r, 0.2, 0.7) * H;
    const x0 = between(r, -100, W * 0.4);
    const pts: Pt[] = [];
    for (let k = 0; k <= 5; k++) pts.push([x0 + k * 90, y + Math.sin(k * 1.3 + i) * 24]);
    const [ex, ey] = pts[pts.length - 1];
    s.line(
      smooth(pts, false) +
        `Q${n(ex + 50)} ${n(ey - 10)} ${n(ex + 40)} ${n(ey - 40)}Q${n(ex + 20)} ${n(ey - 60)} ${n(ex + 5)} ${n(ey - 35)}`,
      'white',
      6,
      0.85,
    );
  }
  for (let i = 0; i < 26; i++) {
    const x = r() * W;
    const y = between(r, 0.1, 0.8) * H;
    const leaf: Pt[] = [];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      leaf.push([x + Math.cos(a) * 22, y + Math.sin(a) * 10]);
    }
    s.fill(
      smooth(rotate(leaf, x, y, r() * Math.PI), true),
      pick(r, ['accent', 'light', 'mid'] as const),
      { detail: true },
    );
  }
  if (r() < 0.6) {
    const kx = between(r, 0.55, 0.85) * W;
    const ky = H * between(r, 0.15, 0.3);
    s.line(
      smooth(
        [
          [kx, ky + 80],
          [kx - 120, ky + 300],
          [kx - 200, ground - 40],
          [tx + 60, ground],
        ],
        false,
      ),
      'dark',
      3,
    );
    s.fill(
      poly([
        [kx, ky - 80],
        [kx + 60, ky],
        [kx, ky + 80],
        [kx - 60, ky],
      ]),
      'accent',
    );
    s.line(`${line(kx, ky - 80, kx, ky + 80)}${line(kx - 60, ky, kx + 60, ky)}`, 'dark', 3);
  }
}

function abstract(s: Scene) {
  const { r, W, H } = s;
  const gx = r() < 0.5 ? 60 : W - 300;
  const gy = r() < 0.5 ? 60 : H - 300;
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 6; j++)
      s.fill(circle(gx + i * 45, gy + j * 45, 6), 'dark', { opacity: 0.35, detail: true });
  s.fill(
    circle(between(r, 0.3, 0.7) * W, between(r, 0.3, 0.6) * H, W * between(r, 0.2, 0.32)),
    'accent',
  );
  const hx = r() * W;
  const hy = between(r, 0.5, 0.9) * H;
  const hr = between(r, 140, 260);
  s.fill(`M${n(hx - hr)} ${n(hy)}A${n(hr)} ${n(hr)} 0 0 1 ${n(hx + hr)} ${n(hy)}Z`, 'mid');
  const rx = r() * W;
  const ry = r() * H;
  const size = between(r, 160, 300);
  s.fill(
    poly(
      rotate(
        [
          [rx, ry],
          [rx + size, ry],
          [rx + size, ry + size * 0.7],
          [rx, ry + size * 0.7],
        ],
        rx,
        ry,
        r() * 1.2 - 0.6,
      ),
    ),
    'far',
    { opacity: 0.9 },
  );
  for (let i = 0; i < 3; i++) {
    const ax = r() * W;
    const ay = r() * H;
    const ar = between(r, 80, 200);
    s.line(
      `M${n(ax - ar)} ${n(ay)}A${n(ar)} ${n(ar)} 0 0 1 ${n(ax + ar)} ${n(ay)}`,
      pick(r, ['near', 'dark', 'light'] as const),
      between(r, 14, 34),
    );
  }
  const zy = between(r, 0.1, 0.9) * H;
  const zig: Pt[] = [];
  for (let k = 0; k <= 8; k++) zig.push([W * 0.1 + k * W * 0.1, zy + (k % 2 ? 30 : -30)]);
  s.line(poly(zig, false), 'dark', 8);
  for (let i = 0; i < 6; i++) s.fill(circle(r() * W, r() * H, between(r, 14, 40)), 'light');
}

const DRAW: Record<SceneName, (s: Scene) => void> = {
  city,
  landscape,
  sea,
  portrait: (s) => portrait(s, false),
  faceless: (s) => portrait(s, true),
  creature,
  future,
  depth,
  wind,
  abstract,
};

// --- hands (styles) ---------------------------------------------------------------------------

export type Hand = 'ink' | 'inkwash' | 'flat' | 'outline' | 'paint';

const skyGradient = (pal: Palette, H: number) =>
  `<linearGradient id="sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${H}"><stop offset="0" stop-color="${pal.sky[0]}"/><stop offset="1" stop-color="${pal.sky[1]}"/></linearGradient>`;
/** Dark speckle over the whole sheet; `alpha` scales its strength. */
const grain = (alpha: number, frequency = 0.85) =>
  `<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${alpha} 0 0 0 0"/></filter>`;
const displace = (
  id: string,
  frequency: number,
  scale: number,
  seed: number,
  type = 'fractalNoise',
) =>
  `<filter id="${id}" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="${type}" baseFrequency="${frequency}" numOctaves="2" seed="${seed}"/><feDisplacementMap in="SourceGraphic" scale="${scale}" xChannelSelector="R" yChannelSelector="G"/></filter>`;
/** `out`: the rendered width in px (the drawing keeps its W×H coordinates). */
const svgDoc = (W: number, H: number, defs: string, body: string, out = W) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${out}" height="${Math.round((out * H) / W)}" viewBox="0 0 ${W} ${H}"><defs>${defs}</defs>${body}</svg>`;
const opacityAttr = (o?: number) => (o === undefined ? '' : ` opacity="${o}"`);

function renderFlat(
  items: Item[],
  pal: Palette,
  W: number,
  H: number,
  out: number,
  outline: boolean,
): string {
  const color = (t: Tone) => (t === 'sky' ? 'url(#sky)' : pal[t]);
  const body = items
    .map((it) => {
      if (it.stroke)
        return `<path d="${it.d}" fill="none" stroke="${color(it.tone)}" stroke-width="${it.stroke}" stroke-linecap="round" stroke-linejoin="round"${opacityAttr(it.opacity)}/>`;
      const edge =
        outline && !it.detail && it.tone !== 'sky'
          ? ` stroke="${pal.dark}" stroke-width="5" stroke-linejoin="round"`
          : '';
      return `<path d="${it.d}" fill="${color(it.tone)}"${edge}${opacityAttr(it.opacity)}/>`;
    })
    .join('');
  return svgDoc(
    W,
    H,
    skyGradient(pal, H) + grain(0.1),
    `<rect width="${W}" height="${H}" fill="url(#sky)"/>${body}<rect width="${W}" height="${H}" filter="url(#grain)"/>`,
    out,
  );
}

function renderInk(
  items: Item[],
  pal: Palette,
  W: number,
  H: number,
  out: number,
  r: Rng,
  wash: boolean,
): string {
  const ink = pick(r, ['#1b2440', '#222222', '#2d1e2f', '#13315c']);
  const paper = pick(r, ['#fbf6ea', '#f6f1e7', '#fffdf6', '#f3efe6']);
  const hatch = (id: string, gap: number, width: number, angle: number, cross = false) =>
    `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${gap}" height="${gap}" patternTransform="rotate(${angle})"><rect width="${gap}" height="${gap}" fill="${paper}"/><path d="M0 0V${gap}${cross ? `M0 0H${gap}` : ''}" stroke="${ink}" stroke-width="${width}"/></pattern>`;
  const defs =
    hatch('hA', 13, 1.5, 40) +
    hatch('hB', 8, 1.8, 40) +
    hatch('hX', 8, 1.6, 45, true) +
    displace('wob', 0.022, 7, Math.floor(r() * 1000)) +
    displace('wash', 0.012, 40, Math.floor(r() * 1000)) +
    grain(0.08, 0.7);
  const fill = (t: Tone): { fill: string; opacity?: number } => {
    switch (t) {
      case 'far':
        return { fill: 'url(#hA)' };
      case 'mid':
        return { fill: 'url(#hB)' };
      case 'near':
        return { fill: 'url(#hX)' };
      case 'dark':
        return { fill: ink, opacity: 0.92 };
      case 'light':
        return wash ? { fill: pal.light, opacity: 0.85 } : { fill: paper };
      case 'accent':
        return wash ? { fill: pal.accent, opacity: 0.75 } : { fill: 'url(#hA)' };
      case 'skin':
        return wash ? { fill: pal.skin, opacity: 0.7 } : { fill: paper };
      default:
        return { fill: paper };
    }
  };
  const body = items
    .map((it) => {
      if (it.stroke) {
        const w = it.stroke;
        if (w > 12)
          return `<path d="${it.d}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linecap="round"/><path d="${it.d}" fill="none" stroke="${paper}" stroke-width="${w - 7}" stroke-linecap="round"/>`;
        return `<path d="${it.d}" fill="none" stroke="${ink}" stroke-width="${Math.max(2.5, w * 0.6)}" stroke-linecap="round" stroke-linejoin="round"${opacityAttr(it.opacity)}/>`;
      }
      const f = fill(it.tone);
      const o = f.opacity ?? it.opacity;
      return `<path d="${it.d}" fill="${f.fill}"${o === undefined ? '' : ` fill-opacity="${o}"`} stroke="${ink}" stroke-width="${it.detail ? 2.2 : 3.4}" stroke-linejoin="round"/>`;
    })
    .join('');
  const washes = wash
    ? Array.from(
        { length: 4 },
        () =>
          `<path d="${blob(r, r() * W, r() * H, between(r, 140, 320), 8, 0.35)}" fill="${pick(r, [pal.accent, pal.light, pal.far, pal.mid])}" opacity="0.28"/>`,
      ).join('')
    : '';
  return svgDoc(
    W,
    H,
    defs,
    `<rect width="${W}" height="${H}" fill="${paper}"/><g filter="url(#wash)">${washes}</g><g filter="url(#wob)">${body}</g><rect width="${W}" height="${H}" filter="url(#grain)"/>`,
    out,
  );
}

function renderPaint(
  items: Item[],
  pal: Palette,
  W: number,
  H: number,
  out: number,
  r: Rng,
): string {
  const color = (t: Tone) => (t === 'sky' ? 'url(#sky)' : pal[t]);
  const dab = (y0: number, y1: number, colors: string[], count: number, opacity: number) =>
    Array.from({ length: count }, () => {
      const x = r() * W;
      const y = between(r, y0, y1);
      const len = between(r, 30, 110);
      const a = between(r, -0.5, 0.5);
      return `<path d="${line(x, y, x + Math.cos(a) * len, y + Math.sin(a) * len)}" stroke="${pick(r, colors)}" stroke-width="${n(between(r, 10, 30))}" stroke-linecap="round" opacity="${opacity}"/>`;
    }).join('');
  const body = items
    .map((it) =>
      it.stroke
        ? `<path d="${it.d}" fill="none" stroke="${color(it.tone)}" stroke-width="${it.stroke * 1.2}" stroke-linecap="round" stroke-linejoin="round"${opacityAttr(it.opacity)}/>`
        : `<path d="${it.d}" fill="${color(it.tone)}"${opacityAttr(it.opacity)}/>`,
    )
    .join('');
  const tones = [pal.far, pal.mid, pal.near, pal.light, pal.accent, pal.white];
  return svgDoc(
    W,
    H,
    skyGradient(pal, H) +
      displace('brush', 0.035, 18, Math.floor(r() * 1000), 'turbulence') +
      grain(0.16, 0.55),
    `<rect width="${W}" height="${H}" fill="url(#sky)"/><g filter="url(#brush)">${dab(0, H * 0.7, [pal.sky[0], pal.sky[1], pal.white], 70, 0.25)}${body}${dab(0, H, tones, 140, 0.13)}</g><rect width="${W}" height="${H}" filter="url(#grain)"/>`,
    out,
  );
}

/** One work: a scene in a hand, as SVG (drawn on 1024×1280, rendered `out` px wide). */
export function paintingSvg(seed: string, scene: SceneName, hand: Hand, out = 800): string {
  const W = 1024;
  const H = 1280;
  const r = seeded(seed);
  const pal = palette(r, pick(r, SCENE_PALETTES[scene]));
  const s = new Scene(r, W, H);
  DRAW[scene](s);
  if (hand === 'ink' || hand === 'inkwash')
    return renderInk(s.items, pal, W, H, out, r, hand === 'inkwash');
  if (hand === 'paint') return renderPaint(s.items, pal, W, H, out, r);
  return renderFlat(s.items, pal, W, H, out, hand === 'outline');
}

// --- 3D-looking renders ---------------------------------------------------------------------

function mix(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return (
    '#' +
    pa
      .map((v, i) =>
        Math.round(v + (pb[i] - v) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

/** Studio renders of glossy objects (spheres, cubes, cylinders, cones, rings). */
export function objectsSvg(seed: string, out = 800): string {
  const W = 1024;
  const H = 1280;
  const r = seeded(seed);
  const backdrops = [
    ['#ffe4ef', '#ffc9dc'],
    ['#dcf1fc', '#b5ddf5'],
    ['#e7e2ff', '#cfc6ff'],
    ['#fff1bd', '#ffe08a'],
    ['#d6f8e8', '#ade8cf'],
    ['#1d1540', '#3a2d7a'],
  ];
  const [top, floor] = pick(r, backdrops);
  const colors = shuffle(r, [
    '#1a9bd3',
    '#ff5a7e',
    '#3ddc97',
    '#ffc53d',
    '#7a6fd6',
    '#ff8a5c',
    '#1fc2e0',
    '#f2f2f2',
  ]);
  const horizon = H * between(r, 0.5, 0.6);
  let defs = `<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="${n(horizon / H)}" stop-color="${mix(top, floor, 0.6)}"/><stop offset="1" stop-color="${floor}"/></linearGradient><filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter>${grain(0.06)}`;
  const count = 3 + Math.floor(r() * 4);
  const objects = Array.from({ length: count }, (_, i) => ({
    kind: pick(r, ['sphere', 'sphere', 'cube', 'cylinder', 'cone', 'ring'] as const),
    x: W * (0.15 + (0.7 * (i + 0.5)) / count) + between(r, -40, 40),
    y: horizon + between(r, 40, H - horizon - 80),
    size: between(r, 90, 190),
    lift: r() < 0.25 ? between(r, 80, 220) : 0,
    color: colors[i % colors.length],
  })).sort((a, b) => a.y - b.y);
  let shadows = '';
  let shapes = '';
  objects.forEach((o, i) => {
    const { x, size: s, color } = o;
    const y = o.y - o.lift;
    const lightC = mix(color, '#ffffff', 0.55);
    const darkC = mix(color, '#000000', 0.38);
    shadows += `<path d="${ellipse(x + s * 0.25, o.y, s * (o.lift ? 0.6 : 0.95), s * 0.22)}" fill="#000" opacity="${o.lift ? 0.12 : 0.22}" filter="url(#soft)"/>`;
    if (o.kind === 'sphere') {
      defs += `<radialGradient id="g${i}" cx="0.4" cy="0.38" r="0.7" fx="0.32" fy="0.28"><stop offset="0" stop-color="${lightC}"/><stop offset="0.45" stop-color="${color}"/><stop offset="1" stop-color="${darkC}"/></radialGradient>`;
      shapes += `<path d="${circle(x, y - s, s)}" fill="url(#g${i})"/><path d="${ellipse(x - s * 0.35, y - s * 1.45, s * 0.22, s * 0.13)}" fill="#fff" opacity="0.7"/>`;
    } else if (o.kind === 'cube') {
      const a = s * 0.866;
      const b = s * 0.5;
      const h = s;
      shapes +=
        `<path d="${poly([
          [x - a, y - b],
          [x, y],
          [x, y - h],
          [x - a, y - b - h],
        ])}" fill="${color}"/>` +
        `<path d="${poly([
          [x, y],
          [x + a, y - b],
          [x + a, y - b - h],
          [x, y - h],
        ])}" fill="${darkC}"/>` +
        `<path d="${poly([
          [x, y - h],
          [x + a, y - b - h],
          [x, y - 2 * b - h],
          [x - a, y - b - h],
        ])}" fill="${lightC}"/>`;
    } else if (o.kind === 'cylinder' || o.kind === 'cone') {
      const w = s * 0.8;
      const e = s * 0.22;
      const h = s * 1.5;
      defs += `<linearGradient id="g${i}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${darkC}"/><stop offset="0.35" stop-color="${lightC}"/><stop offset="0.6" stop-color="${color}"/><stop offset="1" stop-color="${darkC}"/></linearGradient>`;
      if (o.kind === 'cylinder')
        shapes +=
          `<path d="M${n(x - w)} ${n(y - h)}L${n(x - w)} ${n(y)}A${n(w)} ${n(e)} 0 0 0 ${n(x + w)} ${n(y)}L${n(x + w)} ${n(y - h)}Z" fill="url(#g${i})"/>` +
          `<path d="${ellipse(x, y - h, w, e)}" fill="${lightC}"/>`;
      else
        shapes += `<path d="M${n(x - w)} ${n(y)}A${n(w)} ${n(e)} 0 0 0 ${n(x + w)} ${n(y)}L${n(x)} ${n(y - h)}Z" fill="url(#g${i})"/>`;
    } else {
      defs += `<radialGradient id="g${i}" cx="0.5" cy="0.5" r="0.5"><stop offset="0.55" stop-color="${darkC}"/><stop offset="0.75" stop-color="${lightC}"/><stop offset="1" stop-color="${color}"/></radialGradient>`;
      shapes += `<path d="${circle(x, y - s, s)} ${circle(x, y - s, s * 0.5)}" fill="url(#g${i})" fill-rule="evenodd"/>`;
    }
  });
  return svgDoc(
    W,
    H,
    defs,
    `<rect width="${W}" height="${H}" fill="url(#bg)"/><path d="${ellipse(W / 2, horizon - H * 0.1, W * 0.45, H * 0.25)}" fill="#fff" opacity="0.18" filter="url(#soft)"/>${shadows}${shapes}<rect width="${W}" height="${H}" filter="url(#grain)"/>`,
    out,
  );
}

function shuffle<T>(r: Rng, items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// --- avatars ------------------------------------------------------------------------------------

/** A cartoon head in the app's style: navy outline, pastel ground. 256 px. */
export function avatarSvg(seed: string): string {
  const r = seeded(`avatar:${seed}`);
  const ink = '#08213f';
  const bg = pick(r, ['#e7e2ff', '#d6f8e8', '#d8efff', '#ffe4d4', '#ffdde8', '#fff1bd', '#dcf1fc']);
  const skin = pick(r, SKINS);
  const hair = pick(r, [
    '#08213f',
    '#3b2417',
    '#6b3e26',
    '#c9792b',
    '#e6c15a',
    '#1a9bd3',
    '#ff5a7e',
    '#7a6fd6',
    '#2d2d2d',
  ]);
  const shirt = pick(r, [
    '#1a9bd3',
    '#3ddc97',
    '#ff5a7e',
    '#ffc53d',
    '#7a6fd6',
    '#ff8a5c',
    '#08213f',
  ]);
  const stroke = `stroke="${ink}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"`;
  const style = pick(r, [
    'bowl',
    'spiky',
    'curly',
    'bun',
    'long',
    'beanie',
    'side',
    'bald',
  ] as const);
  const parts: string[] = [`<rect width="256" height="256" fill="${bg}"/>`];
  if (style === 'long')
    parts.push(`<path d="${ellipse(128, 150, 82, 100)}" fill="${hair}" ${stroke}/>`);
  parts.push(`<path d="${ellipse(128, 276, 96, 74)}" fill="${shirt}" ${stroke}/>`);
  parts.push(`<path d="${rect(108, 168, 40, 40)}" fill="${skin}" ${stroke}/>`);
  const round = r() < 0.5;
  parts.push(
    `<path d="${round ? circle(128, 124, 62) : ellipse(128, 126, 58, 68)}" fill="${skin}" ${stroke}/>`,
  );
  switch (style) {
    case 'bowl':
    case 'long':
      parts.push(
        `<path d="M64 122C62 52 194 52 192 122C170 98 92 92 64 122Z" fill="${hair}" ${stroke}/>`,
      );
      break;
    case 'spiky':
      parts.push(
        `<path d="${poly([
          [66, 110],
          [72, 70],
          [92, 84],
          [104, 52],
          [122, 76],
          [140, 48],
          [154, 78],
          [176, 60],
          [180, 92],
          [192, 112],
          [160, 92],
          [100, 90],
        ])}" fill="${hair}" ${stroke}/>`,
      );
      break;
    case 'curly':
      for (let a = 0; a < 7; a++) {
        const ang = Math.PI * (1.05 + (a / 6) * 0.9);
        parts.push(
          `<path d="${circle(128 + Math.cos(ang) * 60, 118 + Math.sin(ang) * 58, 24)}" fill="${hair}" ${stroke}/>`,
        );
      }
      break;
    case 'bun':
      parts.push(`<path d="${circle(128, 50, 26)}" fill="${hair}" ${stroke}/>`);
      parts.push(
        `<path d="M66 116C66 60 190 60 190 116C168 94 90 94 66 116Z" fill="${hair}" ${stroke}/>`,
      );
      break;
    case 'beanie':
      parts.push(`<path d="M62 104C62 40 194 40 194 104Z" fill="${shirt}" ${stroke}/>`);
      parts.push(
        `<path d="${rect(58, 96, 140, 22)}" fill="${mix(shirt, '#ffffff', 0.35)}" ${stroke}/>`,
      );
      parts.push(
        `<path d="${circle(128, 40, 14)}" fill="${mix(shirt, '#ffffff', 0.35)}" ${stroke}/>`,
      );
      break;
    case 'side':
      parts.push(
        `<path d="M62 126C56 60 150 40 196 98C170 84 120 84 96 104C86 112 74 120 62 126Z" fill="${hair}" ${stroke}/>`,
      );
      break;
    case 'bald':
      break;
  }
  const eyes = pick(r, ['dots', 'happy', 'glasses'] as const);
  if (eyes === 'happy')
    parts.push(`<path d="M94 132Q104 120 114 132M142 132Q152 120 162 132" fill="none" ${stroke}/>`);
  else {
    parts.push(`<path d="${circle(104, 130, 6.5)}${circle(152, 130, 6.5)}" fill="${ink}"/>`);
    if (eyes === 'glasses')
      parts.push(
        `<path d="${circle(104, 130, 19)}${circle(152, 130, 19)}M123 130H133" fill="#ffffff" fill-opacity="0.25" ${stroke}/>`,
      );
  }
  parts.push(
    `<path d="${circle(90, 152, 10)}${circle(166, 152, 10)}" fill="#ff8fab" opacity="0.55"/>`,
  );
  const mouth = pick(r, ['smile', 'open', 'small'] as const);
  if (mouth === 'smile') parts.push(`<path d="M110 156Q128 172 146 156" fill="none" ${stroke}/>`);
  else if (mouth === 'open')
    parts.push(`<path d="M110 154Q128 182 146 154Z" fill="#ff5a7e" ${stroke}/>`);
  else parts.push(`<path d="${circle(128, 162, 6)}" fill="${ink}"/>`);
  return svgDoc(256, 256, '', parts.join(''));
}

// --- photos -------------------------------------------------------------------------------------

export type Grade = 'night' | 'warm' | 'mono' | 'cool';

/**
 * A real photograph (picsum.photos, Unsplash licence) with a colour grade, so
 * a set of them reads like one photographer's series.
 */
export async function gradedPhoto(seed: string, grade: Grade): Promise<Buffer> {
  const res = await fetch(`https://picsum.photos/seed/${encodeURIComponent(seed)}/1080/1350`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`picsum answered ${res.status}`);
  const source = Buffer.from(await res.arrayBuffer());
  const W = 1080;
  const H = 1350;
  const vignette = (strength: number) =>
    Buffer.from(
      svgDoc(
        W,
        H,
        `<radialGradient id="v" cx="0.5" cy="0.5" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${strength}"/></radialGradient>`,
        `<rect width="${W}" height="${H}" fill="url(#v)"/>`,
      ),
    );
  const wash = (color: string, opacity: number) =>
    Buffer.from(
      svgDoc(W, H, '', `<rect width="${W}" height="${H}" fill="${color}" opacity="${opacity}"/>`),
    );
  let image = sharp(source).resize(W, H, { fit: 'cover' });
  const layers: OverlayOptions[] = [];
  if (grade === 'night') {
    image = image.modulate({ brightness: 0.78, saturation: 1.15 });
    layers.push(
      { input: wash('#0b1f5c', 0.5), blend: 'soft-light' },
      { input: vignette(0.6), blend: 'multiply' },
    );
  } else if (grade === 'warm') {
    layers.push(
      { input: wash('#ff9a4d', 0.35), blend: 'soft-light' },
      { input: vignette(0.35), blend: 'multiply' },
    );
  } else if (grade === 'cool') {
    layers.push(
      { input: wash('#2aa0c8', 0.3), blend: 'soft-light' },
      { input: vignette(0.3), blend: 'multiply' },
    );
  } else {
    image = image.grayscale().linear(1.18, -18);
    layers.push({ input: vignette(0.45), blend: 'multiply' });
  }
  const flat = await image.toBuffer();
  return sharp(flat).composite(layers).jpeg({ quality: 88 }).toBuffer();
}

export const png = (svg: string) => sharp(Buffer.from(svg)).png().toBuffer();
