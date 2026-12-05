import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { fetchWatchFor, pinWatch, unpinWatch, type WatchItem } from '../../../lib/home/leadersApi';

interface Props { tag: 'PEOPLE' | 'PROJECT'; subjectType: string; subjectId: string; title: string }

/** Director-only Watch / Unwatch toggle for a dossier page (DH13). */
export function WatchButton({ tag, subjectType, subjectId, title }: Props) {
  const { activeRole } = useAuth();
  const [item, setItem] = useState<WatchItem | null>(null);
  const show = activeRole === 'Director' || activeRole === 'MasterAdmin';

  useEffect(() => {
    if (show) fetchWatchFor(subjectType, subjectId).then((r) => setItem(r[0] ?? null), () => setItem(null));
  }, [show, subjectType, subjectId]);

  if (!show) return null;
  const toggle = async () => {
    try {
      if (item) { await unpinWatch(item.id); setItem(null); }
      else { await pinWatch(tag, subjectType, subjectId, title); setItem((await fetchWatchFor(subjectType, subjectId))[0] ?? null); }
    } catch (e) { console.error('Watch toggle failed', e); }
  };
  return (
    <button type="button" onClick={() => void toggle()}
      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border text-xs text-text hover:bg-surface-hover">
      {item ? <><EyeOff size={12} /> Unwatch</> : <><Eye size={12} /> Watch</>}
    </button>
  );
}
