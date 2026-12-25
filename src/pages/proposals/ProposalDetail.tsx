import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { refersToStaff } from '../../lib/relations';
import { useProposals } from '../../contexts/ProposalsContext';
import { Card, Badge } from '../../components/ui/Cards';
import { Button } from '../../components/ui/Button';
import { getDownloadUrl } from '../../lib/proposals/storage';
import { openDocumentUrl } from '../../lib/documents/registry';
import { STATUS_LABELS, STATUS_BADGE_VARIANT } from '../../lib/proposals/constants';
import { canEditProposal } from '../../lib/proposals/permissions';
import { ReviewPanel } from '../../components/proposals/ReviewPanel';
import { RubricPanel } from '../../components/proposals/RubricPanel';
import { BudgetLinesEditor } from '../../components/proposals/BudgetLinesEditor';
import { listVersions } from '../../lib/proposals/workspaceApi';
import { diffProposals, type FieldChange } from '../../lib/proposals/versionDiff';
import { HQ_CATEGORIES } from '../../lib/proposals/categories';
import { rupees } from '../../lib/projects/heads';
import { SimilarWorkPanel } from '../../components/SimilarWorkPanel';
import { findComparables } from '../../lib/proposals/comparables';
import { piTrackRecord } from '../../lib/proposals/trackRecord';
import type { Proposal, ProposalDocType } from '../../types/proposal';

const DOC_LABELS: Record<ProposalDocType, string> = {
  signed_proposal: 'Signed proposal',
  om_document: 'OM document',
  quotation: 'Quotation',
  step_scan: 'Review step scan',
  sanction_order: 'Sanction order',
};
import { friendlyError } from '../../lib/errors';

