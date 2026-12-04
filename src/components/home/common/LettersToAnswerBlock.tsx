import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { useHome } from '../../../contexts/HomeContext';
import { fetchLettersToAnswer, type LetterToAnswer } from '../../../lib/desk/deskApi';

export function LettersToAnswerBlock() {
  const { user } = useAuth();
  const { todayIso } = useHome();
  const [rows, setRows] = useState<LetterToAnswer[]>([]);

  useEffect(() => {
    if (user?.id) fetchLettersToAnswer(user.id).then(setRows, () => setRows([]));
  }, [user?.id]);

  if (rows.length === 0) return null;
  return (
    <section aria-label="Letters to answer" className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
          <Mail size={13} /> Letters to answer
        </h2>
        <Link to="/desk" className="text-xs text-text-muted hover:text-text hover:underline">Dak register</Link>
      </div>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.id} className="flex items-baseline justify-between gap-2 text-xs">
            <span className="text-text truncate">{r.subject}</span>
            <span className={`font-mono text-[11px] shrink-0 ${r.due_on && r.due_on < todayIso ? 'text-error-crimson' : 'text-text-muted'}`}>
              {r.due_on ? `due ${r.due_on}` : r.diary_no}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
