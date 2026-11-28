import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ACCENTS,
  DEFAULT_SUBMISSION_HOURS,
  DEFAULT_VOTING_HOURS,
  ENTRY_FEES_USD,
  SLOT_SIZES,
  type Accent,
  type Category,
  type EntryFeeUsd,
  type SlotSize,
  type MediaType,
  type Template,
  type Tournament,
} from '@und3r/core';
import { Ban, Search, Settings2, ShieldAlert, Undo2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PageTitle } from '@/components/layout/AppShell';
import { StageControls } from '@/components/admin/StageControls';
import { MediaView } from '@/components/media/MediaView';
import { CategoryChip, StatusPill } from '@/components/tournament/bits';
import { categoryName } from '@/components/tournament/category-style';
import { useToast } from '@/components/ui/Toaster';
import { Button, EmptyState, PageLoader, Segmented, cx } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { displayName, formatCount, formatDollars } from '@/lib/format';
import { useSession } from '@/lib/session';

type Tab = 'tournaments' | 'templates' | 'moderation' | 'categories';

function useCategories() {
  return useQuery({ queryKey: ['categories'], queryFn: api.categories, staleTime: 300_000 });
}

function useAdminMutation<A, R>(fn: (a: A) => Promise<R>, okText: string, keys: unknown[][]) {
  const qc = useQueryClient();
  const toast = useToast();
  const { m } = useI18n();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      if (okText) toast.ok(okText);
      for (const key of keys) void qc.invalidateQueries({ queryKey: key });
    },
    onError: (err) => toast.error(errorMessage(err, m)),
  });
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label>
      <span className="label">{label}</span>
      <select className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function CreateTournamentForm({ categories }: { categories: Category[] }) {
  const { m, locale } = useI18n();
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [theme, setTheme] = useState('');
  const [description, setDescription] = useState('');
  const [slots, setSlots] = useState('50');
  const [fee, setFee] = useState('1');
  const [deadline, setDeadline] = useState('');
  const [submissionHours, setSubmissionHours] = useState(String(DEFAULT_SUBMISSION_HOURS));
  const [votingHours, setVotingHours] = useState(String(DEFAULT_VOTING_HOURS));
  const create = useAdminMutation(api.admin.createTournament, m.admin.created, [['tournaments']]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      {
        categoryId,
        title,
        theme,
        description: description || null,
        slots: Number(slots) as SlotSize,
        entryFeeUsd: Number(fee) as EntryFeeUsd,
        registrationDeadline: deadline ? new Date(deadline).toISOString() : null,
        submissionHours: Number(submissionHours),
        votingHours: Number(votingHours),
      },
      {
        onSuccess: () => {
          setTitle('');
          setTheme('');
          setDescription('');
        },
      },
    );
  };

  return (
    <form onSubmit={submit} className="panel grid gap-4 p-6 sm:grid-cols-2">
      <h2 className="text-[18px] font-bold sm:col-span-2">{m.admin.create}</h2>
      <SelectField
        label={m.admin.category}
        value={categoryId}
        onChange={setCategoryId}
        options={categories.map((c) => ({ value: c.id, label: categoryName(c, m) }))}
      />
      <label>
        <span className="label">{m.admin.title_}</span>
        <input
          className="field"
          value={title}
          maxLength={80}
          required
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="sm:col-span-2">
        <span className="label">{m.admin.theme}</span>
        <input
          className="field"
          value={theme}
          maxLength={120}
          required
          onChange={(e) => setTheme(e.target.value)}
        />
      </label>
      <label className="sm:col-span-2">
        <span className="label">{m.admin.description}</span>
        <textarea
          className="field min-h-20"
          value={description}
          maxLength={600}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <SelectField
        label={m.admin.slots}
        value={slots}
        onChange={setSlots}
        options={SLOT_SIZES.map((s) => ({ value: String(s), label: formatCount(s, locale) }))}
      />
      <SelectField
        label={m.admin.fee}
        value={fee}
        onChange={setFee}
        options={ENTRY_FEES_USD.map((x) => ({ value: String(x), label: formatDollars(x, locale) }))}
      />
      <label>
        <span className="label">{m.admin.submissionHours}</span>
        <input
          className="field"
          type="number"
          min={1}
          max={336}
          value={submissionHours}
          onChange={(e) => setSubmissionHours(e.target.value)}
        />
      </label>
      <label>
        <span className="label">{m.admin.votingHours}</span>
        <input
          className="field"
          type="number"
          min={1}
          max={336}
          value={votingHours}
          onChange={(e) => setVotingHours(e.target.value)}
        />
      </label>
      <label className="sm:col-span-2">
        <span className="label">{m.admin.deadline}</span>
        <input
          className="field"
          type="datetime-local"
          value={deadline}
          onChange={(e) => setDeadline(e.target.value)}
        />
        <span className="mt-1.5 block text-[12.5px] text-slate">{m.admin.deadlineHint}</span>
      </label>
      <Button
        type="submit"
        variant="primary"
        busy={create.isPending}
        className="sm:col-span-2"
        disabled={!categoryId}
      >
        {m.admin.create}
      </Button>
    </form>
  );
}

