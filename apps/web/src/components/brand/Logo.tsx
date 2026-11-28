import { MARK, WORD } from '@/components/brand/logo-paths';
import { cx } from '@/components/ui/primitives';

/** The brand blue of the logo artwork (docs/brand/und3r-logo.jpeg). */
export const LOGO_BLUE = '#1a9bd3';

/** The hand-drawn U with its 3. `size` is the height in pixels. */
export function LogoMark({
  size = 40,
  color = LOGO_BLUE,
  className,
}: {
  size?: number;
  color?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox={`0 0 ${MARK.width} ${MARK.height}`}
      height={size}
      width={(size * MARK.width) / MARK.height}
      className={cx('shrink-0', className)}
      aria-hidden
    >
      <path d={MARK.d} fill={color} fillRule="evenodd" />
    </svg>
  );
}

/** The UND3R wordmark. `size` is the height in pixels. */
export function LogoWord({
  size = 20,
  color = LOGO_BLUE,
  className,
}: {
  size?: number;
  color?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox={`0 0 ${WORD.width} ${WORD.height}`}
      height={size}
      width={(size * WORD.width) / WORD.height}
      className={cx('shrink-0', className)}
      aria-hidden
    >
      <path d={WORD.d} fill={color} fillRule="evenodd" />
    </svg>
  );
}

/** Mark beside the wordmark, for bars and headers. */
export function Logo({
  size = 34,
  color = LOGO_BLUE,
  className,
}: {
  size?: number;
  color?: string;
  className?: string;
}) {
  return (
    <span className={cx('inline-flex items-center gap-2', className)} aria-label="und3r" role="img">
      <LogoMark size={size} color={color} />
      <LogoWord size={size * 0.42} color={color} />
    </span>
  );
}

/** The logo as drawn: mark over wordmark. */
export function LogoStacked({ size = 120, color = LOGO_BLUE }: { size?: number; color?: string }) {
  return (
    <span className="inline-flex flex-col items-center gap-3" aria-label="und3r" role="img">
      <LogoMark size={size} color={color} />
      <LogoWord size={size * 0.24} color={color} />
    </span>
  );
}
