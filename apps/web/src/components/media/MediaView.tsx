import type { MediaRef } from '@und3r/core';
import { Play } from 'lucide-react';
import { cx } from '@/components/ui/primitives';

/**
 * An uploaded work. Videos in thumbnails are a still with a play mark; in
 * `playable` mode they loop muted and get controls on tap.
 */
export function MediaView({
  media,
  alt,
  className,
  playable,
  autoPlay,
}: {
  media: MediaRef;
  alt: string;
  className?: string;
  playable?: boolean;
  autoPlay?: boolean;
}) {
  if (media.type === 'image') {
    return (
      <img
        src={media.url}
        alt={alt}
        loading="lazy"
        draggable={false}
        className={cx('h-full w-full object-cover', className)}
      />
    );
  }
  if (playable) {
    return (
      <video
        src={media.url}
        poster={media.posterUrl ?? undefined}
        className={cx('h-full w-full bg-ink object-cover', className)}
        playsInline
        loop
        muted={autoPlay}
        autoPlay={autoPlay}
        controls
        preload="metadata"
        aria-label={alt}
      />
    );
  }
  return (
    <div className={cx('relative h-full w-full bg-ink', className)}>
      {media.posterUrl ? (
        <img
          src={media.posterUrl}
          alt={alt}
          loading="lazy"
          className="h-full w-full object-cover"
        />
      ) : (
        <video
          src={`${media.url}#t=0.5`}
          className="h-full w-full object-cover"
          preload="metadata"
          muted
          playsInline
          aria-label={alt}
        />
      )}
      <span className="absolute inset-0 grid place-items-center">
        <span className="grid size-10 place-items-center rounded-full bg-white/85 text-ink shadow">
          <Play className="ml-0.5 size-4.5 fill-current" />
        </span>
      </span>
    </div>
  );
}
