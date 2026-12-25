import { useState } from 'react';
import { Card } from '../ui/Cards';
import { uploadDocument } from '../../lib/documents/registry';
import {
  reportSafetyIncident,
  updateSafetyIncident,
  type SafetyIncidentRow,
} from '../../lib/home/stage5Api';

const input = 'px-2 py-1 rounded border border-border bg-background text-xs text-text';

interface Props {
  safety: SafetyIncidentRow[];
  isOfficer: boolean;
  divisionCode: string | null;
  run: (fn: () => Promise<void>) => Promise<void>;
  busy: boolean;
}

export function SafetyPanel({ safety, isOfficer, divisionCode, run, busy }: Props) {
  const [loc, setLoc] = useState('');
  const [sev, setSev] = useState<'NEAR_MISS' | 'MINOR' | 'MAJOR'>('NEAR_MISS');
  const [desc, setDesc] = useState('');
  const [equip, setEquip] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [mitigation, setMitigation] = useState<Record<string, string>>({});

  return (
    <Card className="p-4 space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Safety Incidents &amp; Near-Misses</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            let photoId: string | null = null;
            if (photo) {
              const up = await uploadDocument(photo, { entityType: 'safety_incident', entityId: 'new', docType: 'photo', accessTier: 'owner' });
              if (!up.ok) throw new Error(up.error);
              photoId = up.id;
            }
            await reportSafetyIncident(loc, sev, desc, divisionCode, photoId, equip);
            setLoc(''); setDesc(''); setEquip(''); setPhoto(null);
          });
        }}
        className="grid grid-cols-1 sm:grid-cols-6 gap-2 print:hidden"
      >
        <input type="text" value={loc} onChange={(e) => setLoc(e.target.value)} placeholder="Lab / Location" required className={input} />
        <select value={sev} onChange={(e) => setSev(e.target.value as 'NEAR_MISS' | 'MINOR' | 'MAJOR')} className={input}>
          <option value="NEAR_MISS">Near miss</option>
          <option value="MINOR">Minor</option>
          <option value="MAJOR">Major</option>
        </select>
        <input type="text" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What happened…" required className={input} />
        <input type="text" value={equip} onChange={(e) => setEquip(e.target.value)} placeholder="Instrument ID (optional)" className={`${input} font-mono`} />
        <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} aria-label="Photo" className="text-[11px] text-text-muted" />
        <button type="submit" disabled={busy} className="px-3 py-1 rounded bg-terracotta text-ivory text-xs font-semibold">Report</button>
      </form>
      {safety.length === 0 ? <p className="text-xs text-text-muted">No incidents reported.</p> : (
        <ul className="divide-y divide-border text-xs">
          {safety.map((s) => (
            <li key={s.id} className="py-2 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span><span className="font-mono text-text-muted mr-2">{s.severity}</span>{s.location}: {s.description}</span>
                <span className="font-mono text-text-muted">{s.status}</span>
              </div>
              {s.mitigation && <p className="text-[11px] text-text-muted">Action taken: {s.mitigation}</p>}
              {isOfficer && s.status !== 'CLOSED' && (
                <div className="flex gap-2 print:hidden">
                  <input type="text" value={mitigation[s.id] ?? ''} onChange={(e) => setMitigation((m) => ({ ...m, [s.id]: e.target.value }))}
                    placeholder="What was done…" className={`${input} flex-1`} />
                  {s.status === 'OPEN' && (
                    <button type="button" disabled={busy} onClick={() => void run(() => updateSafetyIncident(s.id, 'MITIGATED', mitigation[s.id] ?? ''))}
                      className="px-2 py-0.5 rounded border border-border text-text">Mitigated</button>
                  )}
                  <button type="button" disabled={busy} onClick={() => void run(() => updateSafetyIncident(s.id, 'CLOSED', mitigation[s.id] ?? ''))}
                    className="px-2 py-0.5 rounded border border-border text-archive-green">Close</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
