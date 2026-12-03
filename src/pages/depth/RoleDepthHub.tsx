import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Download, Layers, Shield, Wrench } from 'lucide-react';
import { Card } from '../../components/ui/Cards';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { MfaEnrollmentCard } from '../../components/auth/MfaEnrollmentCard';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import {
  divisionExpertiseMatrix,
  isThreadIdle,
  portfolioHealthScore,
  rowsToCsv,
} from '../../lib/home/stage6';

import {
  loadDepthHub,
  reportEquipmentFault,
  requestNoDues,
  submitPrivateGrievance,
  type FaultRow,
  type NoDuesRow,
  type TechRow,
  type ThreadRow,
} from '../../lib/home/stage6Api';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

export default function RoleDepthHub() {
  const { user } = useAuth();
  const { projects, staff, equipment } = useData();
  const [techs, setTechs] = useState<TechRow[]>([]);
  const [threads, setThreads] = useState<ThreadRow[]>([]);
  const [faults, setFaults] = useState<FaultRow[]>([]);
  const [noDues, setNoDues] = useState<NoDuesRow[]>([]);
  const [grievSummary, setGrievSummary] = useState('');
  const [faultEquip, setFaultEquip] = useState('');
  const [faultText, setFaultText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const health = useMemo(() => portfolioHealthScore(projects, todayIso), [projects, todayIso]);
  const divMatrix = useMemo(() => divisionExpertiseMatrix(staff), [staff]);

  const load = useCallback(async () => {
    try {
      const d = await loadDepthHub();
      setTechs(d.techs);
      setThreads(d.threads);
      setFaults(d.faults);
      setNoDues(d.noDues);
    } catch (e) {
      console.error('Failed to load depth hub', e);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const downloadCsv = () => {
    const csv = rowsToCsv(
      ['Division', 'StaffCount'],
      divMatrix.map((d) => [d.division, d.count]),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `division-strength-${todayIso}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 pb-12">
      <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: 'Role Depth & Analytics' }]} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-[500] font-serif text-text">Role Depth, Clearances &amp; Portfolio Health</h1>
          <p className="text-xs text-text-muted">
            Technologies &amp; outside threads (HH5/HH6), fault logs (TS3), clearances (CD12), private grievances (ST4), and division coverage (B1).
          </p>
        </div>
        <button
          type="button"
          onClick={downloadCsv}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface text-xs text-text hover:bg-surface-hover"
        >
          <Download size={13} /> Export CSV
        </button>
      </div>

      {msg && <p className="text-xs text-archive-green">{msg}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="p-4 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <Layers size={13} /> Portfolio Health &amp; Division Coverage (C1 / B1)
          </h2>
          <p className="text-lg font-mono tabular-nums text-text">
            {health}/100 <span className="text-xs font-sans text-text-muted">active portfolio health</span>
          </p>
          <ul className="space-y-1 text-xs">
            {divMatrix.slice(0, 6).map((d) => (
              <li key={d.division} className="flex justify-between font-mono text-text-muted">
                <span>{d.division}</span>
                <span className="text-text">{d.count} staff</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="p-4 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Technologies &amp; Outside Threads (HH5 / HH6)
          </h2>
          {techs.length === 0 && threads.length === 0 ? (
            <p className="text-xs text-text-muted">No technologies or outside collaboration threads logged yet.</p>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {techs.map((t) => (
                <li key={t.id} className="flex justify-between">
                  <span className="text-text font-medium">{t.title}</span>
                  <span className="font-mono text-text-muted">TRL {t.trl} · {t.division_code}</span>
                </li>
              ))}
              {threads.map((th) => (
                <li key={th.id} className="flex justify-between">
                  <span className="text-text">{th.partner_name} ({th.stage})</span>
                  <span className="font-mono text-text-muted">
                    {isThreadIdle(th.last_contact_on, todayIso) ? 'Idle 21d+' : th.last_contact_on}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-4 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <Wrench size={13} /> Equipment Fault Log (TS3)
          </h2>
          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              if (!faultEquip || !faultText.trim()) return;
              try {
                await reportEquipmentFault(faultEquip, faultText.trim());
                setFaultText('');
                setMsg('Fault logged.');
                await load();
              } catch (err) {
                setMsg(errText(err));
              }
            }}
            className="flex gap-2"
          >
            <select value={faultEquip} onChange={(e) => setFaultEquip(e.target.value)} required className="px-2 py-1 rounded border border-border bg-background text-xs text-text">
              <option value="">Instrument…</option>
              {equipment.slice(0, 40).map((eq) => (
                <option key={eq.UInsID} value={eq.UInsID}>{eq.Name}</option>
              ))}
            </select>
            <input type="text" value={faultText} onChange={(e) => setFaultText(e.target.value)} placeholder="Fault summary" required className="flex-1 px-2 py-1 rounded border border-border bg-background text-xs text-text" />
            <button type="submit" className="px-3 py-1 rounded bg-terracotta text-ivory text-xs font-semibold">Log</button>
          </form>
          <ul className="space-y-1 text-xs">
            {faults.map((f) => (
              <li key={f.id} className="flex justify-between">
                <span className="text-text">{f.equipment_id}: {f.fault_summary}</span>
                <span className="font-mono text-text-muted">{f.status}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="p-4 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <Shield size={13} /> No-Dues (CD12) &amp; Private Grievance (ST4)
          </h2>
          <div className="flex items-center justify-between text-xs">
            <span className="text-text-muted">{noDues.length} clearance record(s)</span>
            <button
              type="button"
              onClick={async () => {
                if (!user) return;
                try {
                  await requestNoDues();
                  setMsg('No-Dues clearance started.');
                  await load();
                } catch (err) {
                  setMsg(errText(err));
                }
              }}
              className="px-2.5 py-1 rounded border border-border text-text hover:bg-surface-hover"
            >
              Start No-Dues
            </button>
          </div>
          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              if (grievSummary.trim().length < 10) return;
              try {
                await submitPrivateGrievance(grievSummary.trim());
                setGrievSummary('');
                setMsg('Private grievance submitted confidentially.');
              } catch (err) {
                setMsg(errText(err));
              }
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={grievSummary}
              onChange={(e) => setGrievSummary(e.target.value)}
              placeholder="Confidential grievance (10+ chars)…"
              className="flex-1 px-2 py-1 rounded border border-border bg-background text-xs text-text"
            />
            <button type="submit" className="px-3 py-1 rounded border border-border text-xs text-text hover:bg-surface-hover">Submit</button>
          </form>
        </Card>
      </div>

      <MfaEnrollmentCard />
    </div>
  );
}
