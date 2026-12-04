/** SHA-256 of a string, as lowercase hex. */
export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface NoticeMeeting { meeting_no?: number | null; meeting_date: string; venue: string }
export interface NoticeItem { title?: string; description: string }

/** Fingerprint of a notice: meeting no, date, venue and item titles in order. */
export function noticeHash(meeting: NoticeMeeting, items: NoticeItem[]): Promise<string> {
  return sha256Hex(JSON.stringify([
    meeting.meeting_no ?? null, meeting.meeting_date, meeting.venue,
    items.map((i) => i.title || i.description),
  ]));
}
