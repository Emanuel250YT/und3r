import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Search, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { StatusPill } from '@/components/tournament/bits';
import { ACCENT_STYLES, categoryIcon } from '@/components/tournament/category-style';
import { Avatar, cx } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { api } from '@/lib/api';
import { displayName } from '@/lib/format';

function useDebounced(value: string, ms: number) {
  const [out, setOut] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setOut(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return out;
}

/**
 * Tournaments and artists as you type. `dropdown` (the top bar) shows them
 * under the field; otherwise (the search page) they flow below it.
 */
export function SearchBox({ dropdown, autoFocus }: { dropdown?: boolean; autoFocus?: boolean }) {
  const { m, f } = useI18n();
  const navigate = useNavigate();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(!dropdown);
  const [cursor, setCursor] = useState(-1);
  const q = useDebounced(text.trim(), 200);
  const ready = q.length >= 2;

  const tournaments = useQuery({
    queryKey: ['search', 'tournaments', q],
    queryFn: () => api.tournaments({ q, sort: 'featured', status: 'all' }),
    enabled: ready,
    staleTime: 30_000,
  });
  const people = useQuery({
    queryKey: ['search', 'people', q],
    queryFn: () => api.users(q),
    enabled: ready,
    staleTime: 30_000,
    retry: false,
  });

  const results = useMemo(() => {
    const out: { key: string; href: string }[] = [];
    for (const t of tournaments.data?.items.slice(0, 5) ?? [])
      out.push({ key: `t${t.id}`, href: `/t/${t.id}` });
    for (const u of people.data?.items.slice(0, 5) ?? [])
      if (u.handle) out.push({ key: `u${u.id}`, href: `/u/${u.handle}` });
    out.push({ key: 'all', href: `/tournaments?q=${encodeURIComponent(q)}` });
    return out;
  }, [tournaments.data, people.data, q]);

  // "/" focuses the search from anywhere (outside other fields)
  useEffect(() => {
    if (!dropdown) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key !== '/' || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dropdown]);

  useEffect(() => {
    if (!dropdown) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [dropdown]);

  const go = (href: string) => {
    setOpen(!dropdown);
    setText('');
    input.current?.blur();
    navigate(href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setCursor((c) => Math.min(c + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, -1));
    } else if (e.key === 'Enter' && ready) {
      e.preventDefault();
      go(cursor >= 0 ? results[cursor].href : `/tournaments?q=${encodeURIComponent(q)}`);
    } else if (e.key === 'Escape') {
      setOpen(false);
      input.current?.blur();
    }
  };

  const showPanel = open && text.trim().length > 0;
  const loading = ready && (tournaments.isFetching || people.isFetching);
  const index = (key: string) => results.findIndex((r) => r.key === key);

  const panel = showPanel && (
    <div
      id={listId}
      role="listbox"
      className={cx(
        'flex flex-col gap-4 overflow-y-auto bg-white p-3',
        dropdown &&
          'absolute inset-x-0 top-[calc(100%+10px)] z-40 max-h-[70dvh] rounded-[22px] border-[3px] border-ink shadow-[5px_5px_0_0_var(--color-ink)]',
      )}
    >
      {!ready ? (
        <p className="px-2 py-3 text-[14px] font-semibold text-slate">{m.search.hint}</p>
      ) : (
        <>
          {!!tournaments.data?.items.length && (
            <section>
              <h3 className="px-2 pb-1.5 text-[14px] font-semibold text-slate">
                {m.search.tournaments}
              </h3>
              <ul>
                {tournaments.data.items.slice(0, 5).map((t) => {
                  const Icon = categoryIcon(t.category);
                  const i = index(`t${t.id}`);
                  return (
                    <li key={t.id} role="option" aria-selected={cursor === i}>
                      <Link
                        to={`/t/${t.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          go(`/t/${t.id}`);
                        }}
                        onMouseEnter={() => setCursor(i)}
                        className={cx(
                          'flex items-center gap-3 rounded-[14px] px-2 py-2',
                          cursor === i && 'bg-iris-soft',
                        )}
                      >
                        <span
                          className="grid size-10 shrink-0 place-items-center rounded-xl border-2 border-ink"
                          style={{
                            background: ACCENT_STYLES[t.category.accent].chip,
                            color: ACCENT_STYLES[t.category.accent].ink,
                          }}
                        >
                          <Icon className="size-5" strokeWidth={2.4} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-display text-[16px] font-semibold">
                            {t.title}
                          </span>
                          <span className="block truncate text-[13px] text-slate">«{t.theme}»</span>
                        </span>
                        <StatusPill status={t.status} className="hidden sm:inline-flex" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {!!people.data?.items.length && (
            <section>
              <h3 className="px-2 pb-1.5 text-[14px] font-semibold text-slate">
                {m.search.people}
              </h3>
              <ul>
                {people.data.items.slice(0, 5).map((u) => {
                  const i = index(`u${u.id}`);
                  return (
                    <li key={u.id} role="option" aria-selected={cursor === i}>
                      <Link
                        to={`/u/${u.handle}`}
                        onClick={(e) => {
                          e.preventDefault();
                          go(`/u/${u.handle}`);
                        }}
                        onMouseEnter={() => setCursor(i)}
                        className={cx(
                          'flex items-center gap-3 rounded-[14px] px-2 py-2',
                          cursor === i && 'bg-iris-soft',
                        )}
                      >
                        <Avatar url={u.avatarUrl} name={displayName(u)} size={40} />
                        <span className="min-w-0">
                          <span className="block truncate font-display text-[16px] font-semibold">
                            @{u.handle}
                          </span>
                          {u.displayName && (
                            <span className="block truncate text-[13px] text-slate">
                              {u.displayName}
                            </span>
                          )}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {!loading && !tournaments.data?.items.length && !people.data?.items.length && (
            <p className="px-2 py-3 text-[14.5px] font-semibold text-slate">
              {f(m.search.none, { q })}
            </p>
          )}
          <button
            type="button"
            onClick={() => go(`/tournaments?q=${encodeURIComponent(q)}`)}
            onMouseEnter={() => setCursor(index('all'))}
            className={cx(
              'flex items-center justify-between gap-2 rounded-[14px] border-2 border-ink px-3 py-2.5 text-left font-display text-[15px] font-medium',
              cursor === index('all') ? 'bg-iris' : 'bg-mist',
            )}
          >
            {f(m.search.seeAll, { q })}
            <ArrowRight className="size-4 shrink-0" strokeWidth={2.6} />
          </button>
        </>
      )}
    </div>
  );

  return (
    <div ref={box} className={cx('relative', dropdown ? 'w-full max-w-xl' : 'flex flex-col gap-4')}>
      <label className="relative block">
        <span className="sr-only">{m.search.placeholder}</span>
        <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-slate" />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-expanded={!!showPanel}
          aria-controls={listId}
          autoFocus={autoFocus}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setCursor(-1);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={m.search.placeholder}
          className="field h-12 pr-16 pl-12 shadow-[3px_3px_0_0_var(--color-ink)]"
        />
        {text ? (
          <button
            type="button"
            aria-label={m.common.close}
            onClick={() => {
              setText('');
              input.current?.focus();
            }}
            className="absolute top-1/2 right-3 grid size-7 -translate-y-1/2 place-items-center rounded-full bg-mist text-slate hover:text-ink"
          >
            <X className="size-4" />
          </button>
        ) : (
          dropdown && (
            <kbd className="pointer-events-none absolute top-1/2 right-3 grid h-7 min-w-7 -translate-y-1/2 place-items-center rounded-lg border-2 border-ink/30 px-1.5 font-display text-[13px] text-slate">
              /
            </kbd>
          )
        )}
      </label>
      {panel}
    </div>
  );
}
