import { describe, expect, it } from 'vitest';
import { en } from '@/i18n/en';
import { es } from '@/i18n/es';
import { fill } from '@/i18n';
import { formatUsd, shortAddress } from '@/lib/format';

describe('formatUsd', () => {
  it('formats stroops in both languages', () => {
    expect(formatUsd(80_000_000_000n, 'es')).toBe('$8.000');
    expect(formatUsd(80_000_000_000n, 'en-US')).toBe('$8,000');
    expect(formatUsd('94400000', 'es')).toBe('$9,44');
    expect(formatUsd('94400000', 'en-US')).toBe('$9.44');
    expect(formatUsd(900_000_000_000n, 'en-US', { compact: true })).toBe('$90K');
  });
});

describe('i18n', () => {
  it('fills placeholders and keeps unknown ones', () => {
    expect(fill('Hola, {name}', { name: 'Ana' })).toBe('Hola, Ana');
    expect(fill('{a} {b}', { a: 1 })).toBe('1 {b}');
  });

  it('keeps the same placeholders in every language', () => {
    const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort();
    const walk = (a: unknown, b: unknown, path: string) => {
      if (typeof a === 'string') {
        expect(placeholders(b as string), path).toEqual(placeholders(a));
        return;
      }
      if (a && typeof a === 'object') {
        for (const key of Object.keys(a)) {
          walk(
            (a as Record<string, unknown>)[key],
            (b as Record<string, unknown>)[key],
            `${path}.${key}`,
          );
        }
      }
    };
    walk(es, en, 'm');
  });
});

describe('shortAddress', () => {
  it('keeps both ends', () => {
    expect(shortAddress('GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUV')).toBe(
      'GABC…STUV',
    );
  });
});
