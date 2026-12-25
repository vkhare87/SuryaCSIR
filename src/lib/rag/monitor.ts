import { supabase } from '../../utils/supabaseClient';
import { sanitizeCsvCell } from '../../utils/csvSanitize';

export type IngestStatus = 'pending' | 'processing' | 'indexed' | 'failed' | 'skipped';

export type StatusCounts = Record<IngestStatus, number>;

export interface MonitorRow {
  id: string;
  title: string;
  entityType: string;
  status: IngestStatus;
  attempts: number;
  error: string | null;
  pageCount: number | null;
  builtAt: string | null;
}

const ZERO: StatusCounts = {
  pending: 0, processing: 0, indexed: 0, failed: 0, skipped: 0,
};

export function countByStatus(rows: { ingest_status: IngestStatus }[]): StatusCounts {
  const counts: StatusCounts = { ...ZERO };
  for (const r of rows) counts[r.ingest_status] += 1;
  return counts;
}

export interface MonitorSummary {
  counts: StatusCounts;
  traceability: { share: number; cited: number; total: number } | null;
}

export async function fetchMonitorSummary(): Promise<MonitorSummary | null> {
  if (!supabase || typeof supabase.rpc !== 'function') return null;
  const { data, error } = await supabase.rpc('rag_monitor_summary');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  const rawCounts = (row.status_counts ?? {}) as Partial<Record<IngestStatus, number>>;
  const counts: StatusCounts = {
    pending: Number(rawCounts.pending ?? 0),
    processing: Number(rawCounts.processing ?? 0),
    indexed: Number(rawCounts.indexed ?? 0),
    failed: Number(rawCounts.failed ?? 0),
    skipped: Number(rawCounts.skipped ?? 0),
  };
  const cited = Number(row.traceability_cited ?? 0);
  const total = Number(row.traceability_total ?? 0);
  return {
    counts,
    traceability: total > 0 ? { share: cited / total, cited, total } : null,
  };
}

export async function fetchMonitorRows(): Promise<MonitorRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('documents')
    .select('id, title, entity_type, ingest_status, ingest_error, ingest_attempts, doc_indexes(page_count, built_at)')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []).map((d) => {
    const idx = Array.isArray(d.doc_indexes) ? d.doc_indexes[0] : d.doc_indexes;
    return {
      id: d.id,
      title: d.title,
      entityType: d.entity_type,
      status: d.ingest_status as IngestStatus,
      attempts: d.ingest_attempts ?? 0,
      error: d.ingest_error ?? null,
      pageCount: idx?.page_count ?? null,
      builtAt: idx?.built_at ?? null,
    };
  });
}

export interface LatencyPoint {
  createdAt: string;
  latencyMs: number;
}

/** Recent query latencies, oldest first (admins see all rows via query_log RLS). */
export async function fetchLatencies(): Promise<LatencyPoint[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('query_log')
    .select('created_at, latency_ms')
    .not('latency_ms', 'is', null)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? [])
    .map((d) => ({ createdAt: d.created_at as string, latencyMs: d.latency_ms as number }))
    .reverse();
}

// Keep in sync with REFUSAL_TEXT in rag/llm.py — the grounding refusal sentinel.
const REFUSAL_TEXT = 'Not found in institute documents.';

export interface QueryLogRow {
  id: string;
  createdAt: string;
  question: string;
  mode: string;
  answer: string;
  citations: unknown[] | null;
  feedback: number | null;
  latencyMs: number | null;
}

/** Recent query_log rows, newest first (admins see all rows via query_log RLS). */
export async function fetchQueryLogRows(): Promise<QueryLogRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('query_log')
    .select('id, created_at, question, mode, answer, citations, feedback, latency_ms')
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) throw error;
  return (data ?? []).map((d) => ({
    id: d.id,
    createdAt: d.created_at,
    question: d.question,
    mode: d.mode,
    answer: d.answer ?? '',
    citations: (d.citations as unknown[] | null) ?? null,
    feedback: d.feedback ?? null,
    latencyMs: d.latency_ms ?? null,
  }));
}

