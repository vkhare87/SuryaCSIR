import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRightLeft, Cpu, Handshake, ShieldCheck, TrendingUp } from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import { useRules } from '../../contexts/RulesContext';
import { Badge, Card } from '../../components/ui/Cards';
import { Skeleton } from '../../components/ui/Skeleton';
import { InsightsStrip } from '../../components/viz/InsightsStrip';
import { KpiTile } from '../../components/viz/KpiTile';
import { BusinessCaseChainCard } from '../../components/projects/BusinessCaseChainCard';
import { ProjectSchemesPanel } from '../../components/admin/ProjectSchemesPanel';
import { expiringWithin } from '../../lib/partnerships/expiry';
import { isThreadIdle } from '../../lib/home/stage6';
import { RULE, ruleOn } from '../../lib/rules/csirRules';
import {
  fetchAllOpenThreads,
  fetchAllTechnologies,
  type InstituteOutsideThread,
  type InstituteTechnology,
} from '../../lib/bd/schemesApi';
import { fetchBdEcfSummary, type BdEcfSummary } from '../../lib/bd/commercializationApi';
import { formatMetric } from '../../lib/metrics/api';

const ClientsCrmPanel = lazy(() => import('../../components/bd/ClientsCrmPanel').then((m) => ({ default: m.ClientsCrmPanel })));
const DealPipelinePanel = lazy(() => import('../../components/bd/DealPipelinePanel').then((m) => ({ default: m.DealPipelinePanel })));
const MouLifecyclePanel = lazy(() => import('../../components/bd/MouLifecyclePanel').then((m) => ({ default: m.MouLifecyclePanel })));
const TechnologyCatalogPanel = lazy(() => import('../../components/bd/TechnologyCatalogPanel').then((m) => ({ default: m.TechnologyCatalogPanel })));
const ServiceRequestsPanel = lazy(() => import('../../components/bd/ServiceRequestsPanel').then((m) => ({ default: m.ServiceRequestsPanel })));
const CommercializationRevenuePanel = lazy(() => import('../../components/bd/CommercializationRevenuePanel').then((m) => ({ default: m.CommercializationRevenuePanel })));
const IpProsecutionPanel = lazy(() => import('../../components/bd/IpProsecutionPanel').then((m) => ({ default: m.IpProsecutionPanel })));

type Tab = 'overview' | 'clients' | 'pipeline' | 'mous' | 'technologies' | 'services' | 'revenue' | 'ip' | 'schemes';
const TABS: Tab[] = ['overview', 'clients', 'pipeline', 'mous', 'technologies', 'services', 'revenue', 'ip', 'schemes'];

