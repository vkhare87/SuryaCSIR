import { supabase } from '../../utils/supabaseClient';
import type { AgendaItem } from '../../types';

function sb() {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
}

export interface ScheduleInput {
  committeeId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  venue: string;
  mode: 'IN_PERSON' | 'ONLINE' | 'HYBRID';
  roomId: string | null;
}

export interface AgendaDraft {
  description: string;
  proposedBy: string;
}

/** Creates the meeting through meeting_schedule (number, term, standing items, room), then appends the typed agenda. */
export async function scheduleMeeting(input: ScheduleInput, agenda: AgendaDraft[] = []): Promise<string> {
  const { data, error } = await sb().rpc('meeting_schedule', {
    p_committee_id: input.committeeId,
    p_title: input.title,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_venue: input.venue,
    p_mode: input.mode,
    p_room_id: input.roomId,
  });
  if (error) throw error;
  const meetingId = String(data);
  if (agenda.length > 0) {
    const { count } = await sb().from('agenda_items').select('id', { count: 'exact', head: true }).eq('meeting_id', meetingId);
    const start = count ?? 0;
    const { error: aErr } = await sb().from('agenda_items').insert(agenda.map((a, i) => ({
      meeting_id: meetingId, sequence: start + i + 1, description: a.description, proposed_by: a.proposedBy, status: 'Pending',
    })));
    if (aErr) throw aErr;
  }
  return meetingId;
}

export async function updateMeetingDetails(id: string, fields: { title: string; meeting_date: string; venue: string; status: string }): Promise<void> {
  const { error } = await sb().from('meetings').update(fields).eq('id', id);
  if (error) throw error;
}

export async function postponeMeeting(id: string, startsAt: string, endsAt: string): Promise<void> {
  const { error } = await sb().rpc('meeting_postpone', { p_meeting_id: id, p_starts_at: startsAt, p_ends_at: endsAt });
  if (error) throw error;
}

export async function requestHospitality(meetingId: string, headcount: number, items: string): Promise<void> {
  const { error } = await sb().rpc('hospitality_request_create', { p_meeting_id: meetingId, p_headcount: headcount, p_items: items });
  if (error) throw error;
}

export type RsvpReply = 'YES' | 'NO' | 'MAYBE';
export interface RsvpRow { user_id: string; reply: RsvpReply; note: string }

export async function listRsvps(meetingId: string): Promise<RsvpRow[]> {
  const { data, error } = await sb().from('meeting_rsvps').select('user_id, reply, note').eq('meeting_id', meetingId);
  if (error) throw error;
  return (data ?? []) as RsvpRow[];
}

export async function sendRsvp(meetingId: string, reply: RsvpReply, note = ''): Promise<void> {
  const { error } = await sb().rpc('meeting_rsvp', { p_meeting_id: meetingId, p_reply: reply, p_note: note });
  if (error) throw error;
}

export async function saveTranscript(meetingId: string, text: string): Promise<void> {
  const { error } = await sb().rpc('meeting_transcript_save', { p_meeting_id: meetingId, p_format: 'TEXT', p_content: text });
  if (error) throw error;
}

export async function fetchTranscript(meetingId: string): Promise<string | null> {
  const { data, error } = await sb().from('meeting_transcripts').select('content').eq('meeting_id', meetingId).maybeSingle();
  if (error) throw error;
  return data ? data.content : null;
}

/** Saves the edited agenda: removes the items taken out, updates the rest, adds the new ones (ids starting `new_`). */
export async function saveAgenda(meetingId: string, before: string[], items: AgendaItem[]): Promise<void> {
  const removed = before.filter((id) => !items.some((i) => i.id === id));
  if (removed.length > 0) {
    const { error } = await sb().from('agenda_items').delete().in('id', removed);
    if (error) throw error;
  }
  const row = (i: AgendaItem) => ({
    meeting_id: meetingId, sequence: i.sequence, description: i.description, proposed_by: i.proposed_by, status: i.status,
  });
  const kept = items.filter((i) => !i.id.startsWith('new_')).map((i) => ({ id: i.id, ...row(i) }));
  if (kept.length > 0) {
    const { error } = await sb().from('agenda_items').upsert(kept, { onConflict: 'id' });
    if (error) throw error;
  }
  const added = items.filter((i) => i.id.startsWith('new_')).map(row);
  if (added.length > 0) {
    const { error } = await sb().from('agenda_items').insert(added);
    if (error) throw error;
  }
}
