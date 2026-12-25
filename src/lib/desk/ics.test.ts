import { describe, it, expect } from 'vitest';
import { toIcs } from './ics';

describe('toIcs', () => {
  const now = new Date('2026-12-04T10:00:00Z');
  it('writes all-day and timed events with CRLF and escapes', () => {
    const out = toIcs([
      { at: '2026-12-05', until: '2026-12-05', kind: 'HOLIDAY', title: 'Rest, day; off', place: '', starts_at: null },
      { at: '2026-12-05', until: '2026-12-05', kind: 'ROOM', title: 'Review', place: 'Hall A', starts_at: '2026-12-05T04:30:00Z' },
    ], now);
    expect(out.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(out.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(out).toContain('DTSTART;VALUE=DATE:20261205');
    expect(out).toContain('DTEND;VALUE=DATE:20261206');
    expect(out).toContain('DTSTART:20261205T043000Z');
    expect(out).toContain('SUMMARY:Rest\\, day\\; off');
    expect(out.split('\r\n').every((l) => !l.includes('\n'))).toBe(true);
  });
});
