import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Clock } from 'lucide-react';
import { useHome } from '../../../contexts/HomeContext';
import { filterUnclaimed } from '../../../lib/home/claimedKeys';
import { TodoIncomplete } from './TodoIncomplete';

export function WaitingOnMeBlock() {
  const { todo, todoIncomplete, claimedKeys } = useHome();

  // Priorities from seniors have their own strip on the left.
  const visible = useMemo(
    () => filterUnclaimed(todo.filter((i) => i.group !== 'senior'), (i) => i.id, claimedKeys).visible,
    [todo, claimedKeys],
  );

  // Rule 3: conditional block is absent from DOM when empty
  if (visible.length === 0 && !todoIncomplete) return null;

  return (
    <section aria-label="Waiting on me" className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
          <Clock size={13} /> Waiting on me
          {visible.length > 0 && <span className="font-mono tabular-nums text-text">({visible.length})</span>}
        </h2>
        <Link to="/work" className="text-xs text-text-muted hover:text-text hover:underline">
          See all
        </Link>
      </div>

      <TodoIncomplete />
      {visible.length > 0 && (
        <ul className="space-y-1.5">
          {visible.slice(0, 5).map((i) => (
            <li key={i.id} className="flex items-baseline justify-between gap-2 text-xs">
              <Link to={i.link} className="text-text hover:underline truncate" title={i.detail || undefined}>
                {i.label}
              </Link>
              {(i.due || i.daysWaiting !== undefined) && (
                <span className={`font-mono tabular-nums text-[11px] shrink-0 ${i.late ? 'text-danger' : 'text-text-muted'}`}>
                  {i.due ?? `${i.daysWaiting}d`}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
