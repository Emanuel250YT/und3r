import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { DbOrTx } from '@/db/client';
import { categories, tournaments, type CategoryRow } from '@/db/schema';

/** Every category with its open tournaments (one grouped query). */
export async function listCategories(
  db: DbOrTx,
): Promise<{ category: CategoryRow; openCount: number }[]> {
  const rows = await db
    .select({ category: categories, openCount: sql<number>`count(${tournaments.id})::int` })
    .from(categories)
    .leftJoin(
      tournaments,
      and(eq(tournaments.categoryId, categories.id), eq(tournaments.status, 'open')),
    )
    .groupBy(categories.id)
    .orderBy(asc(categories.createdAt), asc(categories.slug));
  return rows.map((r) => ({ category: r.category, openCount: Number(r.openCount) }));
}

/** Open tournaments per category, for the given categories (absent ones have none). */
export async function openCountsByCategory(
  db: DbOrTx,
  ids: string[],
): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ categoryId: tournaments.categoryId, n: sql<number>`count(*)::int` })
    .from(tournaments)
    .where(and(inArray(tournaments.categoryId, [...new Set(ids)]), eq(tournaments.status, 'open')))
    .groupBy(tournaments.categoryId);
  return new Map(rows.map((r) => [r.categoryId, Number(r.n)]));
}

export async function findCategory(db: DbOrTx, id: string): Promise<CategoryRow | null> {
  const [row] = await db.select().from(categories).where(eq(categories.id, id)).limit(1);
  return row ?? null;
}

/** By id or slug. */
export async function findCategoryByRef(db: DbOrTx, ref: string): Promise<CategoryRow | null> {
  const [row] = await db
    .select()
    .from(categories)
    .where(or(eq(categories.id, ref), eq(categories.slug, ref)))
    .limit(1);
  return row ?? null;
}

export async function findCategoriesByIds(
  db: DbOrTx,
  ids: string[],
): Promise<Map<string, CategoryRow>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select()
    .from(categories)
    .where(inArray(categories.id, [...new Set(ids)]));
  return new Map(rows.map((c) => [c.id, c]));
}

export async function insertCategory(
  db: DbOrTx,
  values: typeof categories.$inferInsert,
): Promise<CategoryRow | null> {
  const [row] = await db.insert(categories).values(values).onConflictDoNothing().returning();
  return row ?? null;
}
