import type { z } from 'zod';
import { invalid } from '@/lib/errors';

/** Parses `value` with `schema`; a ZodError becomes a 400 `invalid_request` in the error handler. */
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  return schema.parse(value ?? {});
}

/** A route's numeric id parameter (tournament ids are positive integers). */
export function parseTournamentId(value: unknown): number {
  const s = typeof value === 'string' ? value : '';
  if (!/^\d{1,15}$/.test(s) || Number(s) <= 0) return -1;
  return Number(s);
}

/** An ISO-8601 timestamp from a request field (400 `invalid_request` when it is not one). */
export function parseIsoDate(value: string, field: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw invalid(`${field}: not a date`);
  return date;
}
