import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, CheckCircle2, Search } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useHome } from '../../contexts/HomeContext';
import { supabase } from '../../utils/supabaseClient';
import { Card } from '../../components/ui/Cards';
import { Pager, usePager } from '../../components/ui/Pager';
import { LivingBriefHeader } from '../../components/dashboard/LivingBriefHeader';
import { InstituteSummaryStrip } from '../../components/dashboard/InstituteSummaryStrip';
import { Sparkline } from '../../components/viz/Sparkline';
import { DoFirstStrip } from '../../components/home/common/DoFirstStrip';
import { TodoIncomplete } from '../../components/home/common/TodoIncomplete';
import { DelegationDialCard } from '../../components/home/director/DelegationDialCard';
import { DirectorWatchCard } from '../../components/home/stage5/Stage5Cards';
import { HqLettersBlock } from '../../components/home/leaders/HqLettersBlock';
import { BriefingBlock } from '../../components/home/leaders/BriefingBlock';
import { LookAheadBlock } from '../../components/home/leaders/LookAheadBlock';
import { ArrangeableCards } from '../../components/home/common/ArrangeableCards';
import { directorGreeting, needsAttention } from '../../lib/home/division';
import { loadMetricValue } from '../../lib/metrics/api';
import { ExplainButton } from '../../components/ExplainButton';

interface DivisionRollupRow {
  div_code: string;
  div_name: string;
  staff_count: number;
  active_projects: number;
  late_projects: number;
  vacant_posts: number;
}

