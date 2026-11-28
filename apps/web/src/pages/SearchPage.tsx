import { PageTitle } from '@/components/layout/AppShell';
import { SearchBox } from '@/components/search/SearchBox';
import { useI18n } from '@/i18n';

/** Phones: the top bar's search opens here, full width. */
export function SearchPage() {
  const { m } = useI18n();
  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle title={m.search.title} />
      <SearchBox autoFocus />
    </div>
  );
}
