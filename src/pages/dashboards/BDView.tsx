import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRightLeft, ChevronRight, Cpu, Handshake, ShieldCheck, TrendingUp } from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import { useRules } from '../../contexts/RulesContext';
import { Badge, Card } from '../../components/ui/Cards';
import { KpiCard } from '../../components/ui/KpiCard';
import { InsightsStrip } from '../../components/viz/InsightsStrip';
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

interface RevenueSplitConfig {
  licensing?: { lab_pct?: number; csir_hq_pct?: number; inventor_pool_pct?: number };
  consultancy?: { lab_pct?: number; csir_hq_pct?: number; team_pool_pct?: number };
  testing?: { lab_pct?: number; csir_hq_pct?: number; team_pool_pct?: number };
}

export function BDView() {
  const { mous, techTransfers, ipIntelligence } = useData();
  const { rules } = useRules();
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

  const activeMous = useMemo(() => mous.filter((m) => m.status === 'Active' || m.status === 'Under Renewal'), [mous]);
  const expiringMous = useMemo(() => expiringWithin(mous, 90), [mous]);
  const transferValueLakhs = useMemo(
    () => techTransfers
      .filter((t) => t.status !== 'Terminated')
      .reduce((sum, t) => sum + (t.valueLakhs ?? 0), 0),
    [techTransfers],
  );
  const idleThreads = useMemo(
    () => threads.filter((t) => isThreadIdle(t.last_contact_on, todayIso)),
    [threads, todayIso],
  );
  const highTrlCount = useMemo(() => technologies.filter((t) => t.trl >= 6).length, [technologies]);
  const grantedIpCount = useMemo(() => ipIntelligence.filter((ip) => ip.status === 'Granted').length, [ipIntelligence]);

  const splitRule = ruleOn(rules, RULE.bdRevenueSplitPct);
  const gstRule = ruleOn(rules, RULE.bdGstPct);
  const split = (splitRule?.value ?? {}) as RevenueSplitConfig;

  const servicePendingCount = ecf?.pending_service_payments ?? 0;
  const ipPendingCount = (ecf?.open_idfs ?? 0) + (ecf?.annuities_due_90d ?? 0);
  const underNegotiationCount = techTransfers.filter((t) => t.status === 'Under Negotiation').length;
  const revenuePendingCount = (ecf?.revenue_pending_approvals ?? 0) + (ecf?.pending_milestone_receipts ?? 0) + underNegotiationCount;

  const queue = useMemo(() => [
    ...(expiringMous.length > 0 ? [{
      key: 'mou-expiring',
      count: expiringMous.length as number | null,
      label: 'MoUs expiring within 90 days',
      detail: 'Start renewal review or close out obligations',
      to: '/bd?tab=mous',
    }] : []),
    ...(idleThreads.length > 0 ? [{
      key: 'idle-threads',
      count: idleThreads.length as number | null,
      label: 'Outside collaboration threads idle 21d+',
      detail: 'Log follow-up or advance deal stage in BD hub',
      to: '/bd?tab=pipeline',
    }] : []),
    {
      key: 'services',
      count: servicePendingCount as number | null,
      label: 'Consultancy & testing requests (CNP / TSP)',
      detail: ecf && ecf.service_quoted_inr > 0
        ? `${servicePendingCount} invoiced awaiting payment · ₹${Math.round(ecf.service_quoted_inr / 1000)}k quoted/active`
        : 'Build cost sheets, generate quotations and confirm receipts',
      to: '/bd?tab=services',
    },
    {
      key: 'ip',
      count: ipPendingCount as number | null,
      label: 'Invention disclosures & patent annuities',
      detail: ecf
        ? `${ecf.open_idfs} open IDF(s) · ${ecf.annuities_due_90d} annuity due within 90d`
        : 'Screen IDFs, log FER/hearing/grant events and renewals',
      to: '/bd?tab=ip',
    },
    {
      key: 'transfers',
      count: revenuePendingCount as number | null,
      label: 'Licensing, transfers & revenue sharing',
      detail: ecf
        ? `${underNegotiationCount} under negotiation · ${ecf.pending_milestone_receipts} milestone(s) · ${ecf.revenue_pending_approvals} split(s) pending`
        : 'Track licensing status, royalty schedule and revenue sharing',
      to: '/bd?tab=revenue',
    },
    {
      key: 'schemes',
      count: null as number | null,
      label: 'Manage flexible project schemes & category codes',
      detail: 'Add or update GAP, FTT, FBR, SSP, CNP, CLP, TSP with justification',
      to: '/bd?tab=schemes',
    },
  ], [expiringMous.length, idleThreads.length, servicePendingCount, ipPendingCount, revenuePendingCount, underNegotiationCount, ecf]);

  return (
    <div className="space-y-8 pb-12">
      <div>
        <h1 className="text-3xl font-[500] text-text uppercase tracking-tight font-serif">
          Business Development Desk
        </h1>
        <p className="text-text-muted mt-1 text-sm font-medium">
          Partnerships, technology transfer, IP commercialization and external R&amp;D intake
        </p>
      </div>

      <InsightsStrip cols={4}>
        <KpiCard
          to="/partnerships"
          label="Active MoUs"
          value={activeMous.length}
          icon={<Handshake size={18} />}
          sublabel={expiringMous.length > 0 ? `${expiringMous.length} expiring in 90d` : 'All current'}
        />
        <KpiCard
          to="/partnerships"
          label="Transfer Value"
          value={`₹${transferValueLakhs.toLocaleString('en-IN')} L`}
          icon={<ArrowRightLeft size={18} />}
          sublabel={`${techTransfers.length} agreement(s)`}
        />
        <KpiCard
          to="/bd?tab=technologies"
          label="Technologies"
          value={technologies.length}
          icon={<Cpu size={18} />}
          sublabel={`${highTrlCount} at TRL 6+`}
        />
        <KpiCard
          to="/intelligence"
          label="IP Portfolio"
          value={ipIntelligence.length}
          icon={<ShieldCheck size={18} />}
          sublabel={`${grantedIpCount} granted`}
        />
      </InsightsStrip>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-0 overflow-hidden lg:col-span-2">
          <div className="px-6 py-4 border-b border-border flex items-center justify-between">
            <h2 className="text-base font-semibold text-text-muted uppercase tracking-wide">BD work queue</h2>
            <Link to="/bd" className="text-xs text-brand-blue hover:underline">Open BD Hub</Link>
          </div>
          <ul className="divide-y divide-border">
            {queue.map((item) => (
              <li key={item.key}>
                <Link to={item.to} className="flex items-center gap-4 px-6 py-4 hover:bg-surface-hover transition-colors">
                  <span className="w-10 text-right text-2xl font-[500] font-serif text-text tabular-nums">
                    {item.count !== null ? item.count : '→'}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-text">{item.label}</span>
                    <span className="block text-xs text-text-muted">{item.detail}</span>
                  </span>
                  <ChevronRight size={16} className="text-text-muted shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
              <TrendingUp size={13} /> Prescribed CSIR Rules
            </h2>
            {splitRule && (
              <Badge variant={splitRule.verified ? 'success' : 'warning'}>
                {splitRule.verified ? 'Verified' : 'Verify OM'}
              </Badge>
            )}
          </div>
          <p className="text-xs text-text-muted">
            Revenue sharing and overhead rates follow <span className="font-mono">csir_rules</span> (effective-dated).
          </p>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between border-t border-border pt-2">
              <dt className="text-text-muted">Licensing split</dt>
              <dd className="font-mono text-text">
                {split.licensing
                  ? `${split.licensing.inventor_pool_pct ?? 0}/${split.licensing.lab_pct ?? 0}/${split.licensing.csir_hq_pct ?? 0}`
                  : 'See rules'}
              </dd>
            </div>
            <div className="flex justify-between border-t border-border pt-2">
              <dt className="text-text-muted">Consultancy split</dt>
              <dd className="font-mono text-text">
                {split.consultancy
                  ? `${split.consultancy.team_pool_pct ?? 0}/${split.consultancy.lab_pct ?? 0}/${split.consultancy.csir_hq_pct ?? 0}`
                  : 'See rules'}
              </dd>
            </div>
            <div className="flex justify-between border-t border-border pt-2">
              <dt className="text-text-muted">Commercial GST</dt>
              <dd className="font-mono text-text">{gstRule?.value != null ? `${String(gstRule.value)}%` : '—'}</dd>
            </div>
          </dl>
          <p className="text-[11px] text-text-muted pt-1">
            Order: Team or Inventor / Lab / CSIR HQ. Admins update official ratios in CSIR Rules.
          </p>
        </Card>
      </div>
    </div>
  );
}
