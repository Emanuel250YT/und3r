import type { PodiumItem } from '@und3r/core';
import { Trophy } from 'lucide-react';
import { Link } from 'react-router';
import { Badge3D } from '@/components/badges/Badge3D';
import { MediaView } from '@/components/media/MediaView';
import { cx } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { displayName, formatUsd } from '@/lib/format';

const BADGES = [
  { shape: 'octagon', tone: 'gold' },
  { shape: 'hexagon', tone: 'silver' },
  { shape: 'pentagon', tone: 'peach' },
] as const;

/** The top three: 2nd, 1st, 3rd, with 1st raised. */
export function Podium({ items }: { items: PodiumItem[] }) {
  const { locale } = useI18n();
  const order = [items[1], items[0], items[2]].filter(Boolean) as PodiumItem[];
  return (
    <div className="grid grid-cols-3 items-end gap-3">
      {order.map((item) => {
        const badge = BADGES[item.rank - 1];
        const first = item.rank === 1;
        return (
          <div
            key={item.entryId}
            className={cx('flex flex-col items-center', first ? 'pb-0' : 'pb-1')}
          >
            <div
              className={cx(
                'relative w-full overflow-hidden rounded-[20px] bg-mist border-[2.5px] border-ink shadow-[3px_3px_0_0_var(--color-ink)]',
                first ? 'aspect-[4/5]' : 'aspect-square',
              )}
            >
              <MediaView media={item.media} alt={item.title} />
            </div>
            <div className="-mt-7 mb-1">
              {badge && (
                <Badge3D
                  shape={badge.shape}
                  tone={badge.tone}
                  icon={first ? Trophy : undefined}
                  label={first ? undefined : String(item.rank)}
                  size={first ? 58 : 46}
                />
              )}
            </div>
            <p className="line-clamp-1 text-center text-[14px] font-bold">{item.title}</p>
            <Link
              to={item.author.handle ? `/u/${item.author.handle}` : '#'}
              className="line-clamp-1 text-center text-[12.5px] text-slate hover:text-iris"
            >
              {displayName(item.author)}
            </Link>
            <p className="mt-0.5 text-[15px] font-display font-semibold text-gradient-go">
              {formatUsd(item.prize, locale)}
            </p>
          </div>
        );
      })}
    </div>
  );
}
