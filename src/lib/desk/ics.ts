export interface IcsItem { at: string; until: string; kind: string; title: string; place: string; starts_at: string | null }

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n');
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const day = (iso: string) => iso.replace(/-/g, '');
function nextDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** Builds an iCalendar file (RFC 5545) from My day rows. Timed rows last one hour. */
export function toIcs(items: IcsItem[], now: Date): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SURYA//My day//EN'];
  items.forEach((it, i) => {
    lines.push('BEGIN:VEVENT', `UID:${it.kind}-${i}-${day(it.at)}@surya`, `DTSTAMP:${stamp(now)}`);
    if (it.starts_at) {
      const start = new Date(it.starts_at);
      lines.push(`DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + 3600000))}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${day(it.at)}`, `DTEND;VALUE=DATE:${day(nextDay(it.until || it.at))}`);
    }
    lines.push(`SUMMARY:${esc(it.title)}`);
    if (it.place) lines.push(`LOCATION:${esc(it.place)}`);
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