function TournamentAdminRow({ t }: { t: Tournament }) {
  const { m, f, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const manageable = !['finished', 'cancelled'].includes(t.status);
  return (
    <li className="px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <Link
            to={`/t/${t.id}`}
            className="block truncate font-display text-[17px] font-semibold hover:text-iris-deep"
          >
            #{t.id} {t.title}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] font-semibold text-slate">
            <StatusPill status={t.status} className="h-6!" />
            <span>
              {f(m.card.slots, {
                n: formatCount(t.entriesCount, locale),
                total: formatCount(t.slots, locale),
              })}
            </span>
            <span>{formatDollars(t.entryFeeUsd, locale)}</span>
          </div>
        </div>
        {manageable && (
          <Button
            size="sm"
            variant={open ? 'primary' : 'soft'}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            <Settings2 className="size-4" />
            {m.admin.stage.manage}
          </Button>
        )}
      </div>
      {open && (
        <div className="mt-3 rounded-(--radius-tile) border-2 border-dashed border-ink/30 bg-mist p-4">
          <StageControls t={t} compact />
        </div>
      )}
    </li>
  );
}

const ADMIN_FILTERS = ['active', 'open', 'live', 'finished', 'cancelled', 'all'] as const;
type AdminFilter = (typeof ADMIN_FILTERS)[number];

function TournamentsTab() {
  const { m } = useI18n();
  const categories = useCategories();
  const [filter, setFilter] = useState<AdminFilter>('active');
  const [q, setQ] = useState('');
  const list = useQuery({
    queryKey: ['tournaments', 'admin', filter, q],
    queryFn: () =>
      api.tournaments({
        status: filter === 'active' ? 'all' : filter,
        q: q.trim() || undefined,
        sort: filter === 'active' ? 'ending' : 'new',
      }),
    placeholderData: keepPreviousData,
  });
  const items = (list.data?.items ?? []).filter(
    (t) => filter !== 'active' || !['finished', 'cancelled'].includes(t.status),
  );
  const label = (x: AdminFilter) =>
    x === 'active'
      ? m.admin.activeFilter
      : x === 'all'
        ? m.list.any
        : x === 'cancelled'
          ? m.status.cancelled
          : m.list.tabs[x];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[440px_minmax(0,1fr)]">
      {categories.data ? (
        <CreateTournamentForm categories={categories.data.items} />
      ) : (
        <PageLoader />
      )}
      <section className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only">{m.list.search}</span>
            <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-slate" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={m.list.searchPlaceholder}
              className="field h-11 pl-12"
            />
          </label>
        </div>
        <div className="scroll-x">
          {ADMIN_FILTERS.map((x) => (
            <button
              key={x}
              type="button"
              aria-pressed={filter === x}
              onClick={() => setFilter(x)}
              className={cx(
                'h-9 shrink-0 rounded-full border-[2.5px] border-ink px-3.5 font-display text-[14px] font-medium',
                filter === x ? 'bg-iris shadow-[2px_2px_0_0_var(--color-ink)]' : 'bg-white',
              )}
            >
              {label(x)}
            </button>
          ))}
        </div>
        {list.isPending ? (
          <PageLoader />
        ) : items.length ? (
          <ul className="panel divide-y-2 divide-ink/10 overflow-hidden">
            {items.map((t) => (
              <TournamentAdminRow key={t.id} t={t} />
            ))}
          </ul>
        ) : (
          <EmptyState>{m.list.empty}</EmptyState>
        )}
      </section>
    </div>
  );
}

function TemplateRow({ tpl }: { tpl: Template }) {
  const { m, f, locale } = useI18n();
  const toggle = useAdminMutation(
    (active: boolean) => api.admin.updateTemplate(tpl.id, { active }),
    '',
    [['admin', 'templates'], ['tournaments']],
  );
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <CategoryChip category={tpl.category} />
          <span className="text-[14px] font-bold">
            {formatCount(tpl.slots, locale)} × {formatDollars(tpl.entryFeeUsd, locale)}
          </span>
        </div>
        <p className="mt-1 line-clamp-1 text-[13px] text-slate">{tpl.themes.join(' / ')}</p>
        {tpl.openTournamentId && (
          <Link to={`/t/${tpl.openTournamentId}`} className="text-[12.5px] font-semibold text-iris">
            {f(m.admin.openNow, { id: tpl.openTournamentId })}
          </Link>
        )}
      </div>
      <Button
        size="sm"
        variant={tpl.active ? 'soft' : 'primary'}
        busy={toggle.isPending}
        onClick={() => toggle.mutate(!tpl.active)}
      >
        {tpl.active ? m.admin.pause : m.admin.resume}
      </Button>
    </li>
  );
}

