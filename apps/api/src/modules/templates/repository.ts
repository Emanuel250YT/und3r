import { and, asc, eq, inArray } from 'drizzle-orm';
import type { DbOrTx } from '@/db/client';
import { templates, tournaments, type TemplateRow } from '@/db/schema';

export async function listTemplates(db: DbOrTx): Promise<TemplateRow[]> {
  return db.select().from(templates).orderBy(asc(templates.createdAt), asc(templates.id));
}

export async function activeTemplates(db: DbOrTx): Promise<TemplateRow[]> {
  return db
    .select()
    .from(templates)
    .where(eq(templates.active, true))
    .orderBy(asc(templates.createdAt), asc(templates.id));
}

export async function findTemplate(db: DbOrTx, id: string): Promise<TemplateRow | null> {
  const [row] = await db.select().from(templates).where(eq(templates.id, id)).limit(1);
  return row ?? null;
}

export async function insertTemplate(
  db: DbOrTx,
  values: typeof templates.$inferInsert,
): Promise<TemplateRow> {
  const [row] = await db.insert(templates).values(values).returning();
  return row;
}

export async function updateTemplate(
  db: DbOrTx,
  id: string,
  patch: Partial<typeof templates.$inferInsert>,
): Promise<TemplateRow> {
  const [row] = await db.update(templates).set(patch).where(eq(templates.id, id)).returning();
  return row;
}

/** Open tournament ids by template. */
export async function openTournamentIds(
  db: DbOrTx,
  templateIds: string[],
): Promise<Map<string, number>> {
  if (templateIds.length === 0) return new Map();
  const rows = await db
    .select({ templateId: tournaments.templateId, id: tournaments.id })
    .from(tournaments)
    .where(and(inArray(tournaments.templateId, templateIds), eq(tournaments.status, 'open')));
  return new Map(rows.map((r) => [r.templateId!, r.id]));
}
