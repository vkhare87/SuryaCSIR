export interface ServerPageParams {
  page: number;
  pageSize: number;
}

export interface ServerPageError {
  message: string;
  code?: string;
}

export interface ServerPageResult<T> {
  rows: T[];
  totalCount: number;
  error: ServerPageError | null;
}

export interface CountedRangeQuery<T> {
  range(
    from: number,
    to: number,
  ): PromiseLike<{ data: T[] | null; count: number | null; error: ServerPageError | null }>;
}

/**
 * Fetches one page from a Supabase query created with `{ count: 'exact' }`.
 */
export async function fetchServerPage<T>(
  query: CountedRangeQuery<T>,
  { page, pageSize }: ServerPageParams,
): Promise<ServerPageResult<T>> {
  const safePage = Math.max(1, page);
  const safeSize = Math.max(1, pageSize);
  const from = (safePage - 1) * safeSize;
  const to = from + safeSize - 1;
  const { data, count, error } = await query.range(from, to);
  if (error) {
    return { rows: [], totalCount: 0, error };
  }
  const rows = data ?? [];
  return {
    rows,
    totalCount: typeof count === 'number' ? count : rows.length,
    error: null,
  };
}

/**
 * Converts free-text user input into a safe PostgreSQL prefix tsquery string
 * (e.g. "solar foam" -> "solar:* & foam:*") for use with `.textSearch(..., { config: 'simple' })`.
 */
export function toPrefixTsQuery(raw: string): string {
  const tokens = raw
    .replace(/[^\p{L}\p{N}_-]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `${t}:*`).join(' & ');
}
