import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, ChevronRight } from 'lucide-react';
import clsx from 'clsx';
import { useAuth } from '../contexts/AuthContext';
import { useHome } from '../contexts/HomeContext';
import { Card, Badge } from './ui/Cards';
import { Pager, usePager } from './ui/Pager';
import { dueUrgency, type DueUrgency } from '../lib/dashboard/myActions';
import { useFeatureControls } from '../contexts/FeatureControlContext';
import type { AccessPath } from '../constants/access';
import type { TodoItem } from '../lib/home/todoList';
import { TodoIncomplete } from './home/common/TodoIncomplete';

const KIND_BADGE: Record<string, { label: string; variant: 'info' | 'warning' | 'success' | 'neutral' }> = {
  'pms-draft':      { label: 'PMS',       variant: 'warning' },
  'pms-evaluation': { label: 'PMS',       variant: 'info' },
  'proposal':       { label: 'Proposal',  variant: 'info' },
  'action-item':    { label: 'Committee', variant: 'neutral' },
  'ticket':         { label: 'Helpdesk',  variant: 'warning' },
  'progress-report': { label: 'Progress', variant: 'info' },
  'project-review': { label: 'Project', variant: 'warning' },
  'project-change': { label: 'Change', variant: 'info' },
  'project-closure': { label: 'Closure', variant: 'info' },
  'retirement':     { label: 'Workforce', variant: 'warning' },
  'contract-end':   { label: 'Contract',  variant: 'warning' },
  'work-plan':      { label: 'Work plan', variant: 'warning' },
  'contribution':   { label: 'Request',   variant: 'info' },
};

const badgeFor = (i: TodoItem) =>
  i.group === 'decision' ? { label: 'Decision', variant: 'info' as const }
  : i.group === 'senior' ? { label: 'Priority', variant: 'warning' as const }
  : KIND_BADGE[i.action?.kind ?? ''] ?? { label: 'Task', variant: 'neutral' as const };

const DUE_TEXT: Record<DueUrgency, { prefix: string; className: string }> = {
  overdue: { prefix: 'Overdue', className: 'text-danger font-semibold' },
  soon:    { prefix: 'Due',     className: 'text-text font-semibold' },
  later:   { prefix: 'Due',     className: 'text-text-muted' },
  none:    { prefix: '',        className: '' },
};

// Discovery chips shown when the inbox is empty — first visit orientation.
const AREA_LABELS: Partial<Record<AccessPath, string>> = {
  '/staff': 'Human Capital',
  '/projects': 'Projects',
  '/proposals': 'Proposals',
  '/reports': 'Progress Reports',
  '/phd': 'PhD Tracker',
  '/facilities': 'Instruments',
  '/pms': 'Performance Mgmt',
  '/committees': 'Committees',
  '/helpdesk': 'Helpdesk',
  '/calendar': 'Calendar',
  '/data': 'Data Management',
};

export function MyActions() {
  const { user } = useAuth();
  const { todo, todoReady, todoIncomplete } = useHome();
  const { canAccess } = useFeatureControls();
  const { rows, pager } = usePager(todo, 5);
  const lateCount = todo.filter(i => i.late).length;

  const areas = useMemo(() => {
    if (!user) return [];
    return (Object.entries(AREA_LABELS) as [AccessPath, string][])
      .filter(([path]) => canAccess(path));
  }, [user, canAccess]);

  if (!user) return null;

  return (
    <Card className="p-5">
      <div className="flex items-center gap-2 mb-3">
        <ClipboardList size={16} className="text-brand-blue" />
        <h2 className="text-sm font-semibold">My Actions</h2>
        {todo.length > 0 && <Badge variant="warning">{todo.length}</Badge>}
        {lateCount > 0 && <Badge variant="danger">{lateCount} late</Badge>}
      </div>

      <TodoIncomplete />
      {todo.length === 0 && todoIncomplete ? null : todo.length === 0 && !todoReady ? (
        <p className="text-sm text-text-muted">Loading your list…</p>
      ) : todo.length === 0 ? (
        <div className="text-sm text-text-muted">
          <p>No pending actions. Areas available to you:</p>
          <div className="flex flex-wrap gap-2 mt-3">
            {areas.map(([path, label]) => (
              <Link
                key={path}
                to={path}
                className="px-3 py-1 rounded-full border border-border text-xs hover:bg-surface transition-colors"
              >
                {label}
              </Link>
            ))}
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map(a => {
            const due = DUE_TEXT[dueUrgency(a.due)];
            const dueLabel = a.daysWaiting !== undefined
              ? `${a.daysWaiting} day${a.daysWaiting === 1 ? '' : 's'}`
              : a.due && `${due.prefix} ${a.due}`;
            const dueClass = a.late ? DUE_TEXT.overdue.className : due.className || 'text-text-muted';
            const badge = badgeFor(a);
            return (
            <li key={a.id}>
              <Link to={a.link} className="flex items-center gap-3 py-2.5 group">
                <Badge variant={badge.variant}>{badge.label}</Badge>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate group-hover:text-brand-blue transition-colors" title={a.label}>{a.label}</p>
                  <p className="text-xs text-text-muted truncate" title={a.detail}>{a.detail}</p>
                  {dueLabel && <p className={clsx('sm:hidden text-xs', dueClass)}>{dueLabel}</p>}
                </div>
                {dueLabel && <span className={clsx('hidden sm:inline text-xs shrink-0', dueClass)}>{dueLabel}</span>}
                <ChevronRight size={14} className="text-text-muted shrink-0" />
              </Link>
            </li>
            );
          })}
        </ul>
      )}
      <Pager pager={pager} label="my actions" className="pt-2" />
      {pager.pages > 1 && (
        <Link to="/work" className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-brand-blue hover:underline">
          View all {todo.length} <ChevronRight size={12} />
        </Link>
      )}
    </Card>
  );
}