export function DirectorView() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { divisions, staff, projects, equipment, meetings } = useData();
  const { ownStaff, todayIso, todo, todoReady, todoIncomplete, registerClaimedKeys } = useHome();
  const [query, setQuery] = useState('');
  const [rollup, setRollup] = useState<DivisionRollupRow[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!supabase) return;
    supabase.rpc('division_rollup').then(({ data, error }) => {
      if (cancelled || error || !Array.isArray(data)) return;
      setRollup(
        (data as Record<string, unknown>[]).map((r) => ({
          div_code: String(r.div_code ?? ''),
          div_name: String(r.div_name ?? ''),
          staff_count: Number(r.staff_count ?? 0),
          active_projects: Number(r.active_projects ?? 0),
          late_projects: Number(r.late_projects ?? 0),
          vacant_posts: Number(r.vacant_posts ?? 0),
        })),
      );
    });
    return () => { cancelled = true; };
  }, []);

  const computedRollup = useMemo<DivisionRollupRow[]>(() => {
    if (rollup && rollup.length > 0) return rollup;
    return divisions.map((d) => {
      const divProj = projects.filter((p) => p.DivisionCode === d.divCode);
      return {
        div_code: d.divCode,
        div_name: d.divName,
        staff_count: staff.filter((s) => s.Division === d.divCode).length,
        active_projects: divProj.filter((p) => p.ProjectStatus === 'Active').length,
        late_projects: divProj.filter((p) => needsAttention(p, todayIso).reasons.includes('Behind schedule')).length,
        vacant_posts: 0,
      };
    });
  }, [rollup, divisions, projects, staff, todayIso]);

  const exceptionDivisions = useMemo(
    () => computedRollup.filter((d) => d.late_projects > 0 || d.vacant_posts > 0),
    [computedRollup],
  );

  // Priorities have their own strip above.
  const waiting = useMemo(() => todo.filter((i) => i.group !== 'senior'), [todo]);
  const decisions = usePager(waiting, 5);
  useEffect(() => {
    registerClaimedKeys(decisions.rows.map((i) => i.id));
  }, [decisions.rows, registerClaimedKeys]);

  const activeProjects = useMemo(() => projects.filter((p) => p.ProjectStatus === 'Active'), [projects]);
  const projectSeries = useMemo(() => {
    const years = projects
      .map((p) => Number(p.StartDate?.slice(0, 4)))
      .filter((y) => Number.isFinite(y) && y >= 2000 && y <= 2100);
    if (years.length === 0) return [];
    const maxYear = Math.max(...years);
    const buckets: number[] = [];
    for (let y = maxYear - 5; y <= maxYear; y++) {
      buckets.push(years.filter((v) => v === y).length);
    }
    return buckets;
  }, [projects]);
  // The money numbers come from the metric registry, so this screen, the
  // Research Council pack and Ask SURYA quote the same figure.
  // Each figure shows as soon as its own request settles: undefined = loading,
  // null = failed or no data.
  const [money, setMoney] = useState<{ active?: number | null; outlay?: number | null; usedPct?: number | null }>({});
  useEffect(() => {
    let live = true;
    const load = (key: string, field: 'active' | 'outlay' | 'usedPct') => {
      void loadMetricValue(key)
        .catch(err => { console.error(`Metric ${key} failed`, err); return null; })
        .then(v => { if (live) setMoney(m => ({ ...m, [field]: v })); });
    };
    load('projects_active', 'active');
    load('projects_sanctioned_value', 'outlay');
    load('projects_utilisation_pct', 'usedPct');
    return () => { live = false; };
  }, [projects]);
  const operationalEquipment = useMemo(
    () => equipment.filter((e) => !/down|fault|non/i.test(e.WorkingStatus)).length,
    [equipment],
  );
  const upcomingMeetings = useMemo(
    () => meetings.filter((m) => m.meeting_date >= todayIso && m.status === 'Scheduled').slice(0, 5),
    [meetings, todayIso],
  );

  const greeting = directorGreeting(
    ownStaff?.Name ?? user?.email,
    exceptionDivisions.length,
    waiting.length || (todoReady && !todoIncomplete ? 0 : null),
  );

  const onSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (q) navigate(`/ask?q=${encodeURIComponent(q)}`);
  };

  return (
    <div className="space-y-6 pb-12">
      <LivingBriefHeader
        kicker="CSIR-AMPRI · Director's Cockpit"
        sentence={greeting}
        pills={[
          { label: `${computedRollup.length} divisions`, tone: 'neutral', to: '/divisions' },
          { label: `${money.active ?? activeProjects.length} active projects`, tone: 'accent', to: '/projects' },
          {
            label: waiting.length > 0 ? `${waiting.length} waiting on you` : todoReady && !todoIncomplete ? 'Nothing waits for you' : 'Loading your list',
            tone: waiting.length > 0 ? 'warning' : 'neutral',
            to: '/work',
          },
        ]}
      />

      {/* Live server-aggregated KPI strip (SWR cached) */}
      <InstituteSummaryStrip />

      <form onSubmit={onSearchSubmit} className="relative">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ask SURYA institute-wide…"
          aria-label="Ask SURYA institute-wide"
          className="w-full pl-9 pr-3 py-2 rounded-lg border border-border bg-surface text-sm text-text placeholder:text-text-muted outline-none focus:ring-2 focus:ring-focus-blue"
        />
      </form>

      {/* Do first (if any priority pinned) + letters from CSIR HQ (DH5, DH7) */}
      <DoFirstStrip />
      <HqLettersBlock />

      <ArrangeableCards page="director" cards={[
        { id: 'briefing', label: 'What changed', tab: 'Today', node: (<>
      {/* DH13: what changed */}
      <BriefingBlock />
        </>) },
        { id: 'watch', label: 'Watch list', tab: 'Look ahead', node: (<>
      {/* DH13: Director critical briefing & watch list */}
      <DirectorWatchCard />
        </>) },
        { id: 'delegation', label: 'Delegation dial', tab: 'Institute', node: (<>
      {/* DH2 / DH4: Delegation dial & Director flags */}
      <DelegationDialCard />
        </>) },
        { id: 'decisions', label: 'Waiting on your decision', tab: 'Today', node: (<>
      {/* Waiting on your decision */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Waiting on your decision
          </h2>
          <span className="flex items-center gap-3 text-xs text-text-muted">
            <span className="font-mono tabular-nums">{waiting.length}</span>
            <Link to="/work" className="hover:text-text hover:underline">See all</Link>
          </span>
        </div>
        <TodoIncomplete />
        {waiting.length === 0 && todoIncomplete ? null : waiting.length === 0 && !todoReady ? (
          <p className="text-xs text-text-muted">Loading your list…</p>
        ) : waiting.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-text-muted">
            <CheckCircle2 size={16} className="text-archive-green shrink-0" />
            <span>No decisions awaiting Director sign-off right now.</span>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {decisions.rows.map((item, idx) => (
              <li key={item.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text truncate">{item.label}</p>
                  <p className="text-xs text-text-muted truncate">
                    {[item.detail, item.due && `due ${item.due}`, item.daysWaiting !== undefined && `${item.daysWaiting}d waiting`].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <Link
                  to={item.link}
                  className={
                    idx === 0 && decisions.pager.page === 1
                      ? 'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-terracotta hover:bg-terracotta-hover text-ivory text-xs font-semibold shrink-0'
                      : 'inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-text hover:bg-surface-hover shrink-0'
                  }
                >
                  Open <ArrowRight size={13} />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Pager pager={decisions.pager} label="waiting on your decision" />
      </Card>
        </>) },
        { id: 'divisions', label: 'Divisions and my week', tab: 'Today', node: (<>
      {/* Divisions by exception + My week */}
      <div className="grid cols-fit-80 gap-4">
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Divisions by exception
            </h2>
            <Link to="/divisions" className="text-xs text-text-muted hover:text-text hover:underline">
              All ({computedRollup.length})
            </Link>
          </div>
          {exceptionDivisions.length === 0 ? (
            <p className="text-xs text-text-muted">
              All {computedRollup.length} divisions are on track with no late projects.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {exceptionDivisions.slice(0, 6).map((d) => (
                <li key={d.div_code} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs">
                  <Link to={`/divisions?div=${encodeURIComponent(d.div_code)}`} className="font-medium text-text hover:underline truncate">
                    <span className="font-mono text-text-muted mr-1.5">{d.div_code}</span>
                    {d.div_name}
                  </Link>
                  <span className="font-mono tabular-nums text-danger shrink-0">
                    {d.late_projects} late{d.vacant_posts > 0 ? ` · ${d.vacant_posts} vacant` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
              <Building2 size={13} /> My week · chair &amp; committees
            </h2>
            <Link to="/committees" className="text-xs text-text-muted hover:text-text hover:underline">All</Link>
          </div>
          {upcomingMeetings.length === 0 ? (
            <p className="text-xs text-text-muted">No scheduled meetings this week.</p>
          ) : (
            <ul className="space-y-2">
              {upcomingMeetings.map((m) => (
                <li key={m.id} className="flex items-baseline justify-between gap-2 text-xs">
                  <Link to={`/committees/${m.committee_id}/meetings/${m.id}`} className="text-text hover:underline truncate">
                    {m.title}
                  </Link>
                  <span className="font-mono tabular-nums text-text-muted shrink-0">{m.meeting_date}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
        </>) },
        { id: 'lookahead', label: 'Look ahead', tab: 'Look ahead', node: (<>
      {/* DH9 / DH8: next 12 months and the hand-over pack */}
      <LookAheadBlock />
        </>) },
        { id: 'glance', label: 'Institute at a glance', tab: 'Institute', node: (<>
      {/* Institute at a glance — four drillable numbers last per DH1 */}
      <Card className="p-4 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
          Institute at a glance
        </h2>
        <div className="grid cols-fit-32 gap-3">
          <div className="relative">
            <Link to="/projects" className="rounded-lg border border-border p-3 hover:bg-surface-hover transition-colors flex items-end justify-between gap-2">
            <div>
              <div className="text-[11px] text-text-muted">Active projects</div>
              <div className="text-xl font-mono tabular-nums text-text mt-0.5">{money.active === undefined ? '…' : (money.active ?? '—')}</div>
            </div>
            {projectSeries.length >= 2 && (
              <div className="h-7 w-16 shrink-0">
                <Sparkline data={projectSeries} />
              </div>
            )}
          </Link>
            <span className="absolute top-1.5 right-1.5"><ExplainButton page="Director home" metric="active projects" currentValue={money.active ?? '—'} /></span>
          </div>
          <div className="relative">
            <Link to="/portfolio" className="block rounded-lg border border-border p-3 hover:bg-surface-hover transition-colors">
            <div className="text-[11px] text-text-muted">Sanctioned outlay</div>
            <div className="text-xl font-mono tabular-nums text-text mt-0.5">
              {money.outlay === undefined ? '…' : money.outlay === null ? '—' : `₹${(money.outlay / 1e7).toFixed(2)} Cr`}
            </div>
            {money.usedPct != null && (
              <div className="text-[11px] text-text-muted mt-0.5" title="Expenditure recorded over sanctioned cost, active projects with any expenditure">
                {money.usedPct}% used
              </div>
            )}
          </Link>
            <span className="absolute top-1.5 right-1.5"><ExplainButton page="Director home" metric="sanctioned outlay" currentValue={money.outlay == null ? '—' : `₹${(money.outlay / 1e7).toFixed(2)} Cr`} /></span>
          </div>
          <div className="relative">
            <Link to="/staff" className="block rounded-lg border border-border p-3 hover:bg-surface-hover transition-colors">
            <div className="text-[11px] text-text-muted">Verified staff</div>
            <div className="text-xl font-mono tabular-nums text-text mt-0.5">{staff.length}</div>
          </Link>
            <span className="absolute top-1.5 right-1.5"><ExplainButton page="Director home" metric="verified staff" currentValue={staff.length} /></span>
          </div>
          <div className="relative">
            <Link to="/facilities" className="block rounded-lg border border-border p-3 hover:bg-surface-hover transition-colors">
            <div className="text-[11px] text-text-muted">Equipment operational</div>
            <div className="text-xl font-mono tabular-nums text-text mt-0.5">{operationalEquipment}/{equipment.length}</div>
          </Link>
            <span className="absolute top-1.5 right-1.5"><ExplainButton page="Director home" metric="equipment operational" currentValue={`${operationalEquipment}/${equipment.length}`} /></span>
          </div>
        </div>
      </Card>
        </>) },
      ]} />
    </div>
  );
}
