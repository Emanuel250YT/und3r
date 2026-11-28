import type { MediaRef, UserPublic } from '@und3r/core';
import { ImageIcon } from 'lucide-react';
import { Link } from 'react-router';
import { MediaView } from '@/components/media/MediaView';
import { Avatar, cx } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { displayName } from '@/lib/format';

/**
 * One work as voters see it (the user's sketch): author and "see profile" on
 * top, the work, its title in quotes and its hashtags.
 */
export function VoteCardView({
  author,
  title,
  tags,
  media,
  className,
  playable,
}: {
  author: UserPublic;
  title: string;
  tags: string[];
  media: MediaRef | null;
  className?: string;
  playable?: boolean;
}) {
  const { m } = useI18n();
  const name = author.handle ?? displayName(author);
  return (
    <article className={cx('panel flex flex-col p-3.5 sm:p-4', className)}>
      <header className="flex items-center gap-2.5 px-1 pb-3">
        <Avatar url={author.avatarUrl} name={name} size={36} />
        <span className="min-w-0 flex-1 truncate font-display text-[17px] font-semibold">
          {author.handle ? `@${author.handle}` : name}
        </span>
        {author.handle && (
          <Link
            to={`/u/${author.handle}`}
            className="shrink-0 rounded-full border-[2.5px] border-ink bg-white px-3.5 py-1.5 font-display text-[14px] font-medium text-ink shadow-[2px_2px_0_0_var(--color-ink)] transition hover:bg-iris-soft"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {m.vote.seeProfile}
          </Link>
        )}
      </header>
      <div className="relative aspect-[4/5] overflow-hidden rounded-[22px] border-[2.5px] border-ink bg-mist">
        {media ? (
          <MediaView media={media} alt={title} playable={playable} autoPlay={playable} />
        ) : (
          <div className="grid h-full place-items-center text-haze">
            <ImageIcon className="size-12" strokeWidth={1.5} />
          </div>
        )}
      </div>
      <div className="px-1 pt-3.5 pb-1">
        <h2 className="text-[24px] leading-snug font-semibold">«{title}»</h2>
        {tags.length > 0 && (
          <p className="mt-1 flex flex-wrap gap-x-2 font-display text-[16px] font-medium text-iris-deep">
            {tags.map((tag) => (
              <span key={tag}>#{tag}</span>
            ))}
          </p>
        )}
      </div>
    </article>
  );
}
