import type { Template, TemplateInput } from '@und3r/core';
import { sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { templates, type TemplateRow, type TournamentRow } from '@/db/schema';
import type { Clock } from '@/lib/clock';
import { invalid, notFound } from '@/lib/errors';
import { newId } from '@/lib/ids';
import {
  findCategoriesByIds,
  findCategory,
  openCountsByCategory,
} from '@/modules/categories/repository';
import { toTemplate } from '@/modules/dto';
import {
  activeTemplates,
  findTemplate,
  insertTemplate,
  listTemplates,
  openTournamentIds,
  updateTemplate,
} from '@/modules/templates/repository';
import type { TournamentsService } from '@/modules/tournaments/service';
import { openTournamentOfTemplate } from '@/modules/tournaments/repository';

/** Automatic (sit & go) tournaments: every active template keeps one open tournament. */
export class TemplatesService {
  constructor(
    private readonly db: Db,
    private readonly tournaments: TournamentsService,
    private readonly clock: Clock,
  ) {}

  async list(): Promise<Template[]> {
    return this.views(await listTemplates(this.db));
  }

  async create(input: TemplateInput): Promise<Template> {
    if (!(await findCategory(this.db, input.categoryId))) {
      throw invalid('categoryId: no such category');
    }
    const row = await insertTemplate(this.db, {
      id: newId(),
      ...input,
      createdAt: this.clock.now(),
    });
    return (await this.views([row]))[0];
  }

  async update(id: string, patch: Partial<TemplateInput>): Promise<Template> {
    const current = await findTemplate(this.db, id);
    if (!current) throw notFound('template not found');
    if (patch.categoryId && !(await findCategory(this.db, patch.categoryId))) {
      throw invalid('categoryId: no such category');
    }
    const themesChanged = patch.themes !== undefined;
    const row = await updateTemplate(this.db, id, {
      ...patch,
      ...(themesChanged ? { themeCursor: 0 } : {}),
    });
    return (await this.views([row]))[0];
  }

  /** Opens a tournament for every active template that has none. */
  async ensureAll(): Promise<TournamentRow[]> {
    const opened: TournamentRow[] = [];
    for (const template of await activeTemplates(this.db)) {
      const t = await this.ensureOpen(template);
      if (t) opened.push(t);
    }
    return opened;
  }

  /** Opens the template's next tournament (next theme in rotation) unless one is open. */
  async ensureOpen(template: TemplateRow): Promise<TournamentRow | null> {
    if (!template.active || template.themes.length === 0) return null;
    if (await openTournamentOfTemplate(this.db, template.id)) return null;
    const category = await findCategory(this.db, template.categoryId);
    if (!category) return null;
    const theme = template.themes[template.themeCursor % template.themes.length];
    const opened = await this.tournaments.open({
      categoryId: category.id,
      title: (id) => `${category.name} #${id}`,
      theme,
      slots: template.slots,
      entryFeeUsd: template.entryFeeUsd,
      submissionHours: template.submissionHours,
      votingHours: template.votingHours,
      origin: 'auto',
      templateId: template.id,
    });
    await this.db
      .update(templates)
      .set({ themeCursor: sql`${templates.themeCursor} + 1` })
      .where(sql`${templates.id} = ${template.id}`);
    return opened;
  }

  private async views(rows: TemplateRow[]): Promise<Template[]> {
    const categoryIds = rows.map((r) => r.categoryId);
    const cats = await findCategoriesByIds(this.db, categoryIds);
    const openCounts = await openCountsByCategory(this.db, categoryIds);
    const open = await openTournamentIds(
      this.db,
      rows.map((r) => r.id),
    );
    return rows.map((r) =>
      toTemplate(
        r,
        cats.get(r.categoryId)!,
        openCounts.get(r.categoryId) ?? 0,
        open.get(r.id) ?? null,
      ),
    );
  }
}
