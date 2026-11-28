import type { LucideIcon } from 'lucide-react';
import { useId } from 'react';
import { cx } from '@/components/ui/primitives';

/** Chunky extruded badges, as on the reference's achievements row. */

export type BadgeShape = 'pentagon' | 'shield' | 'octagon' | 'hexagon' | 'circle';
export type BadgeTone =
  'green' | 'purple' | 'gold' | 'mint' | 'sky' | 'rose' | 'peach' | 'silver' | 'locked';

/** The outline colour (the logo's navy). */
const INK = '#08213f';

const TONES: Record<BadgeTone, [light: string, mid: string, dark: string, ink: string]> = {
  green: ['#c4f57a', '#6bd64c', '#2f9e3a', '#1f6b26'],
  purple: ['#dcc0ff', '#a77bf0', '#6f47c4', '#4b2c94'],
  gold: ['#ffe58a', '#f7b928', '#c98710', '#8a5a00'],
  mint: ['#a8f6d6', '#39d6a0', '#1d9c72', '#0e6b4c'],
  sky: ['#c6e9ff', '#5cb8f5', '#2b7fc4', '#1a5690'],
  rose: ['#ffc8d8', '#f77ca0', '#c9406b', '#8f2247'],
  peach: ['#ffdcc2', '#f9a066', '#cf6a2c', '#8f4316'],
  silver: ['#efedff', '#bdb9f2', '#8c87d6', '#5b56a8'],
  locked: ['#f1f2f8', '#d4d8e6', '#b3b8cc', '#9aa0b8'],
};

function shapePath(shape: BadgeShape): string {
  switch (shape) {
    case 'pentagon':
      return 'M50 9 L91 39 L76 87 L24 87 L9 39 Z';
    case 'shield':
      return 'M50 8 L86 19 L83 56 C80 74 67 85 50 92 C33 85 20 74 17 56 L14 19 Z';
    case 'octagon':
      return 'M33 8 L67 8 L92 33 L92 67 L67 92 L33 92 L8 67 L8 33 Z';
    case 'hexagon':
      return 'M50 7 L89 28 L89 72 L50 93 L11 72 L11 28 Z';
    case 'circle':
      return 'M50 8 A42 42 0 1 1 49.99 8 Z';
  }
}

export function Badge3D({
  shape,
  tone,
  icon: Icon,
  label,
  size = 84,
  className,
}: {
  shape: BadgeShape;
  tone: BadgeTone;
  icon?: LucideIcon;
  /** Text inside instead of an icon (a podium number). */
  label?: string;
  size?: number;
  className?: string;
}) {
  const id = useId();
  const [light, mid, dark, ink] = TONES[tone];
  const d = shapePath(shape);
  return (
    <span
      className={cx('relative inline-block shrink-0', className)}
      style={{ width: size, height: size * 1.06 }}
    >
      <svg
        viewBox="0 0 100 106"
        className="absolute inset-0 h-full w-full overflow-visible"
        aria-hidden
      >
        <defs>
          <linearGradient id={`${id}-face`} x1="0.2" y1="0" x2="0.8" y2="1">
            <stop offset="0" stopColor={light} />
            <stop offset="0.65" stopColor={mid} />
          </linearGradient>
        </defs>
        {/* cartoon build: inked outline, extruded base, face, highlight */}
        <path
          d={d}
          transform="translate(0 8)"
          fill={INK}
          stroke={INK}
          strokeWidth="15"
          strokeLinejoin="round"
        />
        <path
          d={d}
          transform="translate(0 8)"
          fill={dark}
          stroke={dark}
          strokeWidth="9"
          strokeLinejoin="round"
        />
        <path d={d} fill={INK} stroke={INK} strokeWidth="15" strokeLinejoin="round" />
        <path d={d} fill={`url(#${id}-face)`} stroke={mid} strokeWidth="9" strokeLinejoin="round" />
        <path
          d={d}
          fill="none"
          stroke="white"
          strokeOpacity="0.55"
          strokeWidth="3"
          strokeLinejoin="round"
          transform="translate(50 50) scale(0.8) translate(-50 -50)"
        />
      </svg>
      <span
        className="absolute inset-x-0 top-0 grid place-items-center"
        style={{ height: size, color: ink }}
      >
        {Icon ? (
          <Icon style={{ width: size * 0.38, height: size * 0.38 }} strokeWidth={2.8} />
        ) : (
          <span className="font-display font-semibold" style={{ fontSize: size * 0.4 }}>
            {label}
          </span>
        )}
      </span>
    </span>
  );
}
