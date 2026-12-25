/** SHA-256 of a string, as lowercase hex. */
export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface NoticeMeeting {
  meeting_no?: number | null; meeting_date: string; venue: string;
  title: string; starts_at?: string | null; ends_at?: string | null;
}
export interface NoticeItem { title?: string; description: string }

/** Fingerprint of everything a notice prints: committee, meeting no, title, times, venue, items in order. */
export function noticeHash(committee: string, meeting: NoticeMeeting, items: NoticeItem[]): Promise<string> {
  return sha256Hex(JSON.stringify([
    committee, meeting.meeting_no ?? null, meeting.title, meeting.meeting_date,
    meeting.starts_at ?? null, meeting.ends_at ?? null, meeting.venue,
    items.map((i) => [i.title ?? null, i.description]),
  ]));
}
