// 7.2 "Explain this": a KPI card opens Ask SURYA with the number and where it came from.

export interface ExplainContext {
  page: string;
  metric: string;
  currentValue: string | number;
  period?: string;
  filters?: Record<string, string | null | undefined>;
}

/** The question the drawer starts with. Plain words, so the router can pick the matching function. */
export function explainQuestion(c: ExplainContext): string {
  const filters = Object.entries(c.filters ?? {})
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k} ${v}`)
    .join(', ');
  return [
    `Explain this number on the ${c.page}: ${c.metric} is ${c.currentValue}`,
    c.period ? ` for ${c.period}` : '',
    filters ? ` (${filters})` : '',
    '. What makes up this number, and what changed recently?',
  ].join('');
}
