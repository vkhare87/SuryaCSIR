import { useEffect } from 'react';

/** Names the browser tab after the open page (WCAG 2.4.2). */
export function usePageTitle(page: string) {
  useEffect(() => {
    document.title = `${page} — SURYA`;
  }, [page]);
}
