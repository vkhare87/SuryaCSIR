import { supabase } from '../../utils/supabaseClient';

// 7.2: the decision trace of each Ask SURYA answer (query_log), and promotion to a verified answer.

export interface TraceNode { document_id: string; node_title: string; page_start: number; page_end: number }

export interface TraceRow {
  id: string;
  createdAt: string;
  question: string;
  mode: string;
  route: string | null;
  functionName: string | null;
  functionParams: Record<string, unknown> | null;
  docNodes: TraceNode[];
  refusalReason: string | null;
  citationCount: number;
}

export function toTraceRow(d: Record<string, unknown>): TraceRow {
  return {
    id: String(d.id),
    createdAt: String(d.created_at ?? ''),
    question: String(d.question ?? ''),
    mode: String(d.mode ?? ''),
    route: (d.route as string | null) ?? null,
    functionName: (d.function_name as string | null) ?? null,
    functionParams: (d.function_params as Record<string, unknown> | null) ?? null,
    docNodes: Array.isArray(d.doc_nodes) ? (d.doc_nodes as TraceNode[]) : [],
    refusalReason: (d.refusal_reason as string | null) ?? null,
    citationCount: Array.isArray(d.citations) ? d.citations.length : 0,
  };
}

/** Only a grounded document answer with citations may be verified (verified_answer_promote checks it too). */
export const canVerify = (r: TraceRow): boolean =>
  r.mode === 'document' && r.refusalReason === null && r.citationCount > 0 && r.route !== 'verified';

export async function fetchTraceRows(limit = 30): Promise<TraceRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('query_log')
    .select('id, created_at, question, mode, route, function_name, function_params, doc_nodes, refusal_reason, citations')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).map((d) => toTraceRow(d as Record<string, unknown>));
}

/** Promote a logged answer to verified until expiresOn (YYYY-MM-DD). Later asks of the same question get it first. */
export async function promoteVerified(queryId: string, expiresOn: string): Promise<void> {
  if (!supabase) throw new Error('Supabase client is not configured');
  const { error } = await supabase.rpc('verified_answer_promote', { p_query_id: queryId, p_expires_on: expiresOn });
  if (error) throw error;
}
