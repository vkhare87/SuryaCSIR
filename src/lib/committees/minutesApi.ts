import { supabase } from '../../utils/supabaseClient';

export type MinutesStatus = 'DRAFT' | 'CIRCULATED' | 'APPROVED' | 'SIGNED' | 'ISSUED' | 'CONFIRMED';

export interface MinutesVersionRow {
  id: string;
  meeting_id: string;
  version_no: number;
  body_markdown: string;
  status: MinutesStatus;
  pdf_hash: string | null;
  verification_code: string | null;
  signed_at: string | null;
  created_at: string;
  corrects_version_id?: string | null;
  corrigendum_reason?: string | null;
}

export interface MinutesCommentRow {
  id: string;
  minutes_version_id: string;
  author_user_id: string;
  comment: string;
  resolution: string | null;
  created_at: string;
}

export interface SignatureRow {
  subject_id: string;
  signer_user_id: string;
  signer_name: string;
  seat: string | null;
  level: string;
  verification_code: string;
  signed_at: string;
}

function sb() {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
}

async function call(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await sb().rpc(fn, args);
  if (error) throw error;
  return data;
}

export async function fetchMinutesVersions(meetingId: string): Promise<MinutesVersionRow[]> {
  const { data, error } = await sb().from('minutes_versions').select('*').eq('meeting_id', meetingId).order('version_no', { ascending: false });
  if (error) throw error;
  return (data ?? []) as MinutesVersionRow[];
}

export async function fetchMinutesComments(versionId: string): Promise<MinutesCommentRow[]> {
  const { data, error } = await sb().from('minutes_comments')
    .select('id, minutes_version_id, author_user_id, comment, resolution, created_at')
    .eq('minutes_version_id', versionId).order('created_at');
  if (error) throw error;
  return (data ?? []) as MinutesCommentRow[];
}

export async function fetchSignatures(versionId: string): Promise<SignatureRow[]> {
  const { data, error } = await sb().from('signatures')
    .select('subject_id, signer_user_id, signer_name, seat, level, verification_code, signed_at')
    .eq('subject_type', 'minutes_version').eq('subject_id', versionId).order('signed_at');
  if (error) throw error;
  return (data ?? []) as SignatureRow[];
}

export const createMinutesDraft = async (meetingId: string, body?: string) =>
  String(await call('minutes_draft_create', { p_meeting_id: meetingId, p_body_markdown: body ?? null }));
export const updateMinutesDraft = (id: string, body: string) => call('minutes_update_draft', { p_version_id: id, p_body: body });
export const circulateMinutes = (id: string) => call('minutes_circulate', { p_version_id: id });
export const addMinutesComment = (id: string, comment: string) => call('minutes_comment_add', { p_version_id: id, p_comment: comment });
export const resolveMinutesComment = (commentId: string, resolution: string) =>
  call('minutes_resolve_comment', { p_comment_id: commentId, p_resolution: resolution });
export const approveMinutesVersion = (id: string) => call('minutes_approve', { p_version_id: id });
export const issueMinutes = (id: string) => call('minutes_issue', { p_version_id: id });
export const confirmMinutes = (id: string, confirmingMeetingId: string) =>
  call('minutes_confirm', { p_version_id: id, p_confirming_meeting_id: confirmingMeetingId });
export const correctMinutes = async (id: string, reason: string) =>
  String(await call('minutes_corrigendum', { p_version_id: id, p_reason: reason }));
export const signMinutes = async (id: string, payloadHash: string) =>
  String(await call('signature_attest', { p_subject_type: 'minutes_version', p_subject_id: id, p_payload_hash: payloadHash, p_level: 'ATTEST' }));

export interface BookEntry extends MinutesVersionRow {
  meetings: { meeting_no: number | null; meeting_date: string; title: string };
}

/** Issued and confirmed minutes of one committee, in meeting order. */
export async function fetchMinutesBook(committeeId: string): Promise<BookEntry[]> {
  const { data, error } = await sb().from('minutes_versions')
    .select('*, meetings!inner(committee_id, meeting_no, meeting_date, title)')
    .eq('meetings.committee_id', committeeId)
    .in('status', ['ISSUED', 'CONFIRMED']);
  if (error) throw error;
  return ((data ?? []) as BookEntry[]).sort((a, b) =>
    a.meetings.meeting_date.localeCompare(b.meetings.meeting_date) || a.version_no - b.version_no);
}
