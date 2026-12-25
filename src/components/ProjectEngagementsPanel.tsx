import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useData } from '../contexts/DataContext';
import { useToast } from '../contexts/ToastContext';
import { Card, Badge } from './ui/Cards';
import { Button } from './ui/Button';
import { StageStepper } from './ui/StageStepper';
import {
  backfillLegacy, checkEngagement, createSelection, engage, extendEngagement, linkLegacy,
  loadEngagements, loadLegacyPending, loadPersons, loadSanctionedPositions, savePerson, saveSanctionedPosition,
  type LegacyPending, type PsEngagement, type PsPerson, type RuleCheck, type SanctionedProjectPosition,
} from '../lib/people/api';
import { friendlyError } from '../lib/errors';

const input = 'rounded-lg border border-border bg-surface px-2 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-terracotta/40';
const blankPerson = { name: '', born_on: '', category: 'GEN', gender: '', phd_registered_on: '', thesis_submitted_on: '', abroad_last_5y: false, antecedents_verified_on: '' };
const blankSel = { projectId: '', position: '', mode: 'SELECTION', ncsRef: '', advertOn: '', chair: '', member1: '', member2: '', exigencyNote: '', waitlistUntil: '', from: '', to: '' };

/**
 * Project staff engaged by the §3.3 rules (PME and HR). Every rule is checked
 * before the engagement is recorded; the server refuses any that fails.
 */
