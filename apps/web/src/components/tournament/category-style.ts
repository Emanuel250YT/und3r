import type { Accent, Category } from '@und3r/core';
import {
  Box,
  Camera,
  Clapperboard,
  Film,
  Footprints,
  Image,
  Palette,
  PenTool,
  Sparkles,
  Video,
  type LucideIcon,
} from 'lucide-react';
import threeDCover from '@/assets/covers/3d.webp';
import animationCover from '@/assets/covers/animation.webp';
import danceCover from '@/assets/covers/dance.webp';
import digitalArtCover from '@/assets/covers/digital-art.webp';
import drawingCover from '@/assets/covers/drawing.webp';
import musicVideoCover from '@/assets/covers/music-video.webp';
import paintingCover from '@/assets/covers/painting.webp';
import photographyCover from '@/assets/covers/photography.webp';
import type { Messages } from '@/i18n/es';

export interface AccentStyle {
  /** Pastel gradient for cards and bands. */
  surface: string;
  /** Solid pastel for chips. */
  chip: string;
  /** Deeper tone for icons and text on the pastel. */
  ink: string;
}

export const ACCENT_STYLES: Record<Accent, AccentStyle> = {
  lavender: {
    surface: 'linear-gradient(135deg, #f1edff 0%, #d9d1ff 100%)',
    chip: '#ebe6ff',
    ink: '#5f5ce6',
  },
  mint: {
    surface: 'linear-gradient(135deg, #e6fcf1 0%, #bdf0d8 100%)',
    chip: '#dbf8ea',
    ink: '#119a66',
  },
  sky: {
    surface: 'linear-gradient(135deg, #e8f5ff 0%, #c3e2ff 100%)',
    chip: '#ddefff',
    ink: '#1b84cf',
  },
  peach: {
    surface: 'linear-gradient(135deg, #fff2e9 0%, #ffd3bc 100%)',
    chip: '#ffe8dc',
    ink: '#d4652d',
  },
  rose: {
    surface: 'linear-gradient(135deg, #fff0f5 0%, #ffc8da 100%)',
    chip: '#ffe3ec',
    ink: '#d83c6a',
  },
  lemon: {
    surface: 'linear-gradient(135deg, #fffae6 0%, #ffe69c 100%)',
    chip: '#fff3c8',
    ink: '#b58300',
  },
};

const ICONS: Record<string, LucideIcon> = {
  'digital-art': Sparkles,
  drawing: PenTool,
  painting: Palette,
  photography: Camera,
  '3d': Box,
  dance: Footprints,
  'music-video': Clapperboard,
  animation: Film,
};

export function categoryIcon(category: Pick<Category, 'slug' | 'mediaType'>): LucideIcon {
  return ICONS[category.slug] ?? (category.mediaType === 'video' ? Video : Image);
}

/** A photo of someone making work in the category: tournament covers and category tiles. */
const COVERS: Record<string, string> = {
  'digital-art': digitalArtCover,
  drawing: drawingCover,
  painting: paintingCover,
  photography: photographyCover,
  '3d': threeDCover,
  dance: danceCover,
  'music-video': musicVideoCover,
  animation: animationCover,
};

/** The category's cover photo; null for a category without one (it keeps the drawn art). */
export function categoryCover(category: Pick<Category, 'slug'>): string | null {
  return COVERS[category.slug] ?? null;
}

export function categoryName(category: Pick<Category, 'slug' | 'name'>, m: Messages): string {
  return m.categories[category.slug] ?? category.name;
}
