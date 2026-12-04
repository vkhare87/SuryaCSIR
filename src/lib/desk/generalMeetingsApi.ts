import { call, select } from './deskApi';

export interface GeneralMeetingRow {
  id: string;
  title: string;
  meeting_date: string;
  starts_at: string | null;
  venue: string;
  agenda_summary: string;
  status: 'SCHEDULED' | 'HELD' | 'CANCELLED';
  created_by: string;
}

export interface RsvpRow { meeting_id: string; user_id: string; reply: 'YES' | 'NO' | 'MAYBE' }

export const fetchGeneralMeetings = () =>
  select<GeneralMeetingRow>('general_meetings', 'id, title, meeting_date, starts_at, venue, agenda_summary, status, created_by',
    (q) => q.order('meeting_date', { ascending: false }).limit(100));

export const fetchRsvps = () => select<RsvpRow>('general_meeting_rsvps', 'meeting_id, user_id, reply');

export const scheduleGeneralMeeting = async (p: {
  title: string; date: string; venue: string; agenda: string; audience: Record<string, unknown>;
  startsAt: string | null; endsAt: string | null; roomId: string | null;
}) => String(await call('general_meeting_schedule', {
  p_title: p.title, p_meeting_date: p.date, p_venue: p.venue, p_agenda_summary: p.agenda, p_audience: p.audience,
  p_starts_at: p.startsAt, p_ends_at: p.endsAt, p_room_id: p.roomId,
}));

export const rsvpGeneralMeeting = (id: string, reply: RsvpRow['reply']) =>
  call('general_meeting_rsvp', { p_meeting_id: id, p_reply: reply });

export const cancelGeneralMeeting = (id: string) => call('general_meeting_cancel', { p_meeting_id: id });
