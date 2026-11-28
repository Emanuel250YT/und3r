import { STROOPS_PER_UNIT, TOKEN_DECIMALS } from '@/rules';

/** Stroops (bigint or decimal string) as a decimal string with up to 7 decimals: 12500000n → "1.25". */
export function stroopsToDecimal(amount: bigint | string): string {
  const value = typeof amount === 'string' ? BigInt(amount) : amount;
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / STROOPS_PER_UNIT;
  const frac = (abs % STROOPS_PER_UNIT).toString().padStart(TOKEN_DECIMALS, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

/** Stroops as a JavaScript number of whole units, for display only. */
export function stroopsToNumber(amount: bigint | string): number {
  return Number(stroopsToDecimal(amount));
}

/** A decimal amount ("1.25") in stroops. Throws on more than 7 decimals. */
export function decimalToStroops(amount: string): bigint {
  const m = /^(-)?(\d+)(?:\.(\d{1,7}))?$/.exec(amount.trim());
  if (!m) throw new Error(`not a token amount: ${amount}`);
  const value = BigInt(m[2]) * STROOPS_PER_UNIT + BigInt((m[3] ?? '').padEnd(TOKEN_DECIMALS, '0'));
  return m[1] ? -value : value;
}
