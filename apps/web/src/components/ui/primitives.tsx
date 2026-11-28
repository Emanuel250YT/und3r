import { LoaderCircle } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router';

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

type Variant = 'go' | 'primary' | 'dark' | 'soft' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

/** Inked, flat-shadowed buttons that sink when pressed (ghost stays flat). */
const INKED =
  'border-[2.5px] border-ink shadow-[3px_3px_0_0_var(--color-ink)] hover:-translate-y-px hover:shadow-[4px_4px_0_0_var(--color-ink)] active:translate-x-[3px] active:translate-y-[3px] active:shadow-none disabled:shadow-[3px_3px_0_0_var(--color-ink)] disabled:translate-0';

const VARIANTS: Record<Variant, string> = {
  go: `bg-mint text-ink ${INKED}`,
  primary: `bg-iris text-ink ${INKED}`,
  dark: `bg-ink text-white ${INKED}`,
  soft: `bg-white text-ink ${INKED}`,
  ghost: 'text-iris-deep hover:bg-iris-soft',
  danger: `bg-rose-soft text-ink ${INKED}`,
};

const SIZES: Record<Size, string> = {
  sm: 'h-9 px-4 text-[13px] gap-1.5',
  md: 'h-12 px-6 text-[15px] gap-2',
  lg: 'h-14 px-7 text-[16px] gap-2.5',
};

function buttonClass(variant: Variant, size: Size, block?: boolean, className?: string) {
  return cx(
    'inline-flex select-none items-center justify-center rounded-full font-display font-semibold tracking-[0.005em] transition-[translate,box-shadow,background-color] duration-100 disabled:opacity-50',
    VARIANTS[variant],
    SIZES[size],
    block && 'w-full',
    className,
  );
}

export function Button({
  variant = 'primary',
  size = 'md',
  block,
  busy,
  className,
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  block?: boolean;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={buttonClass(variant, size, block, className)}
    >
      {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function ButtonLink({
  to,
  variant = 'primary',
  size = 'md',
  block,
  className,
  children,
}: {
  to: string;
  variant?: Variant;
  size?: Size;
  block?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link to={to} className={buttonClass(variant, size, block, className)}>
      {children}
    </Link>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle className={cx('size-6 animate-spin text-iris', className)} aria-hidden />;
}

export function PageLoader() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <Spinner />
    </div>
  );
}

export function Avatar({
  url,
  name,
  size = 40,
  className,
}: {
  url: string | null | undefined;
  name: string;
  size?: number;
  className?: string;
}) {
  const initial = name.replace(/^@/, '').slice(0, 1).toUpperCase() || '?';
  return url ? (
    <img
      src={url}
      alt=""
      width={size}
      height={size}
      className={cx('shrink-0 rounded-full border-2 border-ink bg-mist object-cover', className)}
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      aria-hidden
      className={cx(
        'grid shrink-0 place-items-center rounded-full border-2 border-ink bg-iris-soft font-display font-semibold text-ink',
        className,
      )}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {initial}
    </span>
  );
}

export function SectionHeader({
  title,
  action,
  className,
}: {
  title: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('mb-3 flex items-end justify-between gap-3', className)}>
      <h2 className="text-[22px] font-semibold text-ink">{title}</h2>
      {action}
    </div>
  );
}

export function SeeAll({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="font-display text-[15px] font-semibold text-iris-deep underline decoration-2 underline-offset-4 hover:text-ink"
    >
      {children}
    </Link>
  );
}

export function EmptyState({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-(--radius-card) border-[2.5px] border-dashed border-ink/40 bg-white/70 px-6 py-10 text-center">
      {icon && <div className="text-iris">{icon}</div>}
      {title && <p className="font-display text-[17px] font-semibold">{title}</p>}
      {children && <div className="max-w-sm text-[14px] text-slate">{children}</div>}
    </div>
  );
}

/** `mark` draws a notch at that value (a tournament's start minimum). */
export function ProgressBar({
  value,
  max,
  mark,
  className,
}: {
  value: number;
  max: number;
  mark?: number;
  className?: string;
}) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const markPct = mark !== undefined && max > 0 ? Math.min(100, (mark / max) * 100) : null;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={cx(
        'relative h-3 overflow-hidden rounded-full border-2 border-ink bg-white',
        className,
      )}
    >
      <div
        className="stripes h-full rounded-r-full border-r-2 border-ink bg-mint transition-[width] duration-500"
        style={{ width: `${pct}%` }}
      />
      {markPct !== null && (
        <span
          aria-hidden
          className="absolute inset-y-0 w-[3px] -translate-x-1/2 bg-ink"
          style={{ left: `${markPct}%` }}
        />
      )}
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={cx(
        'inline-flex rounded-full border-[2.5px] border-ink bg-white p-1 shadow-(--shadow-soft)',
        className,
      )}
    >
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            'h-9 rounded-full px-4 font-display text-[15px] font-medium whitespace-nowrap transition',
            o.value === value ? 'bg-iris text-ink' : 'text-slate hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Stat({
  label,
  value,
  className,
}: {
  label: string;
  value: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('min-w-0', className)}>
      <div className="text-[12.5px] font-bold text-slate">{label}</div>
      <div className="font-display text-[18px] font-semibold text-ink">{value}</div>
    </div>
  );
}
