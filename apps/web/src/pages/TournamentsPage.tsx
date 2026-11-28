import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ENTRY_FEES_USD,
  SLOT_SIZES,
  TOURNAMENT_SORTS,
  type Category,
  type TournamentQuery,
  type TournamentSort,
} from '@und3r/core';
import { Search, SlidersHorizontal, Trophy, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { PageTitle } from '@/components/layout/AppShell';
import {
  ACCENT_STYLES,
  categoryCover,
  categoryIcon,
  categoryName,
} from '@/components/tournament/category-style';
import { TournamentCard } from '@/components/tournament/TournamentCard';
import { Dialog } from '@/components/ui/Dialog';
import { Button, EmptyState, PageLoader, cx } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { api } from '@/lib/api';
import { formatCount, formatDollars } from '@/lib/format';
import { useSession } from '@/lib/session';

type StatusTab = 'all' | 'open' | 'live' | 'finished' | 'mine';
const STATUS_TABS: StatusTab[] = ['all', 'open', 'live', 'finished', 'mine'];

/** The list's filters live in the URL, so they survive reloads and can be shared. */
function useFilters() {
  const [params, setParams] = useSearchParams();
  const status = (STATUS_TABS as string[]).includes(params.get('status') ?? '')
    ? (params.get('status') as StatusTab)
    : 'all';
  const sort = (TOURNAMENT_SORTS as readonly string[]).includes(params.get('sort') ?? '')
    ? (params.get('sort') as TournamentSort)
    : 'featured';
  const filters = {
    q: params.get('q') ?? '',
    status,
    category: params.get('category') ?? '',
    slots: params.get('slots') ?? '',
    fee: params.get('fee') ?? '',
    sort,
  };
  const set = (patch: Partial<Record<keyof typeof filters, string>>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      const isDefault =
        !value || (key === 'status' && value === 'all') || (key === 'sort' && value === 'featured');
      if (isDefault) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const clear = () => setParams(new URLSearchParams(), { replace: true });
  return { filters, set, clear };
}

function ChipButton({
  active,
  onClick,
  children,
  className,
  style,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      style={style}
      className={cx(
        'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border-[2.5px] border-ink px-4 font-display text-[15px] font-medium text-ink transition',
        active ? 'bg-iris shadow-[3px_3px_0_0_var(--color-ink)]' : 'bg-white hover:bg-iris-soft',
        className,
      )}
    >
      {children}
    </button>
  );
}

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="border-0 p-0">
      <legend className="mb-2.5 font-display text-[16px] font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

/** Order, size and entry fee: in the sidebar on wide screens, in a sheet on phones. */
function FineFilters({ f }: { f: ReturnType<typeof useFilters> }) {
  const { m, f: fill, locale } = useI18n();
  const { filters, set } = f;
  return (
    <div className="flex flex-col gap-6">
      <FilterGroup title={m.list.sort}>
        <select
          aria-label={m.list.sort}
          value={filters.sort}
          onChange={(e) => set({ sort: e.target.value })}
          className="field py-2.5"
        >
          {TOURNAMENT_SORTS.map((s) => (
            <option key={s} value={s}>
              {m.list.sorts[s]}
            </option>
          ))}
        </select>
      </FilterGroup>
      <FilterGroup title={m.list.size}>
        <div className="flex flex-wrap gap-2">
          {SLOT_SIZES.map((s) => (
            <ChipButton
              key={s}
              active={filters.slots === String(s)}
              onClick={() => set({ slots: filters.slots === String(s) ? '' : String(s) })}
              className="h-9 px-3.5 text-[14px]"
            >
              {fill(m.list.slotsOption, { n: formatCount(s, locale) })}
            </ChipButton>
          ))}
        </div>
      </FilterGroup>
      <FilterGroup title={m.list.fee}>
        <div className="flex flex-wrap gap-2">
          {ENTRY_FEES_USD.map((x) => (
            <ChipButton
              key={x}
              active={filters.fee === String(x)}
              onClick={() => set({ fee: filters.fee === String(x) ? '' : String(x) })}
              className="h-9 px-3.5 text-[14px]"
            >
              {formatDollars(x, locale)}
            </ChipButton>
          ))}
        </div>
      </FilterGroup>
    </div>
  );
}

function CategoryList({
  categories,
  selected,
  onPick,
}: {
  categories: Category[];
  selected: string;
  onPick: (slug: string) => void;
}) {
  const { m, plural } = useI18n();
  const row = (active: boolean) =>
    cx(
      'flex w-full items-center gap-3 rounded-[16px] border-[2.5px] px-3 py-2 text-left font-display text-[15.5px] font-medium transition',
      active
        ? 'border-ink shadow-[3px_3px_0_0_var(--color-ink)]'
        : 'border-transparent hover:bg-mist',
    );
  return (
    <ul className="flex flex-col gap-1.5">
      <li>
        <button
          type="button"
          onClick={() => onPick('')}
          aria-pressed={!selected}
          className={cx(row(!selected), !selected && 'bg-iris')}
        >
          <span className="grid size-8 place-items-center rounded-xl border-2 border-ink bg-white">
            <Trophy className="size-4" strokeWidth={2.4} />
          </span>
          {m.list.allCategories}
        </button>
      </li>
      {categories.map((c) => {
        const Icon = categoryIcon(c);
        const style = ACCENT_STYLES[c.accent];
        const active = selected === c.slug;
        return (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => onPick(active ? '' : c.slug)}
              aria-pressed={active}
              className={row(active)}
              style={active ? { background: style.chip } : undefined}
            >
              <span
                className="grid size-8 place-items-center rounded-xl border-2 border-ink bg-white"
                style={{ color: style.ink }}
              >
                <Icon className="size-4" strokeWidth={2.4} />
              </span>
              <span className="min-w-0 flex-1 truncate">{categoryName(c, m)}</span>
              {c.openCount > 0 && (
                <span className="rounded-full border-2 border-ink bg-mint px-2 font-display text-[12.5px] font-medium">
                  {plural(m.list.openCount, c.openCount)}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function TournamentsPage() {
  const { m, f, plural, locale } = useI18n();
  const { user } = useSession();
  const filterState = useFilters();
  const { filters, set, clear } = filterState;
  const [sheet, setSheet] = useState(false);

  // the search box types locally and writes to the URL after a pause
  const [draft, setDraft] = useState(filters.q);
  const lastQ = useRef(filters.q);
  useEffect(() => {
    if (filters.q !== lastQ.current) {
      lastQ.current = filters.q;
      setDraft(filters.q);
    }
  }, [filters.q]);
  useEffect(() => {
    const id = setTimeout(() => {
      if (draft.trim() !== filters.q) {
        lastQ.current = draft.trim();
        set({ q: draft.trim() });
      }
    }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const query: Partial<TournamentQuery> = {
    q: filters.q || undefined,
    sort: filters.sort,
    status: filters.status === 'mine' ? 'all' : filters.status,
    category: filters.category || undefined,
    slots: filters.slots ? Number(filters.slots) : undefined,
    fee: filters.fee ? Number(filters.fee) : undefined,
    mine: filters.status === 'mine' ? 1 : undefined,
  };
  const list = useQuery({
    queryKey: ['tournaments', 'list', query],
    queryFn: () => api.tournaments(query),
    enabled: filters.status !== 'mine' || !!user,
    placeholderData: keepPreviousData,
  });
  const categories = useQuery({
    queryKey: ['categories'],
    queryFn: api.categories,
    staleTime: 60_000,
  });
  const selectedCategory = categories.data?.items.find((c) => c.slug === filters.category);

  const tabs = STATUS_TABS.filter((s) => s !== 'mine' || user);
  const tabLabel = (s: StatusTab) => (s === 'all' ? m.list.any : m.list.tabs[s]);

  // the filters in effect, each removable on its own
  const active = useMemo(() => {
    const out: { key: string; label: string; clear: () => void }[] = [];
    if (filters.q) out.push({ key: 'q', label: `«${filters.q}»`, clear: () => set({ q: '' }) });
    if (filters.status !== 'all')
      out.push({
        key: 'status',
        label: tabLabel(filters.status),
        clear: () => set({ status: '' }),
      });
    if (selectedCategory)
      out.push({
        key: 'category',
        label: categoryName(selectedCategory, m),
        clear: () => set({ category: '' }),
      });
    if (filters.slots)
      out.push({
        key: 'slots',
        label: f(m.list.slotsOption, { n: formatCount(Number(filters.slots), locale) }),
        clear: () => set({ slots: '' }),
      });
    if (filters.fee)
      out.push({
        key: 'fee',
        label: formatDollars(Number(filters.fee), locale),
        clear: () => set({ fee: '' }),
      });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.q, filters.status, filters.slots, filters.fee, selectedCategory, locale, m]);
  const fineCount =
    (filters.slots ? 1 : 0) + (filters.fee ? 1 : 0) + (filters.sort !== 'featured' ? 1 : 0);
  const clearAll = () => {
    clear();
    setDraft('');
    lastQ.current = '';
  };

  const searchBox = (
    <label className="relative block">
      <span className="sr-only">{m.list.search}</span>
      <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-slate" />
      <input
        type="search"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={m.list.searchPlaceholder}
        className="field h-12 pr-10 pl-12 shadow-[3px_3px_0_0_var(--color-ink)]"
      />
      {draft && (
        <button
          type="button"
          aria-label={m.list.clear}
          onClick={() => setDraft('')}
          className="absolute top-1/2 right-3 grid size-7 -translate-y-1/2 place-items-center rounded-full bg-mist text-slate hover:text-ink"
        >
          <X className="size-4" />
        </button>
      )}
    </label>
  );

  return (
    <div>
      <PageTitle title={m.list.title} />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[300px_minmax(0,1fr)]">
        {/* wide screens: every filter in a sticky column */}
        <aside className="hidden lg:block">
          <div className="panel sticky top-6 flex max-h-[calc(100dvh-3rem)] flex-col gap-6 overflow-y-auto p-5">
            {searchBox}
            <FilterGroup title={m.list.status}>
              <div className="flex flex-wrap gap-2">
                {tabs.map((s) => (
                  <ChipButton
                    key={s}
                    active={filters.status === s}
                    onClick={() => set({ status: s })}
                    className="h-9 px-3.5 text-[14px]"
                  >
                    {tabLabel(s)}
                  </ChipButton>
                ))}
              </div>
            </FilterGroup>
            <FilterGroup title={m.list.category}>
              <CategoryList
                categories={categories.data?.items ?? []}
                selected={filters.category}
                onPick={(slug) => set({ category: slug })}
              />
            </FilterGroup>
            <FineFilters f={filterState} />
          </div>
        </aside>

        <section className="min-w-0">
          {/* phones and tablets: search, status, categories, and a sheet for the rest */}
          <div className="mb-5 flex flex-col gap-3 lg:hidden">
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">{searchBox}</div>
              <button
                type="button"
                onClick={() => setSheet(true)}
                className="relative grid size-12 shrink-0 place-items-center rounded-(--radius-tile) border-[2.5px] border-ink bg-white shadow-[3px_3px_0_0_var(--color-ink)]"
                aria-label={m.list.filters}
              >
                <SlidersHorizontal className="size-5" strokeWidth={2.4} />
                {fineCount > 0 && (
                  <span className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border-2 border-ink bg-mint font-display text-[12px] font-semibold">
                    {fineCount}
                  </span>
                )}
              </button>
            </div>
            <div className="scroll-x -mx-4 px-4">
              {tabs.map((s) => (
                <ChipButton
                  key={s}
                  active={filters.status === s}
                  onClick={() => set({ status: s })}
                >
                  {tabLabel(s)}
                </ChipButton>
              ))}
            </div>
            <div className="scroll-x -mx-4 px-4">
              {categories.data?.items.map((c) => {
                const Icon = categoryIcon(c);
                const style = ACCENT_STYLES[c.accent];
                const on = filters.category === c.slug;
                return (
                  <ChipButton
                    key={c.id}
                    active={on}
                    onClick={() => set({ category: on ? '' : c.slug })}
                    style={on ? { background: style.chip } : undefined}
                  >
                    <Icon className="size-4" strokeWidth={2.4} style={{ color: style.ink }} />
                    {categoryName(c, m)}
                  </ChipButton>
                );
              })}
            </div>
          </div>

          {selectedCategory && <CategoryBanner category={selectedCategory} />}

          <div className="mb-5 flex flex-wrap items-center gap-2">
            <p className="mr-2 font-display text-[17px] font-semibold" aria-live="polite">
              {list.data ? plural(m.list.results, list.data.items.length) : '…'}
            </p>
            {active.map((a) => (
              <button
                key={a.key}
                type="button"
                onClick={() => {
                  a.clear();
                  if (a.key === 'q') setDraft('');
                }}
                aria-label={f(m.list.removeFilter, { name: a.label })}
                className="inline-flex h-8 items-center gap-1 rounded-full border-2 border-ink bg-iris-soft pr-2 pl-3 font-display text-[14px] font-medium hover:bg-rose-soft"
              >
                {a.label}
                <X className="size-3.5" strokeWidth={3} />
              </button>
            ))}
            {active.length > 0 && (
              <button
                type="button"
                onClick={clearAll}
                className="font-display text-[14.5px] font-medium text-iris-deep underline decoration-2 underline-offset-4"
              >
                {m.list.clear}
              </button>
            )}
          </div>

          {list.isPending ? (
            <PageLoader />
          ) : list.data?.items.length ? (
            <div
              className={cx(
                'grid gap-6 sm:grid-cols-2 2xl:grid-cols-3 min-[1900px]:grid-cols-4',
                list.isFetching && 'opacity-70 transition-opacity',
              )}
            >
              {list.data.items.map((t) => (
                <TournamentCard key={t.id} t={t} />
              ))}
            </div>
          ) : (
            <EmptyState icon={<Trophy className="size-8" />}>
              <p>{filters.q ? f(m.list.emptyQuery, { q: filters.q }) : m.list.empty}</p>
              {active.length > 0 && (
                <Button variant="soft" size="sm" className="mt-4" onClick={clearAll}>
                  {m.list.clear}
                </Button>
              )}
            </EmptyState>
          )}
        </section>
      </div>

      <Dialog
        open={sheet}
        onClose={() => setSheet(false)}
        title={m.list.filters}
        footer={
          <>
            <Button variant="soft" onClick={() => set({ slots: '', fee: '', sort: '' })}>
              {m.list.clear}
            </Button>
            <Button variant="primary" onClick={() => setSheet(false)}>
              {m.list.apply}
            </Button>
          </>
        }
      >
        <FineFilters f={filterState} />
      </Dialog>
    </div>
  );
}

function CategoryBanner({ category }: { category: Category }) {
  const { m, plural } = useI18n();
  const Icon = categoryIcon(category);
  const style = ACCENT_STYLES[category.accent];
  const cover = categoryCover(category);
  return (
    <div
      className={cx(
        'panel relative mb-6 flex items-center gap-5 overflow-hidden p-5 sm:p-6',
        cover && 'text-white',
      )}
      style={cover ? undefined : { background: style.surface }}
    >
      {cover ? (
        <>
          <img
            src={cover}
            alt=""
            decoding="async"
            className="absolute inset-0 size-full object-cover"
          />
          <span className="absolute inset-0 bg-ink/55" aria-hidden />
        </>
      ) : (
        <div className="rays absolute inset-0 opacity-50" aria-hidden />
      )}
      <span
        className="relative grid size-16 shrink-0 rotate-[-6deg] place-items-center rounded-[20px] border-[3px] border-ink bg-white shadow-[3px_3px_0_0_var(--color-ink)]"
        style={{ color: style.ink }}
      >
        <Icon className="size-8" strokeWidth={2.2} />
      </span>
      <div className="relative">
        <h2 className="text-[26px] leading-tight font-semibold">{categoryName(category, m)}</h2>
        <p
          className={cx(
            'font-display text-[15px] font-medium',
            cover ? 'text-white/85' : 'text-ink/70',
          )}
        >
          {plural(m.list.openCount, category.openCount)}
        </p>
      </div>
    </div>
  );
}
