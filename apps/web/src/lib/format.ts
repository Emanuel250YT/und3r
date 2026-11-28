import { stroopsToDecimal } from '@und3r/core';

/** "$8.000" / "$9,44" in Spanish, "$8,000" / "$9.44" in English. Amounts are stroops. */
export function formatUsd(
  amount: bigint | string,
  locale: string,
  opts: { compact?: boolean } = {},
) {
  const value = Number(stroopsToDecimal(amount));
  if (opts.compact && Math.abs(value) >= 10_000) {
    return `$${new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value)}`;
  }
  const whole = Number.isInteger(value);
  return `$${new Intl.NumberFormat(locale, {
    useGrouping: 'always',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(value)}`;
}

/** Whole dollars ("$1.000"). */
export function formatDollars(usd: number, locale: string) {
  return `$${new Intl.NumberFormat(locale, { useGrouping: 'always' }).format(usd)}`;
}

export function formatCount(n: number, locale: string) {
  return new Intl.NumberFormat(locale, { useGrouping: 'always' }).format(n);
}

export function formatDate(iso: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function formatDay(iso: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(iso),
  );
}

/** "en 3 h", "hace 5 min". */
export function formatRelative(iso: string, locale: string, now = Date.now()) {
  const diff = new Date(iso).getTime() - now;
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' });
  const abs = Math.abs(diff);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (abs < hour) return rtf.format(Math.round(diff / minute), 'minute');
  if (abs < 2 * day) return rtf.format(Math.round(diff / hour), 'hour');
  return rtf.format(Math.round(diff / day), 'day');
}

export function shortAddress(address: string) {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/** The name to show for a user: display name, @handle or a short address. */
export function displayName(user: {
  displayName: string | null;
  handle: string | null;
  address: string;
}) {
  return user.displayName ?? (user.handle ? `@${user.handle}` : shortAddress(user.address));
}
