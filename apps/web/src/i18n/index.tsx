import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { en } from '@/i18n/en';
import { es, type Messages } from '@/i18n/es';

export const LANGS = ['es', 'en'] as const;
export type Lang = (typeof LANGS)[number];

const CATALOGS: Record<Lang, Messages> = { es, en };
const STORAGE_KEY = 'und3r.lang';

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'es' || saved === 'en') return saved;
  } catch {
    // storage blocked: fall through to the browser language
  }
  return navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'es';
}

/** Fills `{name}` placeholders. */
export function fill(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    key in vars ? String(vars[key]) : `{${key}}`,
  );
}

interface I18n {
  lang: Lang;
  locale: string;
  m: Messages;
  setLang: (lang: Lang) => void;
  /** Fills a template from the catalog. */
  f: (template: string, vars?: Record<string, string | number>) => string;
  /** Picks the singular or plural form and fills `{n}`. */
  plural: (forms: { one: string; other: string }, n: number) => string;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    document.documentElement.lang = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // not persisted; fine for this session
    }
  }, []);
  const value = useMemo<I18n>(() => {
    const locale = lang === 'es' ? 'es' : 'en-US';
    const rules = new Intl.PluralRules(locale);
    return {
      lang,
      locale,
      m: CATALOGS[lang],
      setLang,
      f: fill,
      plural: (forms, n) =>
        fill(rules.select(n) === 'one' ? forms.one : forms.other, {
          n: n.toLocaleString(locale),
        }),
    };
  }, [lang, setLang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n outside I18nProvider');
  return ctx;
}