export default function BDWorkspace() {
  const { mous, techTransfers, ipIntelligence } = useData();
  const { rules } = useRules();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab') ?? '';
  const tab: Tab = (TABS as string[]).includes(rawTab) ? (rawTab as Tab) : 'overview';
  const setTab = (next: Tab) => setParams((p) => {
    const u = new URLSearchParams(p);
    u.set('tab', next);
    return u;
  }, { replace: true });

  const [technologies, setTechnologies] = useState<InstituteTechnology[]>([]);
  const [threads, setThreads] = useState<InstituteOutsideThread[]>([]);
  const [ecf, setEcf] = useState<BdEcfSummary | null>(null);
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  useEffect(() => {
    let cancelled = false;
    fetchAllTechnologies().then((r) => { if (!cancelled) setTechnologies(r); }, () => {});
    fetchAllOpenThreads().then((r) => { if (!cancelled) setThreads(r); }, () => {});
    fetchBdEcfSummary().then((r) => { if (!cancelled) setEcf(r); }, () => {});
    return () => { cancelled = true; };
  }, []);

  const expiringMous = useMemo(() => expiringWithin(mous, 90), [mous]);
  const totalValueLakhs = useMemo(
    () => techTransfers
      .filter((t) => t.status !== 'Terminated')
      .reduce((sum, t) => sum + (t.valueLakhs ?? 0), 0),
    [techTransfers],
  );
  const idleThreads = useMemo(
    () => threads.filter((t) => isThreadIdle(t.last_contact_on, todayIso)),
    [threads, todayIso],
  );

  const revenueRule = ruleOn(rules, RULE.bdRevenueSplitPct);
  const overheadRule = ruleOn(rules, RULE.bdOverheadPct);
  const gstRule = ruleOn(rules, RULE.bdGstPct);

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-[500] font-serif text-text flex items-center gap-2">
            <TrendingUp size={22} className="text-terracotta" /> Business Development Hub
          </h1>
          <p className="text-sm text-text-muted mt-1">
            Client CRM, deal pipeline, MoUs, technology catalog, consultancy/testing cost sheets, revenue sharing, IP prosecution, and CSIR scheme codes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setTab('revenue')}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text hover:bg-surface-hover"
        >
          <Handshake size={14} /> Licensing &amp; Transfers
        </button>
      </div>

      <div className="border-b border-border flex flex-wrap gap-5" role="tablist" aria-label="BD Hub sections">
        {([
          ['overview', 'Overview'],
          ['clients', 'Clients & CRM'],
          ['pipeline', `Deal Pipeline (${threads.length})`],
          ['mous', `MoUs & Agreements (${mous.length})`],
          ['technologies', `Technology Catalog (${technologies.length})`],
          ['services', 'Consultancy & Testing'],
          ['revenue', 'Licensing & Revenue'],
          ['ip', 'IP & Patents'],
          ['schemes', 'Schemes & CSIR Rules'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`pb-3 text-sm font-bold transition-colors relative ${tab === key ? 'text-terracotta' : 'text-text-muted hover:text-text'}`}
          >
            {label}
            {tab === key && (
              <span className="absolute bottom-0 left-0 w-full h-0.5 bg-terracotta rounded-t-full" />
            )}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          <InsightsStrip cols={4}>
            <KpiTile
              label="MoUs"
              value={mous.length}
              sublabel={expiringMous.length > 0 ? `${expiringMous.length} expiring <90d` : 'all current'}
              icon={<Handshake size={16} />}
              accent={expiringMous.length > 0 ? 'warning' : 'positive'}
            />
            <KpiTile
              label="Transfer Value"
              value={`₹${totalValueLakhs.toLocaleString('en-IN')} L`}
              sublabel={`${techTransfers.length} agreement(s)`}
              icon={<ArrowRightLeft size={16} />}
              accent="brand"
            />
            <KpiTile
              label="Open Deals"
              value={threads.length}
              sublabel={idleThreads.length > 0 ? `${idleThreads.length} idle 21d+` : 'all active'}
              icon={<Cpu size={16} />}
              accent={idleThreads.length > 0 ? 'warning' : 'neutral'}
            />
            <KpiTile
              label="IP Records"
              value={ipIntelligence.length}
              sublabel={`${ipIntelligence.filter((i) => i.status === 'Granted').length} granted`}
              icon={<ShieldCheck size={16} />}
              accent="positive"
            />
          </InsightsStrip>

          {ecf && (
            <Card className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  External Cash Flow (ECF) Snapshot · FY {ecf.fiscal_year}
                </h2>
                <div className="flex gap-3 text-xs text-text-muted">
                  <span>Open IDFs: <strong className="text-text">{ecf.open_idfs}</strong></span>
                  <span>Annuities due (90d): <strong className={ecf.annuities_due_90d > 0 ? 'text-danger' : 'text-text'}>{ecf.annuities_due_90d}</strong></span>
                </div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg border border-border bg-surface-hover p-3">
                  <div className="text-text-muted">Total ECF Received</div>
                  <div className="text-base font-mono font-semibold text-text mt-0.5">{formatMetric(ecf.total_ecf_received_inr, 'inr')}</div>
                </div>
                <div className="rounded-lg border border-border bg-surface-hover p-3">
                  <div className="text-text-muted">Consultancy &amp; Testing</div>
                  <div className="text-base font-mono font-semibold text-text mt-0.5">{formatMetric(ecf.service_received_inr, 'inr')}</div>
                </div>
                <div className="rounded-lg border border-border bg-surface-hover p-3">
                  <div className="text-text-muted">Licensing Receipts</div>
                  <div className="text-base font-mono font-semibold text-terracotta mt-0.5">{formatMetric(ecf.licensing_received_inr, 'inr')}</div>
                </div>
                <div className="rounded-lg border border-border bg-surface-hover p-3">
                  <div className="text-text-muted">Grant Receipts (FY)</div>
                  <div className="text-base font-mono font-semibold text-text mt-0.5">{formatMetric(ecf.grant_receipts_fy_inr, 'inr')}</div>
                </div>
              </div>
            </Card>
          )}

          <BusinessCaseChainCard />
        </div>
      )}

      {tab === 'clients' && (
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <ClientsCrmPanel />
        </Suspense>
      )}

      {tab === 'pipeline' && (
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <DealPipelinePanel />
        </Suspense>
      )}

      {tab === 'mous' && (
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <MouLifecyclePanel />
        </Suspense>
      )}

      {tab === 'technologies' && (
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <TechnologyCatalogPanel />
        </Suspense>
      )}

      {tab === 'services' && (
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <ServiceRequestsPanel />
        </Suspense>
      )}

      {tab === 'revenue' && (
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <CommercializationRevenuePanel />
        </Suspense>
      )}

      {tab === 'ip' && (
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <IpProsecutionPanel />
        </Suspense>
      )}

      {tab === 'schemes' && (
        <div className="space-y-6">
          <Card className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                CSIR-prescribed BD rules (effective-dated)
              </h2>
              {revenueRule && (
                <Badge variant={revenueRule.verified ? 'success' : 'warning'}>
                  {revenueRule.verified ? 'Verified' : 'Verify OM in Admin > CSIR Rules'}
                </Badge>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="rounded-lg border border-border bg-surface-hover p-3 space-y-1">
                <p className="font-semibold text-text">Revenue sharing (bd.revenue_split_pct)</p>
                <p className="font-mono text-text-muted break-words">
                  {revenueRule ? JSON.stringify(revenueRule.value) : 'Not loaded — see Admin > CSIR Rules'}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface-hover p-3 space-y-1">
                <p className="font-semibold text-text">Default overhead % (bd.overhead_pct)</p>
                <p className="font-mono text-text-muted break-words">
                  {overheadRule ? JSON.stringify(overheadRule.value) : 'Not loaded — see Admin > CSIR Rules'}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface-hover p-3 space-y-1">
                <p className="font-semibold text-text">Commercial GST (bd.gst_pct)</p>
                <p className="font-mono text-text-muted">
                  {gstRule?.value != null ? `${String(gstRule.value)}%` : 'Not loaded'}
                </p>
              </div>
            </div>
          </Card>

          <ProjectSchemesPanel />
        </div>
      )}
    </div>
  );
}