export default function ProposalDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { getProposal } = useProposals();
  const { staff, projects } = useData();
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [error, setError] = useState('');
  const [changes, setChanges] = useState<FieldChange[]>([]);

  const comparables = useMemo(
    () => proposal
      ? findComparables(projects, {
          domainTheme: `${proposal.title} ${proposal.domainTheme}`,
          divisionCode: proposal.divisionCode,
          fundType: proposal.fundType,
        })
      : [],
    [projects, proposal],
  );

  const trackRecord = useMemo(
    () => {
      if (!proposal) return null;
      const pi = { ID: staff.find(s => s.user_id === proposal.piUserId)?.ID ?? '', Name: proposal.piName };
      return piTrackRecord(projects.filter(p => refersToStaff(p.piStaffId, p.PrincipalInvestigator, pi)), proposal.piName, true);
    },
    [projects, proposal, staff],
  );

  const reload = useCallback(async () => {
    if (!id) return;
    try {
      setProposal(await getProposal(id));
    } catch (e) {
      setError(friendlyError(e));
    }
    // A resubmission: show the reviewer what changed since the last submission.
    try {
      const submitted = (await listVersions(id)).filter(v => v.kind === 'submitted');
      setChanges(submitted.length >= 2 ? diffProposals(submitted[1].proposal, submitted[0].proposal) : []);
    } catch {
      setChanges([]);
    }
  }, [id, getProposal]);

  useEffect(() => { reload(); }, [reload]);

  if (error) return <div className="p-6 text-danger">{error}</div>;
  if (!proposal) return <div className="p-6 text-text-muted">Loading…</div>;

  const editable = user ? canEditProposal(user, proposal) : false;
  const category = proposal.track === 'HQ'
    ? HQ_CATEGORIES.find(c => c.code === proposal.categoryCode)?.name ?? proposal.categoryCode ?? '—'
    : proposal.projectCategory;

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs text-text-muted">{proposal.proposalCode}</p>
          <h1 className="text-2xl font-semibold text-text">{proposal.title}</h1>
          {proposal.acronym && <p className="text-text-muted text-sm">({proposal.acronym})</p>}
          {proposal.parentProjectId && (
            <p className="text-sm text-text-muted">
              Follows on from{' '}
              <Link className="text-brand-blue underline" to={`/projects/${encodeURIComponent(proposal.parentProjectId)}?tab=closure`}>
                {projects.find(p => p.ProjectID === proposal.parentProjectId)?.ProjectNo ?? proposal.parentProjectId}
              </Link>
            </p>
          )}
          <div className="mt-2">
            <Badge variant={STATUS_BADGE_VARIANT[proposal.status]}>
              {STATUS_LABELS[proposal.status]}
            </Badge>
          </div>
        </div>
        <div className="flex gap-2">
          {editable && (
            <Button variant="secondary" onClick={() => navigate(`/proposals/${proposal.id}/edit`)}>
              Edit
            </Button>
          )}
        </div>
      </div>

      <Card className="p-4">
        <h2 className="text-sm font-medium text-text mb-3">Summary</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <Row label="PI" value={proposal.piName} />
          <Row label="Division" value={proposal.divisionCode} />
          <Row label="Fund Type" value={proposal.fundType} />
          <Row label="Sponsor" value={`${proposal.sponsorType} — ${proposal.sponsorName}`} />
          <Row label="Track" value={proposal.track === 'HQ' ? 'CSIR HQ scheme' : proposal.track === 'ULIP' ? 'In-house (ULIP)' : '—'} />
          <Row label="Category" value={category} />
          <Row label="Domain" value={proposal.domainTheme} />
          <Row label="Start Date" value={proposal.proposedStartDate} />
          <Row label="Duration" value={`${proposal.proposedDurationMonths} months`} />
          <Row label="Requested Budget" value={rupees(proposal.requestedBudget)} />
          <Row label="TRL" value={`${proposal.currentTrl ?? '-'} → ${proposal.targetTrl ?? '-'}`} />
        </dl>
      </Card>

      {user && <ReviewPanel proposal={proposal} user={user} onChanged={reload} />}

      {changes.length > 0 && (
        <Card className="p-4 space-y-2">
          <h2 className="text-sm font-medium text-text">Changed since the last submission</h2>
          <table className="w-full text-sm">
            <tbody>
              {changes.map(c => (
                <tr key={c.label} className="border-t border-border align-top">
                  <td className="py-1.5 pr-3 text-text-muted w-40">{c.label}</td>
                  <td className="py-1.5 pr-3 text-text-muted whitespace-pre-wrap line-through">{c.before || '—'}</td>
                  <td className="py-1.5 text-text whitespace-pre-wrap">{c.after || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {(proposal.budgetLines ?? []).length > 0 && (
        <Card className="p-4 space-y-2">
          <h2 className="text-sm font-medium text-text">Budget</h2>
          <BudgetLinesEditor lines={proposal.budgetLines ?? []} years={[]} editable={false}
            onAdd={async () => {}} onUpdate={async () => {}} onDelete={async () => {}} />
        </Card>
      )}

      <Card className="p-4 space-y-3">
        <h2 className="text-sm font-medium text-text">Technical</h2>
        <Block label="Abstract"          text={proposal.abstract} />
        <Block label="Problem Statement" text={proposal.problemStatement} />
        <Block label="Objectives"        text={proposal.objectives} />
        <Block label="Expected Outcomes" text={proposal.expectedOutcomes} />
      </Card>

      <SimilarWorkPanel text={`${proposal.title}. ${proposal.abstract}`} />

      <Card className="p-5 space-y-3">
        <h3 className="text-sm font-semibold text-text">Comparable Past Projects</h3>
        {comparables.length === 0 ? (
          <p className="text-sm text-text-muted">No comparable past projects found.</p>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-text-muted">
                <th className="py-1 pr-2">Project</th>
                <th className="py-1 pr-2">Sanctioned</th>
                <th className="py-1 pr-2">Utilized</th>
                <th className="py-1 pr-2">Start</th>
                <th className="py-1 pr-2">Completion</th>
                <th className="py-1">Status</th>
              </tr>
            </thead>
            <tbody>
              {comparables.map(p => (
                <tr key={p.ProjectNo} className="border-t border-border text-text">
                  <td className="py-1.5 pr-2">{p.ProjectName}</td>
                  <td className="py-1.5 pr-2">{p.SanctionedCost}</td>
                  <td className="py-1.5 pr-2">{p.UtilizedAmount}</td>
                  <td className="py-1.5 pr-2">{p.StartDate}</td>
                  <td className="py-1.5 pr-2">{p.CompletioDate}</td>
                  <td className="py-1.5">{p.ProjectStatus}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </Card>

      {trackRecord && (
        <Card className="p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-text">PI Track Record</h3>
            <p className="text-xs text-text-muted">
              Past projects led by {proposal.piName} — facts for context, not a score.
              {' '}{trackRecord.rows.length} project(s), {trackRecord.completedCount} completed,
              {' '}{trackRecord.extendedCount} extended.
            </p>
          </div>
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-text-muted">
                <th className="py-1 pr-2">Project</th>
                <th className="py-1 pr-2">Status</th>
                <th className="py-1 pr-2">Budget used</th>
                <th className="py-1">Extended</th>
              </tr>
            </thead>
            <tbody>
              {trackRecord.rows.map(r => (
                <tr key={r.project.ProjectNo} className="border-t border-border text-text">
                  <td className="py-1.5 pr-2">{r.project.ProjectName}</td>
                  <td className="py-1.5 pr-2">{r.project.ProjectStatus}</td>
                  <td className="py-1.5 pr-2">
                    {r.utilizationPct != null ? `${r.utilizationPct.toFixed(0)}%` : 'no data'}
                  </td>
                  <td className="py-1.5">{r.extended ? r.project.Extension : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Card>
      )}

      {proposal.coPIs && proposal.coPIs.length > 0 && (
        <Card className="p-4">
          <h2 className="text-sm font-medium text-text mb-3">Co-PIs</h2>
          <ul className="text-sm space-y-1">
            {proposal.coPIs.map((c) => <li key={c.staffId}>{c.staffName}</li>)}
          </ul>
        </Card>
      )}

      <RubricPanel proposal={proposal} />

      <Card className="p-4">
        <h2 className="text-sm font-medium text-text mb-3">Documents</h2>
        <ul className="text-sm space-y-1">
          {(proposal.documents ?? []).map((d) => (
            <li key={d.id} className="flex items-center justify-between">
              <span>{DOC_LABELS[d.docType] ?? d.docType} — {d.fileName}</span>
              <button
                className="text-brand-blue underline"
                onClick={async () => {
                  await openDocumentUrl(() => getDownloadUrl(d.storagePath));
                }}
              >Download</button>
            </li>
          ))}
          {(!proposal.documents || proposal.documents.length === 0) && (
            <li className="text-text-muted">No documents uploaded.</li>
          )}
        </ul>
      </Card>

      <Card className="p-4">
        <h2 className="text-sm font-medium text-text mb-3">Status History</h2>
        <ol className="text-sm space-y-2">
          {(proposal.history ?? []).map((h) => (
            <li key={h.id} className="flex items-start gap-3">
              <Badge variant={STATUS_BADGE_VARIANT[h.toStatus]}>{STATUS_LABELS[h.toStatus]}</Badge>
              <div>
                <p className="text-text-muted">{new Date(h.changedAt).toLocaleString('en-IN')}</p>
                {h.payload && Object.keys(h.payload).length > 0 && (
                  <pre className="text-xs text-text-muted whitespace-pre-wrap">
                    {JSON.stringify(h.payload, null, 2)}
                  </pre>
                )}
              </div>
            </li>
          ))}
          {(!proposal.history || proposal.history.length === 0) && (
            <li className="text-text-muted">No status changes yet.</li>
          )}
        </ol>
      </Card>

    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="text-text">{value}</dd>
    </div>
  );
}

function Block({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="text-xs text-text-muted mb-1">{label}</p>
      <p className="text-sm text-text whitespace-pre-wrap">{text || '—'}</p>
    </div>
  );
}
