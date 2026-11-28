/**
 * Seeds the categories and a few active templates (sit & go tournaments).
 * Idempotent: existing categories (by slug) and templates (same category,
 * slots and fee) are left as they are. The running API's scheduler opens the
 * templates' tournaments on-chain.
 *
 *   npm run seed -w @und3r/api
 *
 * With PGlite (no DATABASE_URL) stop the API first: one process at a time
 * may open the database directory.
 */
import { join } from 'node:path';
import type { Accent, MediaType } from '@und3r/core';
import { and, eq } from 'drizzle-orm';
import { loadConfig } from '@/config';
import { openDatabase } from '@/db/client';
import { categories, templates } from '@/db/schema';
import { newId } from '@/lib/ids';

const CATEGORIES: { slug: string; name: string; mediaType: MediaType; accent: Accent }[] = [
  { slug: 'digital-art', name: 'Arte digital', mediaType: 'image', accent: 'lavender' },
  { slug: 'drawing', name: 'Dibujo', mediaType: 'image', accent: 'peach' },
  { slug: 'painting', name: 'Pintura', mediaType: 'image', accent: 'rose' },
  { slug: 'photography', name: 'Fotografía', mediaType: 'image', accent: 'sky' },
  { slug: '3d', name: '3D', mediaType: 'image', accent: 'mint' },
  { slug: 'dance', name: 'Baile', mediaType: 'video', accent: 'rose' },
  { slug: 'music-video', name: 'Videoclip', mediaType: 'video', accent: 'lemon' },
  { slug: 'animation', name: 'Animación', mediaType: 'video', accent: 'sky' },
];

const TEMPLATES: { category: string; slots: number; entryFeeUsd: number; themes: string[] }[] = [
  {
    category: 'drawing',
    slots: 50,
    entryFeeUsd: 1,
    themes: [
      'La profundidad del amor',
      'Ciudad de noche',
      'Mi lugar favorito',
      'Un retrato sin rostro',
      'Lo que el viento se llevó',
    ],
  },
  {
    category: 'digital-art',
    slots: 100,
    entryFeeUsd: 10,
    themes: [
      'Ciudad de noche',
      'El futuro que imagino',
      'Criaturas imposibles',
      'La profundidad del amor',
    ],
  },
  {
    category: 'dance',
    slots: 250,
    entryFeeUsd: 25,
    themes: ['Mi lugar favorito', 'Bailar bajo la lluvia', 'Raíces', 'Un solo paso'],
  },
  {
    category: 'photography',
    slots: 1000,
    entryFeeUsd: 10,
    themes: ['Ciudad de noche', 'Luz y sombra', 'Mi lugar favorito', 'Lo cotidiano'],
  },
];

async function assertApiStopped(port: number): Promise<void> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/v1/health`, {
      signal: AbortSignal.timeout(1000),
    });
    if (res.ok) {
      throw new Error(
        `the API is running on :${port}; stop it first (PGlite allows one process per database)`,
      );
    }
  } catch (err) {
    if ((err as Error).message.startsWith('the API is running')) throw err;
  }
}

async function main(): Promise<void> {
  const config = loadConfig();
  if (!config.databaseUrl) await assertApiStopped(config.port);
  const database = await openDatabase({
    url: config.databaseUrl ?? undefined,
    pgliteDir: config.databaseUrl ? undefined : join(config.dataDir, 'pglite'),
  });
  const { db } = database;
  try {
    let createdCategories = 0;
    for (const c of CATEGORIES) {
      const rows = await db
        .insert(categories)
        .values({ id: newId(), ...c })
        .onConflictDoNothing()
        .returning();
      createdCategories += rows.length;
    }
    const bySlug = new Map((await db.select().from(categories)).map((c) => [c.slug, c]));

    let createdTemplates = 0;
    for (const t of TEMPLATES) {
      const category = bySlug.get(t.category)!;
      const [existing] = await db
        .select()
        .from(templates)
        .where(
          and(
            eq(templates.categoryId, category.id),
            eq(templates.slots, t.slots),
            eq(templates.entryFeeUsd, t.entryFeeUsd),
          ),
        )
        .limit(1);
      if (existing) continue;
      await db.insert(templates).values({
        id: newId(),
        categoryId: category.id,
        slots: t.slots,
        entryFeeUsd: t.entryFeeUsd,
        themes: t.themes,
        submissionHours: 48,
        votingHours: 48,
        active: true,
      });
      createdTemplates += 1;
    }
    console.log(
      `seed: ${createdCategories} new categories (${bySlug.size} total), ${createdTemplates} new templates`,
    );
  } finally {
    await database.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
