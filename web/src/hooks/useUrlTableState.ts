import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

export interface UrlTableState {
  page: number;
  pageSize: number;
  keyword: string;
  tab: string;
  setPageAndSize: (page: number, pageSize: number) => void;
  setKeyword: (kw: string) => void;
  setTab: (tab: string) => void;
  resetFilters: () => void;
}

// Synchronizes table pagination, keyword filter, and active tab with URL Query (AGENTS.md §5.2.2).
export function useUrlTableState(defaultTab = 'default'): UrlTableState {
  const [searchParams, setSearchParams] = useSearchParams();

  const rawPage = Number(searchParams.get('page') ?? '1');
  const rawSize = Number(searchParams.get('page_size') ?? '20');
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const pageSize = Number.isFinite(rawSize) && rawSize >= 1 ? Math.min(rawSize, 200) : 20;
  const keyword = searchParams.get('q') ?? '';
  const tab = searchParams.get('tab') ?? defaultTab;

  const setPageAndSize = useCallback(
    (nextPage: number, nextSize: number) => {
      const next = new URLSearchParams(searchParams);
      next.set('page', String(nextPage));
      next.set('page_size', String(Math.min(nextSize, 200)));
      setSearchParams(next);
    },
    [searchParams, setSearchParams],
  );

  const setKeyword = useCallback(
    (kw: string) => {
      const next = new URLSearchParams(searchParams);
      if (kw.trim()) {
        next.set('q', kw.trim());
      } else {
        next.delete('q');
      }
      next.set('page', '1');
      setSearchParams(next);
    },
    [searchParams, setSearchParams],
  );

  const setTab = useCallback(
    (nextTab: string) => {
      const next = new URLSearchParams(searchParams);
      next.set('tab', nextTab);
      next.set('page', '1');
      setSearchParams(next);
    },
    [searchParams, setSearchParams],
  );

  const resetFilters = useCallback(() => {
    setSearchParams({ page: '1', page_size: '20' });
  }, [setSearchParams]);

  return { page, pageSize, keyword, tab, setPageAndSize, setKeyword, setTab, resetFilters };
}
