import { sql, type AnyColumn, type SQL } from 'drizzle-orm';

/**
 * Case and accent insensitive text matching that runs the same on PGlite and
 * Postgres (no `unaccent` extension): both the column and the search text are
 * folded with the same table (accented Latin letters to their base letter),
 * then lowercased, and compared with LIKE.
 */

const FOLD_FROM = 'ÁÀÂÄÃáàâäãÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÖÕóòôöõÚÙÛÜúùûüÑñÇç';
const FOLD_TO = 'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuNnCc';

const FOLD_MAP = new Map([...FOLD_FROM].map((c, i) => [c, FOLD_TO[i]]));

/** The search text folded like `folded()` folds a column (composed first: `o` + U+0301 is `ó`). */
export function foldText(text: string): string {
  return [...text.normalize('NFC')]
    .map((c) => FOLD_MAP.get(c) ?? c)
    .join('')
    .toLowerCase();
}

/** A column (or expression) folded for matching. */
export function folded(column: AnyColumn | SQL): SQL {
  return sql`lower(translate(${column}, ${FOLD_FROM}, ${FOLD_TO}))`;
}

/** Escapes LIKE's wildcards (and the escape character itself) in user input. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** `column` (folded) LIKE `pattern` (built from `escapeLike(foldText(...))`). */
export function likeFolded(column: AnyColumn | SQL, pattern: string): SQL {
  return sql`${folded(column)} like ${pattern} escape '\\'`;
}
