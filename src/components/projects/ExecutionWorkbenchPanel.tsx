import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, Layers, PackageCheck, Plus } from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { friendlyError } from '../../lib/errors';
import {
  decideProjectDeliverable,
  fetchProjectDeliverables,
  fetchProjectTasks,
  fetchProjectWorkPackages,
  saveProjectDeliverable,
  saveProjectTask,
  saveProjectWorkPackage,
  setProjectTaskProgress,
  type ProjectDeliverable,
  type ProjectTask,
  type ProjectWorkPackage,
} from '../../lib/projects/workbenchApi';
import type { ProjectMilestone } from '../../types/projectFile';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';

interface Props {
  projectId: string;
  projectStart?: string | null;
  projectEnd?: string | null;
  milestones: ProjectMilestone[];
  canEdit: boolean;
  canAcceptDeliverables: boolean;
}

export function ExecutionWorkbenchPanel({
  projectId, projectStart, projectEnd, milestones, canEdit, canAcceptDeliverables,
}: Props) {
  const { staff } = useData();
  const { push } = useToast();
  const [subTab, setSubTab] = useState<'wbs' | 'timeline' | 'deliverables'>('wbs');
  const [wps, setWps] = useState<ProjectWorkPackage[]>([]);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  const [deliverables, setDeliverables] = useState<ProjectDeliverable[]>([]);
  const [busy, setBusy] = useState(false);

  const [wpCode, setWpCode] = useState('WP1');
  const [wpTitle, setWpTitle] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskWpId, setTaskWpId] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [delTitle, setDelTitle] = useState('');
  const [delType, setDelType] = useState('REPORT');
  const [delDue, setDelDue] = useState('');

  const load = useCallback(async () => {
    try {
      const [w, t, d] = await Promise.all([
        fetchProjectWorkPackages(projectId),
        fetchProjectTasks(projectId),
        fetchProjectDeliverables(projectId),
      ]);
      setWps(w);
      setTasks(t);
      setDeliverables(d);
    } catch (e) {
      push(friendlyError(e), 'error');
    }
  }, [projectId, push]);

  useEffect(() => {
    void load();
  }, [load]);

  const staffName = (id: string | null) => (id ? (staff.find((s) => s.ID === id)?.Name ?? id) : 'Unassigned');

  const span = useMemo(() => {
    const startMs = projectStart && /^\d{4}-\d{2}-\d{2}$/.test(projectStart) ? Date.parse(projectStart) : NaN;
    const endMs = projectEnd && /^\d{4}-\d{2}-\d{2}$/.test(projectEnd) ? Date.parse(projectEnd) : NaN;
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) return { startMs, endMs };
    const dates = [
      ...milestones.map((m) => Date.parse(m.targetDate)),
      ...tasks.map((t) => (t.due_date ? Date.parse(t.due_date) : NaN)),
    ].filter((n) => !Number.isNaN(n));
    if (dates.length < 2) return null;
    const min = Math.min(...dates);
    const max = Math.max(...dates);
    return max > min ? { startMs: min, endMs: max } : null;
  }, [projectStart, projectEnd, milestones, tasks]);

  const barStyle = (s: string | null, e: string | null) => {
    if (!span || !e) return { left: '0%', width: '20%' };
    const total = span.endMs - span.startMs;
    const end = Date.parse(e);
    const start = s ? Date.parse(s) : end - total * 0.12;
    const leftPct = Math.max(0, Math.min(95, ((start - span.startMs) / total) * 100));
    const widthPct = Math.max(5, Math.min(100 - leftPct, ((end - start) / total) * 100));
    return { left: `${leftPct}%`, width: `${widthPct}%` };
  };

  const addWp = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveProjectWorkPackage({ project_id: projectId, wp_code: wpCode, title: wpTitle });
      setWpTitle('');
      push('Work package added', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const addTask = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveProjectTask({
        project_id: projectId,
        title: taskTitle,
        work_package_id: taskWpId || null,
        due_date: taskDue || null,
      });
      setTaskTitle('');
      push('Task added', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const markTaskDone = async (id: string) => {
    setBusy(true);
    try {
      await setProjectTaskProgress(id, 'DONE', 100);
      push('Task marked done', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const addDeliverable = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveProjectDeliverable({
        project_id: projectId,
        title: delTitle,
        deliverable_type: delType,
        due_date: delDue || null,
      });
      setDelTitle('');
      push('Deliverable added', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const decide = async (id: string, status: 'CLIENT_ACCEPTED' | 'REJECTED') => {
    setBusy(true);
    try {
      await decideProjectDeliverable(id, status);
      push(status === 'CLIENT_ACCEPTED' ? 'Deliverable accepted' : 'Deliverable rejected', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <h2 className="text-base font-[500] font-serif text-text flex items-center gap-2">
          <Layers size={16} className="text-terracotta" /> Work Packages, Tasks &amp; Deliverables
        </h2>
        <div className="flex gap-1.5 text-xs">
          {([
            ['wbs', `WBS & Tasks (${wps.length}/${tasks.length})`],
            ['timeline', 'Timeline'],
            ['deliverables', `Deliverables (${deliverables.length})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-2.5 py-1 rounded-md font-medium ${subTab === key ? 'bg-terracotta text-ivory' : 'text-text-muted hover:text-text hover:bg-surface-hover'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'wbs' && (
        <div className="space-y-5">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Work packages</h3>
            {wps.length === 0 ? <p className="text-xs text-text-muted">No work packages defined yet.</p> : (
              <ul className="divide-y divide-border text-sm">
                {wps.map((w) => (
                  <li key={w.id} className="py-2 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-mono text-xs text-terracotta mr-2">{w.wp_code}</span>
                      <span className="font-medium text-text">{w.title}</span>
                      <span className="ml-2 text-xs text-text-muted">{staffName(w.lead_staff_id)}</span>
                    </div>
                    <Badge variant={w.status === 'COMPLETED' ? 'success' : 'neutral'}>{w.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
            {canEdit && (
              <form onSubmit={(e) => void addWp(e)} className="grid grid-cols-1 sm:grid-cols-[6rem_1fr_auto] gap-2 pt-2">
                <input required value={wpCode} onChange={(e) => setWpCode(e.target.value)} placeholder="WP1" className={`${inputCls} font-mono`} />
                <input required value={wpTitle} onChange={(e) => setWpTitle(e.target.value)} placeholder="New work package title" className={inputCls} />
                <Button size="sm" type="submit" disabled={busy}><Plus size={14} className="mr-1" /> Add WP</Button>
              </form>
            )}
          </div>

          <div className="space-y-2 border-t border-border pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Tasks</h3>
            {tasks.length === 0 ? <p className="text-xs text-text-muted">No tasks added yet.</p> : (
              <ul className="divide-y divide-border text-sm">
                {tasks.map((t) => (
                  <li key={t.id} className="py-2 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="font-medium text-text">{t.title}</span>
                      <span className="ml-2 text-xs text-text-muted font-mono">
                        {t.due_date ? `due ${t.due_date} · ` : ''}{t.progress_pct}%
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={t.status === 'DONE' ? 'success' : t.priority === 'CRITICAL' ? 'danger' : 'neutral'}>
                        {t.status}
                      </Badge>
                      {canEdit && t.status !== 'DONE' && (
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void markTaskDone(t.id)}>
                          <CheckCircle2 size={13} className="mr-1" /> Done
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {canEdit && (
              <form onSubmit={(e) => void addTask(e)} className="grid grid-cols-1 sm:grid-cols-[1fr_9rem_10rem_auto] gap-2 pt-2">
                <input required value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder="New task" className={inputCls} />
                <select value={taskWpId} onChange={(e) => setTaskWpId(e.target.value)} className={inputCls}>
                  <option value="">No WP</option>
                  {wps.map((w) => <option key={w.id} value={w.id}>{w.wp_code}</option>)}
                </select>
                <input type="date" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} className={`${inputCls} font-mono`} />
                <Button size="sm" type="submit" disabled={busy}><Plus size={14} className="mr-1" /> Add Task</Button>
              </form>
            )}
          </div>
        </div>
      )}

      {subTab === 'timeline' && (
        <div className="space-y-3">
          {!span ? (
            <p className="text-sm text-text-muted">Add start/end dates or dated tasks to render the project timeline.</p>
          ) : (
            <div className="space-y-2">
              {wps.map((w) => (
                <div key={w.id} className="space-y-1">
                  <div className="text-xs text-text flex justify-between">
                    <span className="font-medium">{w.wp_code} — {w.title}</span>
                    <span className="font-mono text-text-muted">{w.start_date ?? '—'} → {w.end_date ?? '—'}</span>
                  </div>
                  <div className="relative h-2.5 rounded-full bg-surface-hover overflow-hidden">
                    <div className="absolute top-0 bottom-0 rounded-full bg-terracotta" style={barStyle(w.start_date, w.end_date)} />
                  </div>
                </div>
              ))}
              {milestones.map((m) => (
                <div key={m.id} className="space-y-1">
                  <div className="text-xs text-text flex justify-between">
                    <span>{m.title}</span>
                    <span className="font-mono text-text-muted">{m.targetDate}</span>
                  </div>
                  <div className="relative h-2 rounded-full bg-surface-hover overflow-hidden">
                    <div className="absolute top-0 bottom-0 rounded-full bg-archive-green" style={barStyle(null, m.targetDate)} />
                  </div>
                </div>
              ))}
              {tasks.filter((t) => t.due_date).map((t) => (
                <div key={t.id} className="space-y-1">
                  <div className="text-xs text-text flex justify-between">
                    <span>{t.title}</span>
                    <span className="font-mono text-text-muted">{t.due_date} ({t.progress_pct}%)</span>
                  </div>
                  <div className="relative h-2 rounded-full bg-surface-hover overflow-hidden">
                    <div className="absolute top-0 bottom-0 rounded-full bg-iron-gall" style={barStyle(t.start_date, t.due_date)} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'deliverables' && (
        <div className="space-y-3">
          {deliverables.length === 0 ? <p className="text-xs text-text-muted">No deliverables recorded yet.</p> : (
            <ul className="divide-y divide-border text-sm">
              {deliverables.map((d) => (
                <li key={d.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-text flex items-center gap-1.5">
                      <PackageCheck size={14} className="text-text-muted" /> {d.title}
                    </p>
                    <p className="text-xs text-text-muted font-mono">
                      {d.deliverable_type}{d.due_date ? ` · due ${d.due_date}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={d.status === 'CLIENT_ACCEPTED' ? 'success' : d.status === 'REJECTED' ? 'danger' : 'info'}>
                      {d.status}
                    </Badge>
                    {canAcceptDeliverables && !['CLIENT_ACCEPTED', 'REJECTED'].includes(d.status) && (
                      <>
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void decide(d.id, 'CLIENT_ACCEPTED')}>Accept</Button>
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void decide(d.id, 'REJECTED')}>Reject</Button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <form onSubmit={(e) => void addDeliverable(e)} className="grid grid-cols-1 sm:grid-cols-[1fr_9rem_10rem_auto] gap-2 pt-2 border-t border-border">
              <input required value={delTitle} onChange={(e) => setDelTitle(e.target.value)} placeholder="Deliverable title" className={inputCls} />
              <select value={delType} onChange={(e) => setDelType(e.target.value)} className={inputCls}>
                {['REPORT', 'PROTOTYPE', 'SOFTWARE', 'DATASET', 'SAMPLE', 'TEST_REPORT', 'PATENT_DRAFT', 'TRAINING'].map((k) => (
                  <option key={k} value={k}>{k.replace(/_/g, ' ')}</option>
                ))}
              </select>
              <input type="date" value={delDue} onChange={(e) => setDelDue(e.target.value)} className={`${inputCls} font-mono`} />
              <Button size="sm" type="submit" disabled={busy}><Plus size={14} className="mr-1" /> Add</Button>
            </form>
          )}
        </div>
      )}
    </Card>
  );
}
