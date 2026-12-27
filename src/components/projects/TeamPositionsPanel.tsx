import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2, Users } from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { friendlyError } from '../../lib/errors';
import {
  fetchProjectTeam,
  fetchSanctionedPositions,
  removeProjectTeamMember,
  saveProjectTeamMember,
  saveSanctionedPosition,
  type ProjectSanctionedPosition,
  type ProjectTeamMember,
  type ProjectTeamRole,
} from '../../lib/projects/workbenchApi';
import type { ProjectStaff } from '../../types';

const ROLE_LABELS: Record<ProjectTeamRole, string> = {
  PI: 'Principal Investigator',
  CO_PI: 'Co-PI',
  INVESTIGATOR: 'Investigator',
  TECHNICAL_LEAD: 'Technical Lead',
  PROJECT_MANAGER: 'Project Manager',
  BD_COORDINATOR: 'BD Coordinator',
};

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';

interface Props {
  projectId: string;
  teamStaff: ProjectStaff[];
  canManageTeam: boolean;
  canManagePositions: boolean;
}

export function TeamPositionsPanel({ projectId, teamStaff, canManageTeam, canManagePositions }: Props) {
  const { staff } = useData();
  const { push } = useToast();
  const [team, setTeam] = useState<ProjectTeamMember[]>([]);
  const [positions, setPositions] = useState<ProjectSanctionedPosition[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [staffId, setStaffId] = useState('');
  const [role, setRole] = useState<ProjectTeamRole>('CO_PI');
  const [effort, setEffort] = useState('15');

  const [posCode, setPosCode] = useState('PA-I');
  const [posCount, setPosCount] = useState('1');
  const [posPay, setPosPay] = useState('');
  const [posRef, setPosRef] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [t, p] = await Promise.all([fetchProjectTeam(projectId), fetchSanctionedPositions(projectId)]);
      setTeam(t);
      setPositions(p);
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setLoading(false);
    }
  }, [projectId, push]);

  useEffect(() => {
    void load();
  }, [load]);

  const staffName = (id: string) => staff.find((s) => s.ID === id)?.Name ?? id;
  const totalEffort = team.filter((m) => m.active).reduce((s, m) => s + m.effort_pct, 0);

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!staffId) return;
    setBusy(true);
    try {
      await saveProjectTeamMember({
        project_id: projectId,
        staff_id: staffId,
        role_in_project: role,
        effort_pct: Number(effort) || 10,
      });
      setStaffId('');
      push('Team member saved', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMember = async (id: string) => {
    setBusy(true);
    try {
      await removeProjectTeamMember(id);
      push('Team member removed', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePosition = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveSanctionedPosition({
        project_id: projectId,
        position_code: posCode.trim(),
        sanctioned_count: Number(posCount) || 1,
        monthly_emoluments: posPay ? Number(posPay) : null,
        sanction_ref: posRef.trim() || null,
      });
      setPosRef('');
      push('Sanctioned position saved', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const occupiedFor = (code: string) => {
    const escaped = code.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!escaped) return 0;
    const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
    return teamStaff.filter((s) => re.test(s.Designation ?? '')).length;
  };

  return (
    <div className="space-y-6">
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-[500] font-serif text-text flex items-center gap-2">
            <Users size={17} className="text-terracotta" /> Project Team &amp; Effort ({team.length})
          </h2>
          <Badge variant="neutral">Combined effort: {totalEffort}%</Badge>
        </div>

        {loading ? (
          <p className="text-xs text-text-muted">Loading team…</p>
        ) : team.length === 0 ? (
          <p className="text-sm text-text-muted">No structured team members recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-text-muted border-b border-border">
                  <th className="py-2 pr-3">Staff</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3 text-right">Effort %</th>
                  <th className="py-2 pr-3">Status</th>
                  {canManageTeam && <th className="py-2" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {team.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 pr-3">
                      <span className="font-medium text-text">{staffName(m.staff_id)}</span>
                      <span className="ml-2 font-mono text-xs text-text-muted">{m.staff_id}</span>
                    </td>
                    <td className="py-2 pr-3"><Badge variant={m.role_in_project === 'PI' ? 'info' : 'neutral'}>{ROLE_LABELS[m.role_in_project]}</Badge></td>
                    <td className="py-2 pr-3 text-right font-mono text-xs text-text">{m.effort_pct}%</td>
                    <td className="py-2 pr-3"><Badge variant={m.active ? 'success' : 'neutral'}>{m.active ? 'Active' : 'Inactive'}</Badge></td>
                    {canManageTeam && (
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Remove ${staffName(m.staff_id)}`}
                          onClick={() => void handleRemoveMember(m.id)}
                          className="p-1 text-text-muted hover:text-danger"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {canManageTeam && (
          <form onSubmit={(e) => void handleAddMember(e)} className="grid grid-cols-1 sm:grid-cols-[1fr_11rem_6rem_auto] gap-2 pt-3 border-t border-border items-end">
            <label className="text-xs text-text-muted">
              Staff member
              <select required value={staffId} onChange={(e) => setStaffId(e.target.value)} className={`${inputCls} mt-1`}>
                <option value="">Select staff…</option>
                {staff.map((s) => <option key={s.ID} value={s.ID}>{s.Name} ({s.ID})</option>)}
              </select>
            </label>
            <label className="text-xs text-text-muted">
              Role
              <select value={role} onChange={(e) => setRole(e.target.value as ProjectTeamRole)} className={`${inputCls} mt-1`}>
                {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="text-xs text-text-muted">
              Effort %
              <input type="number" min={0} max={100} value={effort} onChange={(e) => setEffort(e.target.value)} className={`${inputCls} mt-1 font-mono`} />
            </label>
            <Button size="sm" type="submit" disabled={busy}>
              <Plus size={14} className="mr-1" /> Save
            </Button>
          </form>
        )}
      </Card>

      <Card className="p-5 space-y-4">
        <div>
          <h2 className="text-base font-[500] font-serif text-text">Sanctioned Project Positions ({positions.length})</h2>
          <p className="text-xs text-text-muted">
            Enforced at engagement time by <span className="font-mono">project_engagement_check()</span>.
          </p>
        </div>

        {positions.length === 0 ? (
          <p className="text-sm text-text-muted">No sanctioned manpower caps configured for this project yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-text-muted border-b border-border">
                  <th className="py-2 pr-3">Position Code</th>
                  <th className="py-2 pr-3 text-right">Sanctioned</th>
                  <th className="py-2 pr-3 text-right">Occupied</th>
                  <th className="py-2 pr-3 text-right">Vacant</th>
                  <th className="py-2 pr-3 text-right">Emoluments</th>
                  <th className="py-2">Sanction Ref</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {positions.map((p) => {
                  const occ = occupiedFor(p.position_code);
                  const vacant = p.sanctioned_count - occ;
                  return (
                    <tr key={p.id}>
                      <td className="py-2 pr-3 font-mono font-semibold text-terracotta">{p.position_code}</td>
                      <td className="py-2 pr-3 text-right font-mono text-text">{p.sanctioned_count}</td>
                      <td className="py-2 pr-3 text-right font-mono text-text-muted">{occ}</td>
                      <td className="py-2 pr-3 text-right font-mono">
                        <Badge variant={vacant > 0 ? 'warning' : 'success'}>{vacant}</Badge>
                      </td>
                      <td className="py-2 pr-3 text-right font-mono text-xs text-text">
                        {p.monthly_emoluments != null ? `₹${p.monthly_emoluments.toLocaleString('en-IN')}/mo` : '—'}
                      </td>
                      <td className="py-2 text-xs text-text-muted">{p.sanction_ref ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {canManagePositions && (
          <form onSubmit={(e) => void handleSavePosition(e)} className="grid grid-cols-1 sm:grid-cols-[1fr_6rem_8rem_1fr_auto] gap-2 pt-3 border-t border-border items-end">
            <label className="text-xs text-text-muted">
              Position code
              <input required value={posCode} onChange={(e) => setPosCode(e.target.value)} placeholder="JRF / SRF / PA-I" className={`${inputCls} mt-1 font-mono`} />
            </label>
            <label className="text-xs text-text-muted">
              Count
              <input type="number" min={1} required value={posCount} onChange={(e) => setPosCount(e.target.value)} className={`${inputCls} mt-1 font-mono`} />
            </label>
            <label className="text-xs text-text-muted">
              ₹ / month
              <input type="number" min={0} value={posPay} onChange={(e) => setPosPay(e.target.value)} placeholder="37000" className={`${inputCls} mt-1 font-mono`} />
            </label>
            <label className="text-xs text-text-muted">
              Sanction ref
              <input value={posRef} onChange={(e) => setPosRef(e.target.value)} placeholder="OM ref" className={`${inputCls} mt-1`} />
            </label>
            <Button size="sm" type="submit" disabled={busy}>
              <Plus size={14} className="mr-1" /> Save
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
