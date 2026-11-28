import { and, asc, desc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { DbOrTx } from '@/db/client';
import { users, type UserRow } from '@/db/schema';
import { escapeLike, foldText, likeFolded } from '@/db/text-search';

export async function findUserById(db: DbOrTx, id: string): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ?? null;
}

export async function findUserByAddress(db: DbOrTx, address: string): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.address, address)).limit(1);
  return row ?? null;
}

export async function findUserByHandle(db: DbOrTx, handle: string): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.handle, handle)).limit(1);
  return row ?? null;
}

export async function findUsersByIds(db: DbOrTx, ids: string[]): Promise<Map<string, UserRow>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select()
    .from(users)
    .where(inArray(users.id, [...new Set(ids)]));
  return new Map(rows.map((u) => [u.id, u]));
}

export async function insertUser(
  db: DbOrTx,
  values: typeof users.$inferInsert,
): Promise<UserRow | null> {
  const [row] = await db.insert(users).values(values).onConflictDoNothing().returning();
  return row ?? null;
}

export async function updateUser(
  db: DbOrTx,
  id: string,
  patch: Partial<typeof users.$inferInsert>,
): Promise<UserRow> {
  const [row] = await db.update(users).set(patch).where(eq(users.id, id)).returning();
  return row;
}

/**
 * Users with a handle whose handle or display name contains `text` (case and
 * accent insensitive): prefix matches first (the handle, the name or one of
 * its words), then the rest, by handle.
 */
export async function searchUsers(db: DbOrTx, text: string, limit: number): Promise<UserRow[]> {
  const folded = escapeLike(foldText(text));
  const name = sql`coalesce(${users.displayName}, '')`;
  const isPrefix = sql`(${likeFolded(users.handle, `${folded}%`)} or ${likeFolded(name, `${folded}%`)} or ${likeFolded(name, `% ${folded}%`)})`;
  return db
    .select()
    .from(users)
    .where(
      and(
        isNotNull(users.handle),
        or(likeFolded(users.handle, `%${folded}%`), likeFolded(name, `%${folded}%`)),
      ),
    )
    .orderBy(desc(isPrefix), asc(users.handle), asc(users.id))
    .limit(limit);
}
