import type { Category, CategoryInput } from '@und3r/core';
import type { Db } from '@/db/client';
import type { Clock } from '@/lib/clock';
import { conflict } from '@/lib/errors';
import { newId } from '@/lib/ids';
import { insertCategory, listCategories } from '@/modules/categories/repository';
import { toCategory } from '@/modules/dto';

export class CategoriesService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  async list(): Promise<Category[]> {
    return (await listCategories(this.db)).map((r) => toCategory(r.category, r.openCount));
  }

  async create(input: CategoryInput): Promise<Category> {
    const row = await insertCategory(this.db, {
      id: newId(),
      ...input,
      createdAt: this.clock.now(),
    });
    if (!row) throw conflict(`a category with slug "${input.slug}" exists`);
    return toCategory(row, 0);
  }
}