function TemplatesTab() {
  const { m, locale } = useI18n();
  const categories = useCategories();
  const templates = useQuery({ queryKey: ['admin', 'templates'], queryFn: api.admin.templates });
  const [categoryId, setCategoryId] = useState('');
  const [slots, setSlots] = useState('50');
  const [fee, setFee] = useState('1');
  const [themes, setThemes] = useState('');
  const [submissionHours, setSubmissionHours] = useState(String(DEFAULT_SUBMISSION_HOURS));
  const [votingHours, setVotingHours] = useState(String(DEFAULT_VOTING_HOURS));
  const create = useAdminMutation(api.admin.createTemplate, m.admin.saveTemplate, [
    ['admin', 'templates'],
    ['tournaments'],
  ]);
  const firstCategory = categories.data?.items[0]?.id ?? '';

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[440px_minmax(0,1fr)]">
      <form
        className="panel grid gap-4 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate({
            categoryId: categoryId || firstCategory,
            slots: Number(slots) as SlotSize,
            entryFeeUsd: Number(fee) as EntryFeeUsd,
            themes: themes
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean),
            submissionHours: Number(submissionHours),
            votingHours: Number(votingHours),
            active: true,
          });
        }}
      >
        <div>
          <h2 className="text-[18px] font-bold">{m.admin.newTemplate}</h2>
          <p className="mt-1 text-[13.5px] text-slate">{m.admin.templatesIntro}</p>
        </div>
        <SelectField
          label={m.admin.category}
          value={categoryId || firstCategory}
          onChange={setCategoryId}
          options={(categories.data?.items ?? []).map((c) => ({
            value: c.id,
            label: categoryName(c, m),
          }))}
        />
        <div className="grid grid-cols-2 gap-4">
          <SelectField
            label={m.admin.slots}
            value={slots}
            onChange={setSlots}
            options={SLOT_SIZES.map((s) => ({ value: String(s), label: formatCount(s, locale) }))}
          />
          <SelectField
            label={m.admin.fee}
            value={fee}
            onChange={setFee}
            options={ENTRY_FEES_USD.map((x) => ({
              value: String(x),
              label: formatDollars(x, locale),
            }))}
          />
          <label>
            <span className="label">{m.admin.submissionHours}</span>
            <input
              className="field"
              type="number"
              min={1}
              max={336}
              value={submissionHours}
              onChange={(e) => setSubmissionHours(e.target.value)}
            />
          </label>
          <label>
            <span className="label">{m.admin.votingHours}</span>
            <input
              className="field"
              type="number"
              min={1}
              max={336}
              value={votingHours}
              onChange={(e) => setVotingHours(e.target.value)}
            />
          </label>
        </div>
        <label>
          <span className="label">{m.admin.themes}</span>
          <textarea
            className="field min-h-28"
            value={themes}
            required
            onChange={(e) => setThemes(e.target.value)}
          />
        </label>
        <Button type="submit" variant="primary" busy={create.isPending}>
          {m.admin.saveTemplate}
        </Button>
      </form>
      <section>
        {templates.isPending ? (
          <PageLoader />
        ) : (
          <ul className="panel divide-y divide-line overflow-hidden">
            {templates.data?.items.map((tpl) => (
              <TemplateRow key={tpl.id} tpl={tpl} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ModerationTab() {
  const { m } = useI18n();
  const [params, setParams] = useSearchParams();
  const selected = params.get('t') ?? '';
  const list = useQuery({
    queryKey: ['tournaments', 'admin'],
    queryFn: () => api.tournaments({ status: 'all' }),
  });
  const entries = useQuery({
    queryKey: ['admin', 'entries', selected],
    queryFn: () => api.admin.entries(selected),
    enabled: !!selected,
  });
  const disqualify = useAdminMutation(
    ({ id, reason }: { id: string; reason: string }) => api.admin.disqualify(id, reason),
    '',
    [['admin', 'entries', selected]],
  );
  const reinstate = useAdminMutation(api.admin.reinstate, '', [['admin', 'entries', selected]]);
  const candidates = (list.data?.items ?? []).filter((t) => t.status !== 'cancelled');

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
      <ul className="panel max-h-[70vh] divide-y divide-line overflow-auto">
        {candidates.map((t) => (
          <li key={t.id}>
            <button
              onClick={() => setParams({ tab: 'moderation', t: t.id })}
              className={`w-full px-4 py-3 text-left ${selected === t.id ? 'bg-iris-soft' : 'hover:bg-mist'}`}
            >
              <span className="block truncate text-[14px] font-bold">
                #{t.id} {t.title}
              </span>
              <span className="text-[12.5px] text-slate">{m.status[t.status]}</span>
            </button>
          </li>
        ))}
      </ul>
      <section>
        {!selected ? (
          <EmptyState icon={<ShieldAlert className="size-8" />}>
            {m.admin.moderationPick}
          </EmptyState>
        ) : entries.isPending ? (
          <PageLoader />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {entries.data?.items
              .filter((e) => e.submission)
              .map((e) => (
                <li key={e.id} className="panel overflow-hidden">
                  <div className="aspect-[4/3] bg-mist">
                    <MediaView media={e.submission!.media} alt={e.submission!.title} playable />
                  </div>
                  <div className="p-4">
                    <p className="truncate text-[15px] font-bold">{e.submission!.title}</p>
                    <p className="truncate text-[13px] text-slate">{displayName(e.author)}</p>
                    {e.disqualified ? (
                      <Button
                        size="sm"
                        variant="soft"
                        className="mt-3"
                        busy={reinstate.isPending}
                        onClick={() => reinstate.mutate(e.id)}
                      >
                        <Undo2 className="size-4" />
                        {m.admin.reinstate}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="danger"
                        className="mt-3"
                        busy={disqualify.isPending}
                        onClick={() => {
                          const reason = window.prompt(m.admin.reason);
                          if (reason?.trim())
                            disqualify.mutate({ id: e.id, reason: reason.trim() });
                        }}
                      >
                        <Ban className="size-4" />
                        {m.admin.disqualify}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function CategoriesTab() {
  const { m } = useI18n();
  const categories = useCategories();
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [mediaType, setMediaType] = useState<MediaType>('image');
  const [accent, setAccent] = useState<Accent>('lavender');
  const create = useAdminMutation(api.admin.createCategory, '', [['categories']]);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[440px_minmax(0,1fr)]">
      <form
        className="panel grid gap-4 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(
            { slug, name, mediaType, accent },
            {
              onSuccess: () => {
                setSlug('');
                setName('');
              },
            },
          );
        }}
      >
        <h2 className="text-[18px] font-bold">{m.admin.newCategory}</h2>
        <label>
          <span className="label">{m.admin.name}</span>
          <input
            className="field"
            value={name}
            maxLength={40}
            required
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          <span className="label">{m.admin.slug}</span>
          <input
            className="field"
            value={slug}
            pattern="[a-z0-9-]{2,32}"
            required
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
          />
        </label>
        <SelectField
          label={m.admin.mediaType}
          value={mediaType}
          onChange={(v) => setMediaType(v as MediaType)}
          options={[
            { value: 'image', label: m.admin.image },
            { value: 'video', label: m.admin.video },
          ]}
        />
        <SelectField
          label={m.admin.accent}
          value={accent}
          onChange={(v) => setAccent(v as Accent)}
          options={ACCENTS.map((a) => ({ value: a, label: a }))}
        />
        <Button type="submit" variant="primary" busy={create.isPending}>
          {m.common.save}
        </Button>
      </form>
      <div className="flex flex-wrap content-start gap-2">
        {categories.data?.items.map((c) => (
          <CategoryChip key={c.id} category={c} className="h-9! text-[14px]!" />
        ))}
      </div>
    </div>
  );
}

export function AdminPage() {
  const { m } = useI18n();
  const { user } = useSession();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'tournaments';
  if (user?.role !== 'admin')
    return <EmptyState icon={<ShieldAlert className="size-8" />}>{m.admin.forbidden}</EmptyState>;
  return (
    <div>
      <PageTitle title={m.admin.title} />
      <div className="mb-6 overflow-x-auto">
        <Segmented
          value={tab}
          onChange={(v) => setParams({ tab: v })}
          options={[
            { value: 'tournaments', label: m.admin.tabs.tournaments },
            { value: 'templates', label: m.admin.tabs.templates },
            { value: 'moderation', label: m.admin.tabs.moderation },
            { value: 'categories', label: m.admin.tabs.categories },
          ]}
        />
      </div>
      {tab === 'tournaments' && <TournamentsTab />}
      {tab === 'templates' && <TemplatesTab />}
      {tab === 'moderation' && <ModerationTab />}
      {tab === 'categories' && <CategoriesTab />}
    </div>
  );
}
