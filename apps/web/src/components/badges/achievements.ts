import type { AchievementId } from '@und3r/core';
import {
  Crown,
  Heart,
  Medal,
  Palette,
  Star,
  Ticket,
  Trophy,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { BadgeShape, BadgeTone } from '@/components/badges/Badge3D';

export const ACHIEVEMENT_STYLE: Record<
  AchievementId,
  { shape: BadgeShape; tone: BadgeTone; icon: LucideIcon }
> = {
  first_entry: { shape: 'pentagon', tone: 'green', icon: Ticket },
  first_submission: { shape: 'hexagon', tone: 'sky', icon: Palette },
  voter: { shape: 'circle', tone: 'rose', icon: Heart },
  top_half: { shape: 'shield', tone: 'mint', icon: Star },
  top_ten: { shape: 'shield', tone: 'purple', icon: Medal },
  podium: { shape: 'pentagon', tone: 'peach', icon: Crown },
  champion: { shape: 'octagon', tone: 'gold', icon: Trophy },
  big_stage: { shape: 'hexagon', tone: 'silver', icon: Users },
};
