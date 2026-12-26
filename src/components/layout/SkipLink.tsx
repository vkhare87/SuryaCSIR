import type { MouseEvent } from 'react';

/** First Tab stop: jumps over the menu to the page content (WCAG 2.4.1). */
export function SkipLink() {
  // Focus by hand: under HashRouter, following "#main-content" is a route
  // change to an unknown page, which sends the user to the dashboard.
  const skip = (e: MouseEvent) => {
    e.preventDefault();
    document.getElementById('main-content')?.focus();
  };
  return (
    <a
      href="#main-content"
      onClick={skip}
      className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-3 focus:py-2 focus:rounded-lg focus:bg-terracotta focus:text-ivory focus:text-xs focus:font-semibold"
    >
      Skip to main content
    </a>
  );
}
