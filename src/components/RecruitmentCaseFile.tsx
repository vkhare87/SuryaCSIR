import { useCallback, useEffect, useState } from 'react';
import { FolderOpen, X } from 'lucide-react';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { Card } from './ui/Cards';
import { caseFileGaps, fetchCaseFile, linkSelectionMeeting, type CaseFile } from '../lib/recruitment/caseFile';
import { CaseCandidates } from './CaseCandidates';
import { friendlyError } from '../lib/errors';

/** 7.3 EH2: the case dossier of one recruitment drive. */
export function RecruitmentCaseFile({ advtId, onClose }: { advtId: string; onClose: () => void }) {
  const { meetings } = useData();
  const { roles } = useAuth();
  const canLink = roles.includes('HRAdmin') || roles.includes('MasterAdmin') || roles.includes('SystemAdmin');
  const [cf, setCf] = useState<CaseFile | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    fetchCaseFile(advtId).then(setCf, (e) => setError(friendlyError(e)));
  }, [advtId]);
  useEffect(() => { load(); }, [load]);

  const link = async (meetingId: string) => {
    try { await linkSelectionMeeting(advtId, meetingId || null); load(); } catch (e) { setError(friendlyError(e)); }
  };

  const gaps = cf ? caseFileGaps(cf) : [];
  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text flex items-center gap-1.5">
          <FolderOpen size={15} className="text-terracotta" /> Case file
          {cf && <span className="font-mono text-text-muted">{cf.advt.advt_no ?? cf.advt.id}</span>}
        </h3>
        <button type="button" onClick={onClose} aria-label="Close case file" className="text-text-muted hover:text-text"><X size={16} /></button>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
      {!cf ? (!error && <p className="text-xs text-text-muted">Loading…</p>) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <section className="space-y-1">
            <p className="font-semibold text-text-muted uppercase tracking-wider">Posts</p>
            {cf.posts.length === 0 ? <p className="text-text-muted">None listed.</p> : cf.posts.map((p) => {
              const sp = cf.sanctioned.find((s) => s.id === p.sanctioned_post_id);
              const cs = cf.cadre.find((c) => c.sl_no === p.cadre_sl_no);
              return (
                <div key={p.id} className="text-text">
                  <span className="font-mono">{p.post_code ?? p.id}</span> {p.designation} × {p.no_of_positions ?? 1}
                  <span className="text-text-muted"> · {sp ? `sanctioned ${sp.post_code} (${sp.state}${sp.sanction_ref ? `, ${sp.sanction_ref}` : ''})`
                    : cs ? `${cs.post}: ${cs.sanctioned} sanctioned, ${cs.filled} filled, ${cs.vacant} vacant` : 'no sanctioned post'}</span>
                  {p.schedule && <p className="text-text-muted pl-3">{p.schedule}</p>}
                  {cs?.remarks && <p className="text-text-muted pl-3">{cs.remarks}</p>}
                </div>
              );
            })}
            <p className="font-semibold text-text-muted uppercase tracking-wider pt-2">Applications</p>
            <p className="font-mono text-text">
              {Object.entries(cf.applications).map(([k, v]) => `${k} ${v}`).join(' · ') || 'none'}
            </p>
          </section>
          <section className="space-y-1">
            <p className="font-semibold text-text-muted uppercase tracking-wider">Stages and orders</p>
            {cf.events.length === 0 ? <p className="text-text-muted">No stage changes recorded.</p> : cf.events.map((e, i) => (
              <p key={i} className="text-text">
                <span className="font-mono text-text-muted">{e.at.slice(0, 10)}</span> {e.from_stage ? `${e.from_stage} → ` : ''}{e.to_stage}
                {e.document_id && <span className="text-archive-green"> · order attached</span>}
                {e.note && <span className="text-text-muted"> · {e.note}</span>}
              </p>
            ))}
          </section>
          <section className="space-y-1 md:col-span-2">
            <p className="font-semibold text-text-muted uppercase tracking-wider">Selection committee</p>
            {cf.meeting ? (
              <p className="text-text">
                {cf.meeting.title} <span className="font-mono text-text-muted">{cf.meeting.meeting_date}</span>
                <span className="text-text-muted"> · {cf.seats.length} seat(s) · {cf.coi.length} COI declaration(s) you can see</span>
              </p>
            ) : <p className="text-text-muted">Not linked.</p>}
            {canLink && (
              <select value={cf.advt.selection_meeting_id ?? ''} onChange={(e) => void link(e.target.value)} aria-label="Selection meeting"
                className="mt-1 px-2 py-1 rounded-lg border border-border bg-surface text-text">
                <option value="">Link a meeting…</option>
                {meetings.map((m) => <option key={m.id} value={m.id}>{m.meeting_date} · {m.title}</option>)}
              </select>
            )}
          </section>
          <CaseCandidates advtId={advtId} onChanged={load} />
          {gaps.length > 0 && (
            <section className="md:col-span-2 border-t border-border pt-2">
              <p className="font-semibold text-turmeric">Missing from the file</p>
              <ul className="list-disc pl-4 text-text">{gaps.map((g) => <li key={g}>{g}</li>)}</ul>
            </section>
          )}
        </div>
      )}
    </Card>
  );
}
