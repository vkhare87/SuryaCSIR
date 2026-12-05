import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { fetchMinutesBook, type BookEntry } from '../../lib/committees/minutesApi';
import { fetchConstitution } from '../../lib/committees/constitutionApi';

export function MinutesBookButton({ committeeId, committeeName }: { committeeId: string; committeeName: string }) {
  const [entries, setEntries] = useState<BookEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetchMinutesBook(committeeId).then(setEntries, () => setEntries([]));
  }, [committeeId]);

  const empty = !entries || entries.length === 0;
  const download = async () => {
    setBusy(true);
    setErr(null);
    try {
      const [{ pdf }, { MinutesBookPdf }, { terms }] = await Promise.all([
        import('@react-pdf/renderer'), import('../../lib/committees/minutesBookPdf'), fetchConstitution(committeeId),
      ]);
      const url = URL.createObjectURL(await pdf(<MinutesBookPdf committee={committeeName} terms={terms} entries={entries ?? []} />).toBlob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `minutes_book_${committeeName.replace(/\W+/g, '_')}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to make the minutes book');
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" onClick={download} disabled={busy || empty}
        title={empty ? 'No issued minutes yet.' : undefined}
        className="flex items-center gap-2 px-4 py-2 text-sm border border-border rounded-lg hover:bg-surface-hover transition-colors text-text disabled:opacity-50">
        <BookOpen size={14} /> Minutes book
      </button>
      {entries && empty && <span className="text-[11px] text-text-muted mt-1">No issued minutes yet.</span>}
      {err && <span className="text-[11px] text-error-crimson mt-1">{err}</span>}
    </span>
  );
}
