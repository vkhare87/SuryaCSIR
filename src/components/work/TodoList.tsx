import { Link, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { CheckCircle2 } from 'lucide-react';
import { useHome } from '../../contexts/HomeContext';
import { useUI } from '../../contexts/UIContext';
import { canSnoozeForTomorrow } from '../../lib/home/doNext';
import type { TodoGroup, TodoItem } from '../../lib/home/todoList';
import { TodoIncomplete } from '../home/common/TodoIncomplete';
import { Card } from '../ui/Cards';
import { Pager, usePager } from '../ui/Pager';
import { SwipeRow } from './SwipeRow';

const GROUPS: { id: TodoGroup; label: string }[] = [
  { id: 'senior', label: 'Asked by my seniors' },
  { id: 'decision', label: 'Waits for my decision' },
  { id: 'task', label: 'My own tasks' },
];

/** "15 Oct", or "15 Oct 2025" for a past year. */
const shortDay = (iso: string, todayIso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', timeZone: 'UTC', year: iso.slice(0, 4) < todayIso.slice(0, 4) ? 'numeric' : undefined,
  });

function whenText(i: TodoItem, todayIso: string): string {
  if (i.daysWaiting !== undefined) return `${i.daysWaiting} day${i.daysWaiting === 1 ? '' : 's'}`;
  if (!i.due) return '';
  return `by ${shortDay(i.due, todayIso)}${i.late ? ' · late' : ''}`;
}

interface TodoRowBodyProps {
  item: TodoItem;
  isFirst: boolean;
  canLater: boolean;
  todayIso: string;
  isMobile: boolean;
  onLater: () => void;
}

function TodoRowBody({ item, isFirst, canLater, todayIso, isMobile, onLater }: TodoRowBodyProps) {
  const when = whenText(item, todayIso);
  const targetClass = isMobile ? 'min-h-11 px-4 inline-flex items-center justify-center' : 'px-3 py-1.5';

  return (
    <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-medium text-text break-words">{item.label}</p>
        {item.detail && <p className="text-xs text-text-muted break-words">{item.detail}</p>}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {when && (
          <span className={clsx('font-mono tabular-nums text-xs', item.late ? 'text-danger font-semibold' : 'text-text-muted')}>
            {when}
          </span>
        )}
        {canLater && (
          <button
            type="button"
            aria-label={`Tomorrow: ${item.label}`}
            onClick={onLater}
            className={clsx(targetClass, 'rounded-lg border border-border text-xs font-medium text-text-muted hover:text-text hover:bg-surface-hover')}
          >
            Tomorrow
          </button>
        )}
        <Link
          to={item.link}
          aria-label={`Open ${item.label}`}
          draggable={isMobile ? false : undefined}
          className={clsx(targetClass, 'rounded-lg text-xs', isFirst
            ? 'bg-terracotta hover:bg-terracotta-hover text-ivory font-semibold'
            : 'border border-border font-medium text-text hover:bg-surface-hover')}
        >
          Open
        </Link>
      </div>
    </div>
  );
}

/** Everything that waits for the user: the same list as on the home pages. */
export function TodoList() {
  const { todo, todoReady, todoIncomplete, todayIso, snoozeTomorrow } = useHome();
  const { isMobile } = useUI();
  const navigate = useNavigate();
  const { rows, pager } = usePager(todo, 12);

  return (
    <div className="space-y-5">
      <TodoIncomplete />
      {todo.length === 0 && !todoIncomplete && (
        <Card className="p-5 flex items-center gap-3 text-sm text-text-muted">
          {todoReady
            ? <><CheckCircle2 size={18} className="text-archive-green shrink-0" /><span>Nothing waits for you</span></>
            : <span role="status">Loading your list…</span>}
        </Card>
      )}
      {GROUPS.map((g) => {
        const shown = rows.filter((i) => i.group === g.id);
        if (shown.length === 0) return null;
        return (
          <section key={g.id} aria-labelledby={`todo-${g.id}`} className="space-y-2">
            <h2 id={`todo-${g.id}`} className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              {g.label} <span className="font-mono tabular-nums">{todo.filter((i) => i.group === g.id).length}</span>
            </h2>
            {isMobile ? (
              <ul className="space-y-2.5">
                {shown.map((i) => {
                  const canLater = !!(i.action && canSnoozeForTomorrow(i.action, todayIso));
                  const handleLater = () => { if (i.action) snoozeTomorrow(i.action); };
                  return (
                    <li key={i.id}>
                      <SwipeRow
                        onOpen={() => navigate(i.link)}
                        onLater={canLater ? handleLater : undefined}
                      >
                        <TodoRowBody
                          item={i}
                          isFirst={i === todo[0]}
                          canLater={canLater}
                          todayIso={todayIso}
                          isMobile
                          onLater={handleLater}
                        />
                      </SwipeRow>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Card className="p-0 overflow-hidden">
                <ul className="divide-y divide-border">
                  {shown.map((i) => {
                    const canLater = !!(i.action && canSnoozeForTomorrow(i.action, todayIso));
                    return (
                      <li key={i.id}>
                        <TodoRowBody
                          item={i}
                          isFirst={i === todo[0]}
                          canLater={canLater}
                          todayIso={todayIso}
                          isMobile={false}
                          onLater={() => { if (i.action) snoozeTomorrow(i.action); }}
                        />
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}
          </section>
        );
      })}
      <Pager pager={pager} label="To do" />
    </div>
  );
}