/** M3 (docs/EVALUATION-PROTOCOL.md): share of non-refusal document answers with
 * >=1 citation. Structured answers are excluded — they cite tables, not documents,
 * so counting them would deflate the metric by design, not by defect. */
export function computeTraceability(
  rows: Pick<QueryLogRow, 'mode' | 'answer' | 'citations'>[],
): { share: number; cited: number; total: number } | null {
  const qualifying = rows.filter(
    (r) => r.mode !== 'structured' && r.answer.trim() !== REFUSAL_TEXT,
  );
  if (qualifying.length === 0) return null;
  const cited = qualifying.filter((r) => (r.citations?.length ?? 0) > 0).length;
  return { share: cited / qualifying.length, cited, total: qualifying.length };
}

/** RFC-4180 CSV with a UTF-8 BOM so Excel (the audience: AMPRI staff) opens it
 * with correct encoding. Fields with " , \n or \r are quoted; " doubles. */
export function toCsv(headers: string[], rows: (string | number | null)[][]): string {
  const field = (v: string | number | null): string => {
    const s = sanitizeCsvCell(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers, ...rows].map((r) => r.map(field).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

export type RouteMode = 'structured' | 'document' | 'hybrid';

export interface DownvotedQuery {
  id: string;
  question: string;
  mode: RouteMode;
  createdAt: string;
  labeled: boolean;
}

/** Downvoted queries awaiting an admin route label (feeds router few-shots). */
export async function fetchDownvoted(): Promise<DownvotedQuery[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('query_log')
    .select('id, question, mode, created_at, route_labels(query_id)')
    .eq('feedback', -1)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []).map((d) => {
    const label = Array.isArray(d.route_labels) ? d.route_labels[0] : d.route_labels;
    return {
      id: d.id,
      question: d.question,
      mode: d.mode as RouteMode,
      createdAt: d.created_at,
      labeled: Boolean(label),
    };
  });
}

export async function labelRoute(queryId: string, question: string, route: RouteMode): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase
    .from('route_labels')
    .insert({ query_id: queryId, question, correct_route: route });
  if (error) throw error;
}

// ── A5.1: harvested-document review queue ──────────────────────────────
// Harvested files land at 'division'/'confidential' (ingest/sink.py), never
// 'institute' — unreviewed input is not institute knowledge. That closed the
// self-publish hole but left promotion with no surface: an admin had to
// already know a document existed to widen it. This is that surface.

export type AccessTier = 'owner' | 'confidential' | 'division' | 'institute';

export interface ReviewRow {
  id: string;
  title: string;
  fileName: string | null;
  divisionCode: string | null;
  accessTier: AccessTier;
  status: IngestStatus;
  createdAt: string;
}

/** Harvested documents still at an unreviewed tier, oldest first — a queue,
 *  so the longest-waiting file is the one an admin sees at the top. */
export async function fetchReviewQueue(): Promise<ReviewRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('documents')
    .select('id, title, file_name, division_code, access_tier, ingest_status, created_at')
    .eq('entity_type', 'harvested')
    .in('access_tier', ['owner', 'confidential', 'division'])
    .order('created_at', { ascending: true })
    .limit(200);
  if (error) throw error;
  return (data ?? []).map((d) => ({
    id: d.id,
    title: d.title,
    fileName: d.file_name ?? null,
    divisionCode: d.division_code ?? null,
    accessTier: d.access_tier as AccessTier,
    status: d.ingest_status as IngestStatus,
    createdAt: d.created_at,
  }));
}

/** Widen or narrow a reviewed document. Goes through the audited RPC —
 *  documents_update_admin does not cover access_tier by design, so this is
 *  the only path and every promotion lands in pms_audit_logs. */
export async function setAccessTier(docId: string, tier: AccessTier): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.rpc('documents_set_access_tier', {
    p_document_id: docId,
    p_tier: tier,
  });
  if (error) throw error;
}

export async function requeueDocument(docId: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.rpc('rag_requeue_document', { p_doc_id: docId });
  if (error) throw error;
}

export async function requeueAll(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.rpc('rag_requeue_all');
  if (error) throw error;
}