export function ProjectEngagementsPanel() {
  const { projects } = useData();
  const { push } = useToast();
  const [persons, setPersons] = useState<PsPerson[]>([]);
  const [engagements, setEngagements] = useState<PsEngagement[]>([]);
  const [sanctionedPositions, setSanctionedPositions] = useState<SanctionedProjectPosition[]>([]);
  const [pending, setPending] = useState<LegacyPending[]>([]);
  const [personId, setPersonId] = useState('');
  const [p, setP] = useState(blankPerson);
  const [s, setS] = useState(blankSel);
  const [posForm, setPosForm] = useState({ projectId: '', positionCode: '', sanctionedCount: '1', sanctionRef: '' });
  const [extending, setExtending] = useState<{ id: string; currentTo: string; newTo: string; orderRef: string } | null>(null);
  const [checks, setChecks] = useState<RuleCheck[] | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => {
    Promise.all([
      loadPersons(),
      loadEngagements(),
      loadLegacyPending(),
      loadSanctionedPositions().catch(() => [] as SanctionedProjectPosition[]),
    ])
      .then(([a, b, c, d]) => { setPersons(a); setEngagements(b); setPending(c); setSanctionedPositions(d); })
      .catch(e => push(friendlyError(e), 'error'));
  }, [push]);
  useEffect(() => { reload(); }, [reload]);

  const nameOf = useMemo(() => new Map(persons.map(x => [x.id, x.name])), [persons]);
  const projectName = useMemo(() => new Map(projects.map(x => [x.ProjectID, x.ProjectNo])), [projects]);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try { await fn(); if (done) push(done, 'success'); reload(); }
    catch (e) { push(friendlyError(e), 'error'); }
    finally { setBusy(false); }
  };

  // Save the person (new or edited), then check every rule for this engagement.
  const doCheck = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const id = await savePerson(personId || null, {
        ...p, born_on: p.born_on || null, phd_registered_on: p.phd_registered_on || null,
        thesis_submitted_on: p.thesis_submitted_on || null, antecedents_verified_on: p.antecedents_verified_on || null,
      });
      setPersonId(id);
      setChecks(await checkEngagement(id, s.projectId, s.position, s.from, s.to, null));
      reload();
    } catch (err) { push(friendlyError(err), 'error'); }
    finally { setBusy(false); }
  };

  const doEngage = () => void run(async () => {
    const committee = [
      ...(s.chair ? [{ name: s.chair, role: 'CHAIR' as const }] : []),
      ...[s.member1, s.member2].filter(Boolean).map(name => ({ name, role: 'MEMBER' as const })),
    ];
    const selectionId = await createSelection({
      projectId: s.projectId, position: s.position, mode: s.mode, ncsRef: s.ncsRef, advertOn: s.advertOn || null,
      committee, exigencyNote: s.exigencyNote, waitlistUntil: s.waitlistUntil || null,
    });
    await engage(selectionId, personId, s.from, s.to);
    setChecks(null); setPersonId(''); setP(blankPerson); setS(blankSel);
  }, 'Engagement recorded');

  const pickPerson = (id: string) => {
    setPersonId(id);
    setChecks(null);
    const x = persons.find(y => y.id === id);
    setP(x ? {
      name: x.name, born_on: x.born_on ?? '', category: x.category ?? 'GEN', gender: x.gender ?? '', phd_registered_on: x.phd_registered_on ?? '',
      thesis_submitted_on: x.thesis_submitted_on ?? '', abroad_last_5y: x.abroad_last_5y, antecedents_verified_on: x.antecedents_verified_on ?? '',
    } : blankPerson);
  };

  const hasSanctioned = Boolean(s.projectId && sanctionedPositions.some(sp => sp.project_id === s.projectId));
  const stepperSteps = [
    {
      key: 'sanction',
      label: '1. Sanctioned Slot',
      state: hasSanctioned ? ('done' as const) : ('current' as const),
    },
    {
      key: 'rules',
      label: '2. Person & §3.3 Rules',
      state: checks ? ('done' as const) : hasSanctioned ? ('current' as const) : ('upcoming' as const),
    },
    {
      key: 'engage',
      label: '3. Selection & Engage',
      state: checks ? ('current' as const) : ('upcoming' as const),
    },
  ];

  return (
    <div className="space-y-6">
      <StageStepper steps={stepperSteps} />
      {pending.length > 0 && (
        <Card className="p-4 space-y-2">
          <h3 className="text-sm font-medium text-text">Older records to sort out ({pending.length})</h3>
          <p className="text-xs text-text-muted">Each name below is on more than one old row. If it is one person, link the rows; tenure then counts across projects.</p>
          <ul className="divide-y divide-border text-sm">
            {pending.map(r => (
              <li key={r.name_key} className="py-2 flex items-center justify-between gap-3">
                <span className="text-text">{r.names.join(' / ')} <span className="text-xs text-text-muted">· {r.projects.join(', ')}</span></span>
                <Button variant="secondary" disabled={busy} onClick={() => void run(() => linkLegacy(r.legacy_ids), 'Linked as one person')}>One person</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h3 className="text-sm font-medium text-text">Engage a person</h3>
          <Button variant="ghost" disabled={busy} onClick={() => void run(async () => push(`${await backfillLegacy()} older record(s) brought in`, 'success'))}>
            Bring in older records
          </Button>
        </div>
        <form onSubmit={e => void doCheck(e)} className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <select aria-label="Person" value={personId} onChange={e => pickPerson(e.target.value)} className={input}>
              <option value="">New person…</option>
              {persons.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <input required placeholder="Name" value={p.name} onChange={e => setP({ ...p, name: e.target.value })} className={input} />
            <label className="text-xs text-text-muted">Date of birth<input type="date" value={p.born_on} onChange={e => setP({ ...p, born_on: e.target.value })} className={`block w-full ${input}`} /></label>
            <select aria-label="Category" value={p.category} onChange={e => setP({ ...p, category: e.target.value })} className={input}>
              {['GEN', 'SC', 'ST', 'OBC', 'EWS', 'PwBD'].map(c => <option key={c}>{c}</option>)}
            </select>
            <select aria-label="Gender" value={p.gender} onChange={e => setP({ ...p, gender: e.target.value })} className={input}>
              <option value="">Gender…</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option>
            </select>
            <label className="text-xs text-text-muted">PhD registered<input type="date" value={p.phd_registered_on} onChange={e => setP({ ...p, phd_registered_on: e.target.value })} className={`block w-full ${input}`} /></label>
            <label className="text-xs text-text-muted">Thesis submitted<input type="date" value={p.thesis_submitted_on} onChange={e => setP({ ...p, thesis_submitted_on: e.target.value })} className={`block w-full ${input}`} /></label>
            <label className="text-xs text-text-muted flex items-center gap-2 mt-4">
              <input type="checkbox" checked={p.abroad_last_5y} onChange={e => setP({ ...p, abroad_last_5y: e.target.checked })} />Abroad in the last 5 years
            </label>
            {p.abroad_last_5y && (
              <label className="text-xs text-text-muted">Antecedents verified on<input type="date" value={p.antecedents_verified_on} onChange={e => setP({ ...p, antecedents_verified_on: e.target.value })} className={`block w-full ${input}`} /></label>
            )}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 border-t border-border pt-3">
            <select aria-label="Project" required value={s.projectId} onChange={e => setS({ ...s, projectId: e.target.value })} className={input}>
              <option value="">Project…</option>
              {projects.map(x => <option key={x.ProjectID} value={x.ProjectID}>{x.ProjectNo} · {x.ProjectName}</option>)}
            </select>
            <input required placeholder="Position (JRF, SRF, PA-II …)" value={s.position} onChange={e => setS({ ...s, position: e.target.value })} className={input} />
            <select aria-label="How selected" value={s.mode} onChange={e => setS({ ...s, mode: e.target.value })} className={input}>
              <option value="SELECTION">Selection committee</option><option value="WAITLIST">From the waitlist</option><option value="DIRECT">Direct engagement</option>
            </select>
            {s.mode === 'SELECTION' && <input placeholder="NCS portal posting ref." value={s.ncsRef} onChange={e => setS({ ...s, ncsRef: e.target.value })} className={input} />}
            {s.mode !== 'DIRECT' && (
              <>
                <input placeholder="Committee chair" value={s.chair} onChange={e => setS({ ...s, chair: e.target.value })} className={input} />
                <input placeholder="Member" value={s.member1} onChange={e => setS({ ...s, member1: e.target.value })} className={input} />
                <input placeholder="Member" value={s.member2} onChange={e => setS({ ...s, member2: e.target.value })} className={input} />
                <label className="text-xs text-text-muted">Advertised on<input type="date" value={s.advertOn} onChange={e => setS({ ...s, advertOn: e.target.value })} className={`block w-full ${input}`} /></label>
              </>
            )}
            {s.mode === 'WAITLIST' && <label className="text-xs text-text-muted">Waitlist valid until<input type="date" value={s.waitlistUntil} onChange={e => setS({ ...s, waitlistUntil: e.target.value })} className={`block w-full ${input}`} /></label>}
            {s.mode === 'DIRECT' && <input placeholder="Why direct engagement (exigency)" value={s.exigencyNote} onChange={e => setS({ ...s, exigencyNote: e.target.value })} className={`${input} md:col-span-2`} />}
            <label className="text-xs text-text-muted">From<input type="date" required value={s.from} onChange={e => setS({ ...s, from: e.target.value })} className={`block w-full ${input}`} /></label>
            <label className="text-xs text-text-muted">To<input type="date" required value={s.to} onChange={e => setS({ ...s, to: e.target.value })} className={`block w-full ${input}`} /></label>
          </div>
          <Button type="submit" variant="secondary" disabled={busy}>Save person and check the rules</Button>
        </form>
        {checks && (
          <div className="border-t border-border pt-3 space-y-2">
            <ul className="text-sm space-y-1">
              {checks.map(c => (
                <li key={c.rule} className="flex items-start gap-2">
                  <Badge variant={c.ok === false ? 'danger' : c.ok ? 'success' : 'warning'}>{c.ok === false ? 'No' : c.ok ? 'Yes' : 'Unknown'}</Badge>
                  <span className="text-text">{c.detail}</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-text-muted">The selection rules (quorum, NCS, waitlist, direct) are checked again with the selection when you engage.</p>
            <Button disabled={busy || checks.some(c => c.ok === false && c.rule !== 'selection')} onClick={doEngage}>Record selection and engage</Button>
          </div>
        )}
      </Card>

      <Card className="p-4 space-y-3">
        <h3 className="text-sm font-medium text-text">Sanctioned project positions ({sanctionedPositions.length})</h3>
        <p className="text-xs text-text-muted">Register sanctioned manpower caps per project. Once configured for a project, engagements are checked against the sanctioned headcount.</p>
        <form
          onSubmit={e => {
            e.preventDefault();
            const count = Number(posForm.sanctionedCount);
            if (!posForm.projectId || !posForm.positionCode.trim() || !Number.isInteger(count) || count < 1) return;
            void run(async () => {
              await saveSanctionedPosition({
                projectId: posForm.projectId,
                positionCode: posForm.positionCode.trim(),
                sanctionedCount: count,
                sanctionRef: posForm.sanctionRef.trim() || null,
              });
              setPosForm({ projectId: '', positionCode: '', sanctionedCount: '1', sanctionRef: '' });
            }, 'Sanctioned position saved');
          }}
          className="grid grid-cols-2 md:grid-cols-5 gap-2"
        >
          <select aria-label="Sanction project" required value={posForm.projectId} onChange={e => setPosForm({ ...posForm, projectId: e.target.value })} className={input}>
            <option value="">Project…</option>
            {projects.map(x => <option key={x.ProjectID} value={x.ProjectID}>{x.ProjectNo} · {x.ProjectName}</option>)}
          </select>
          <input required placeholder="Position (JRF, PA-II…)" value={posForm.positionCode} onChange={e => setPosForm({ ...posForm, positionCode: e.target.value })} className={input} />
          <input required type="number" min={1} max={50} placeholder="Sanctioned count" value={posForm.sanctionedCount} onChange={e => setPosForm({ ...posForm, sanctionedCount: e.target.value })} className={input} />
          <input placeholder="Sanction order ref." value={posForm.sanctionRef} onChange={e => setPosForm({ ...posForm, sanctionRef: e.target.value })} className={input} />
          <Button type="submit" variant="secondary" disabled={busy}>Save slot</Button>
        </form>
        {sanctionedPositions.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {sanctionedPositions.map(sp => (
              <Badge key={sp.id} variant="info">
                {projectName.get(sp.project_id) ?? sp.project_id}: {sp.position_code} × {sp.sanctioned_count}
              </Badge>
            ))}
          </div>
        )}
      </Card>

      <Card className="p-0 overflow-hidden">
        <h3 className="px-5 py-3 border-b border-border text-sm font-medium text-text">Engagements ({engagements.length})</h3>
        {extending && (
          <form
            onSubmit={e => {
              e.preventDefault();
              void run(async () => {
                await extendEngagement(extending.id, extending.newTo, extending.orderRef);
                setExtending(null);
              }, 'Engagement extended');
            }}
            className="px-5 py-3 bg-surface-hover border-b border-border flex flex-wrap items-end gap-2"
          >
            <label className="text-xs text-text-muted">New end date (after {extending.currentTo})
              <input type="date" required value={extending.newTo} onChange={e => setExtending({ ...extending, newTo: e.target.value })} className={`block ${input}`} />
            </label>
            <input required placeholder="Extension order ref." value={extending.orderRef} onChange={e => setExtending({ ...extending, orderRef: e.target.value })} className={input} />
            <Button type="submit" size="sm" disabled={busy}>Confirm extension</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setExtending(null)}>Cancel</Button>
          </form>
        )}
        <table className="w-full text-sm">
          <thead className="text-xs text-text-muted"><tr>
            <th className="text-left px-5 py-2">Person</th><th className="text-left">Project</th><th className="text-left">Position</th><th className="text-left px-5">Dates</th><th className="text-right px-5">Action</th>
          </tr></thead>
          <tbody className="divide-y divide-border">
            {engagements.map(e => (
              <tr key={e.id}>
                <td className="px-5 py-2 text-text">{nameOf.get(e.person_id) ?? '—'}</td>
                <td className="text-text-muted">{projectName.get(e.project_id) ?? e.project_id}</td>
                <td className="text-text-muted">{e.position_code}{!e.selection_id && <span className="text-xs"> · older record</span>}</td>
                <td className="px-5 font-mono text-xs">{e.from_on} → {e.to_on}</td>
                <td className="px-5 text-right">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setExtending({ id: e.id, currentTo: e.to_on, newTo: '', orderRef: '' })}
                  >
                    Extend
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
