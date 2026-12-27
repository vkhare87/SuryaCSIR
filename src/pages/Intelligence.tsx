import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useData } from '../contexts/DataContext';
import { commercialisationSummary } from '../lib/intelligence/commercialisation';
import { emergingThemes } from '../lib/intelligence/themes';
import { averageImpactFactor } from '../lib/intelligence/impact';
import { PatentPipelineCard } from '../components/PatentPipelineCard';
import { useToast } from '../contexts/ToastContext';
import { Card, Badge, StatCard } from '../components/ui/Cards';
import { InsightsStrip } from '../components/viz/InsightsStrip';
import { formatMetric } from '../lib/metrics/api';
import { DataTable } from '../components/ui/DataTable';
import { EmptyState } from '../components/ui/EmptyState';
import { Button } from '../components/ui/Button';
import { supabase } from '../utils/supabaseClient';
import { mapScientificOutputRow } from '../utils/dataMapper';
import { fetchServerPage, toPrefixTsQuery } from '../lib/data/serverPage';
import { useUrlTab } from '../utils/useUrlTab';
import type { ScientificOutput, IPIntelligence } from '../types';
import type { PubFormState, IPFormState } from '../components/intelligence/IntelligenceModals';
import {
  BarChart3,
  FileText,
  Lightbulb,
  BookOpen,
  Search,
  Filter,
  ExternalLink,
  Award,
  Plus,
} from 'lucide-react';
import { friendlyError } from '../lib/errors';

const IntelligenceModals = lazy(() => import('../components/intelligence/IntelligenceModals'));
const IpProsecutionPanel = lazy(() => import('../components/bd/IpProsecutionPanel').then((m) => ({ default: m.IpProsecutionPanel })));
const INTELLIGENCE_TABS = ['publications', 'ipr', 'prosecution'] as const;
const PUB_PAGE_SIZE = 20;
const NO_PUBLICATIONS: ScientificOutput[] = [];

export default function Intelligence() {
  const data = useData();
  const { ipIntelligence, projects, techTransfers, refreshSlice, isLoading, error } = data;
  const mockScientificOutputs = supabase ? NO_PUBLICATIONS : data.scientificOutputs;
  const toast = useToast();
  const [activeTab, setActiveTab] = useUrlTab(INTELLIGENCE_TABS);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [pubPage, setPubPage] = useState(1);
  const [pubRows, setPubRows] = useState<ScientificOutput[]>([]);
  const [pubTotalCount, setPubTotalCount] = useState(0);
  const [pubTotalAll, setPubTotalAll] = useState(0);
  const [pubAvgIF, setPubAvgIF] = useState<number | null>(null);
  const [pubLoading, setPubLoading] = useState(false);
  const [pubError, setPubError] = useState<string | null>(null);
  const [pubReloadTick, setPubReloadTick] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPubPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  const reloadPubs = useCallback(() => setPubReloadTick((t) => t + 1), []);

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    setPubLoading(true);
    setPubError(null);
    const tsQuery = toPrefixTsQuery(debouncedSearch);
    let query = supabase
      .from('scientific_outputs')
      .select('*', { count: 'exact' })
      .order('year', { ascending: false })
      .order('id', { ascending: true });
    if (tsQuery) query = query.textSearch('search_tsv', tsQuery, { config: 'simple' });
    void fetchServerPage<Record<string, unknown>>(query, { page: pubPage, pageSize: PUB_PAGE_SIZE }).then((res) => {
      if (cancelled) return;
      if (res.error) {
        setPubError(friendlyError(res.error));
        setPubRows([]);
        setPubTotalCount(0);
      } else {
        setPubRows(res.rows.map(mapScientificOutputRow));
        setPubTotalCount(res.totalCount);
      }
      setPubLoading(false);
    });
    return () => { cancelled = true; };
  }, [pubPage, debouncedSearch, pubReloadTick]);

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    void Promise.all([
      supabase.from('scientific_outputs').select('id', { count: 'exact', head: true }),
      supabase.from('scientific_outputs').select('impact_factor').not('impact_factor', 'is', null),
    ]).then(([countRes, ifRes]) => {
      if (cancelled) return;
      if (!countRes.error && typeof countRes.count === 'number') {
        setPubTotalAll(countRes.count);
      }
      if (!ifRes.error && ifRes.data) {
        const vals = (ifRes.data as { impact_factor: number | null }[])
          .map((r) => r.impact_factor)
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        setPubAvgIF(vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0);
      }
    });
    return () => { cancelled = true; };
  }, [pubReloadTick]);

  const commercial = useMemo(
    () => commercialisationSummary(ipIntelligence, projects, techTransfers),
    [ipIntelligence, projects, techTransfers],
  );
  const themes = useMemo(() => emergingThemes(projects).slice(0, 8), [projects]);

  // -------------------------------------------------------------------------
  // Modal state
  // -------------------------------------------------------------------------

  const [pubModalMode, setPubModalMode] = useState<'add' | 'edit' | null>(null);
  const [ipModalMode, setIPModalMode] = useState<'add' | 'edit' | null>(null);
  const [selectedPub, setSelectedPub] = useState<ScientificOutput | null>(null);
  const [selectedIP, setSelectedIP] = useState<IPIntelligence | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Publication form state
  const [pubForm, setPubForm] = useState<PubFormState>({
    title: '',
    authors: '',
    journal: '',
    year: '',
    doi: '',
    impactFactor: '',
    citationCount: '',
    divisionCode: '',
  });

  // IP form state
  const [ipForm, setIPForm] = useState<IPFormState>({
    title: '',
    type: 'Patent',
    status: 'Filed',
    filingDate: '',
    grantDate: '',
    inventors: '',
    divisionCode: '',
  });

  // -------------------------------------------------------------------------
  // Filtered data
  // -------------------------------------------------------------------------

  const filteredPubs = useMemo(() => {
    if (supabase) return pubRows;
    const q = searchTerm.toLowerCase();
    return mockScientificOutputs
      .filter((p) => p.title.toLowerCase().includes(q) || p.authors.some((a) => a.toLowerCase().includes(q)))
      .sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  }, [pubRows, mockScientificOutputs, searchTerm]);

  const filteredIP = useMemo(() => {
    const q = searchTerm.toLowerCase();
    return ipIntelligence.filter((p) => p.title.toLowerCase().includes(q) || p.inventors.some((i) => i.toLowerCase().includes(q)));
  }, [ipIntelligence, searchTerm]);

  const avgImpactFactor = useMemo(
    () => (supabase ? (pubAvgIF ?? 0) : averageImpactFactor(mockScientificOutputs)),
    [pubAvgIF, mockScientificOutputs],
  );
  const totalPublicationsCount = supabase ? pubTotalAll : mockScientificOutputs.length;
  const matchedPublicationsCount = supabase ? pubTotalCount : filteredPubs.length;

  // -------------------------------------------------------------------------
  // Publication CRUD handlers
  // -------------------------------------------------------------------------

  const handlePubSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setIsSaving(true);
    const record = {
      title: pubForm.title,
      authors: pubForm.authors
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      journal: pubForm.journal,
      year: parseInt(pubForm.year, 10),
      doi: pubForm.doi || null,
      impact_factor: pubForm.impactFactor ? parseFloat(pubForm.impactFactor) : null,
      citation_count: pubForm.citationCount ? parseInt(pubForm.citationCount, 10) : null,
      division_code: pubForm.divisionCode,
    };
    if (pubModalMode === 'add') {
      const id = crypto.randomUUID();
      const { error } = await supabase.from('scientific_outputs').insert({ id, ...record });
      if (error) { toast.push(`Save failed: ${friendlyError(error)}`, 'error'); setIsSaving(false); return; }
      toast.push('Publication added', 'success');
    } else if (selectedPub) {
      const { error } = await supabase.from('scientific_outputs').update(record).eq('id', selectedPub.id);
      if (error) { toast.push(`Update failed: ${friendlyError(error)}`, 'error'); setIsSaving(false); return; }
      toast.push('Publication updated', 'success');
    }
    reloadPubs();
    setPubModalMode(null);
    setIsSaving(false);
  };

  const handlePubDelete = async () => {
    if (!supabase || !selectedPub) return;
    setIsSaving(true);
    const { error: delErr } = await supabase.from('scientific_outputs').delete().eq('id', selectedPub.id);
    if (delErr) {
      toast.push(`Delete failed: ${friendlyError(delErr)}`, 'error');
      setIsSaving(false);
      return;
    }
    toast.push('Publication deleted', 'success');
    reloadPubs();
    setPubModalMode(null);
    setDeleteConfirm(false);
    setIsSaving(false);
  };

  // -------------------------------------------------------------------------
  // IP CRUD handlers
  // -------------------------------------------------------------------------

  const handleIPSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setIsSaving(true);
    const record = {
      title: ipForm.title,
      type: ipForm.type,
      status: ipForm.status,
      filing_date: ipForm.filingDate,
      grant_date: ipForm.grantDate || null,
      inventors: ipForm.inventors
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      division_code: ipForm.divisionCode,
    };
    if (ipModalMode === 'add') {
      const id = crypto.randomUUID();
      const { error } = await supabase.from('ip_intelligence').insert({ id, ...record });
      if (error) { toast.push(`Save failed: ${friendlyError(error)}`, 'error'); setIsSaving(false); return; }
      toast.push('IP record added', 'success');
    } else if (selectedIP) {
      const { error } = await supabase.from('ip_intelligence').update(record).eq('id', selectedIP.id);
      if (error) { toast.push(`Update failed: ${friendlyError(error)}`, 'error'); setIsSaving(false); return; }
      toast.push('IP record updated', 'success');
    }
    await refreshSlice('outputs');
    setIPModalMode(null);
    setIsSaving(false);
  };

  const handleIPDelete = async () => {
    if (!supabase || !selectedIP) return;
    setIsSaving(true);
    const { error: delErr } = await supabase.from('ip_intelligence').delete().eq('id', selectedIP.id);
    if (delErr) {
      toast.push(`Delete failed: ${friendlyError(delErr)}`, 'error');
      setIsSaving(false);
      return;
    }
    toast.push('IP record deleted', 'success');
    await refreshSlice('outputs');
    setIPModalMode(null);
    setDeleteConfirm(false);
    setIsSaving(false);
  };

  // -------------------------------------------------------------------------
  // Column definitions
  // -------------------------------------------------------------------------

  const pubColumns = [
    {
      header: 'Title',
      cell: (p: ScientificOutput) => (
        <div className="max-w-md">
          <div className="font-semibold text-text leading-tight">{p.title}</div>
          <div className="text-xs text-text-muted mt-1 italic">
            {p.journal} ({p.year})
          </div>
        </div>
      ),
    },
    {
      header: 'Authors',
      cell: (p: ScientificOutput) => (
        <div className="text-xs text-text-muted">{p.authors.join(', ')}</div>
      ),
    },
    {
      header: 'Metrics',
      cell: (p: ScientificOutput) => (
        <div className="flex gap-2">
          <Badge variant="info">IF: {p.impactFactor}</Badge>
          <Badge variant="neutral">Citations: {p.citationCount}</Badge>
        </div>
      ),
    },
    {
      header: 'DOI',
      cell: (p: ScientificOutput) => (
        <a
          href={`https://doi.org/${p.doi}`}
          target="_blank"
          rel="noreferrer"
          className="text-terracotta hover:underline flex items-center gap-1 text-xs"
          onClick={(e) => e.stopPropagation()}
        >
          <ExternalLink size={12} />
          View
        </a>
      ),
    },
  ];

  const ipColumns = [
    {
      header: 'Intellectual Property',
      cell: (p: IPIntelligence) => (
        <div className="max-w-md">
          <div className="font-semibold text-text leading-tight">{p.title}</div>
          <div className="text-xs text-text-muted mt-1 uppercase tracking-wider">{p.type}</div>
        </div>
      ),
    },
    {
      header: 'Inventors',
      cell: (p: IPIntelligence) => (
        <div className="text-xs text-text-muted">{p.inventors.join(', ')}</div>
      ),
    },
    {
      header: 'Status',
      cell: (p: IPIntelligence) => {
        let variant: 'success' | 'warning' | 'info' | 'neutral' = 'neutral';
        if (p.status === 'Granted') variant = 'success';
        if (p.status === 'Published') variant = 'info';
        if (p.status === 'Filed') variant = 'warning';
        return <Badge variant={variant}>{p.status}</Badge>;
      },
    },
    {
      header: 'Filing Date',
      accessorKey: 'filingDate' as const,
      className: 'text-sm text-text-muted font-mono',
    },
  ];

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-[500] text-text font-serif">Institutional Intelligence</h1>
          <p className="text-text-muted mt-1">Scientific Output & IP Portfolio analysis</p>
        </div>

        <div className="flex bg-surface border border-border p-1 rounded-xl">
          <button
            onClick={() => setActiveTab('publications')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${activeTab === 'publications' ? 'bg-terracotta text-ivory' : 'text-text-muted hover:text-text'}`}
          >
            Publications
          </button>
          <button
            onClick={() => setActiveTab('ipr')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${activeTab === 'ipr' ? 'bg-terracotta text-ivory' : 'text-text-muted hover:text-text'}`}
          >
            IP Intelligence
          </button>
          <button
            onClick={() => setActiveTab('prosecution')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${activeTab === 'prosecution' ? 'bg-terracotta text-ivory' : 'text-text-muted hover:text-text'}`}
          >
            Disclosures &amp; Prosecution
          </button>
        </div>
      </div>

      <InsightsStrip cols={3}>
        <StatCard title="Total Publications" value={totalPublicationsCount} icon={<BookOpen />} />
        <StatCard title="Total IP Assets" value={ipIntelligence.length} icon={<Lightbulb />} />
        <StatCard
          title="Avg Impact Factor"
          value={avgImpactFactor.toFixed(2)}
          valueColor="text-archive-green"
          icon={<Award />}
        />
      </InsightsStrip>

      <InsightsStrip cols={6}>
        <StatCard title="Granted Patents" value={commercial.grantedPatents} icon={<Award />} />
        <StatCard title="Filed Patents" value={commercial.filedPatents} icon={<FileText />} />
        <StatCard title="External Projects" value={commercial.externalProjects} icon={<BarChart3 />} />
        <StatCard title="External Value" value={formatMetric(commercial.externalValue, 'inr')} icon={<Lightbulb />} />
        <StatCard title="Tech Transfers" value={commercial.transferCount} icon={<BarChart3 />} />
        <StatCard title="Transfer Value" value={formatMetric(commercial.transferValueLakhs * 1e5, 'inr')} icon={<Lightbulb />} />
      </InsightsStrip>

      <PatentPipelineCard />

      {themes.length > 0 && (
        <Card className="p-5 space-y-3">
          <h3 className="text-sm font-semibold text-text">Emerging Cross-Division Themes</h3>
          <div className="flex flex-wrap gap-2">
            {themes.map(t => (
              <div key={t.keyword} className="rounded-md border border-border px-3 py-1.5 text-sm">
                <span className="font-medium text-text capitalize">{t.keyword}</span>
                <span className="ml-2 text-xs text-text-muted">
                  {t.recentCount} recent (prior {t.priorCount}) · {t.divisions.join(', ')}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-0 overflow-hidden">
        <div className="p-4 border-b border-border flex flex-col sm:flex-row justify-between items-center gap-4 bg-surface-hover">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4" />
            <input aria-label="Search publications and IP"
              type="text"
              placeholder="Search..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 pr-4 py-2 bg-surface border border-border rounded-lg focus:ring-2 focus:ring-focus-blue outline-none text-sm w-full"
            />
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-text-muted">
              <Filter size={14} />
              Sorted by Latest
            </div>
            {/* Add button */}
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                if (activeTab === 'publications') {
                  setSelectedPub(null);
                  setPubForm({
                    title: '',
                    authors: '',
                    journal: '',
                    year: '',
                    doi: '',
                    impactFactor: '',
                    citationCount: '',
                    divisionCode: '',
                  });
                  setDeleteConfirm(false);
                  setPubModalMode('add');
                } else {
                  setSelectedIP(null);
                  setIPForm({
                    title: '',
                    type: 'Patent',
                    status: 'Filed',
                    filingDate: '',
                    grantDate: '',
                    inventors: '',
                    divisionCode: '',
                  });
                  setDeleteConfirm(false);
                  setIPModalMode('add');
                }
              }}
            >
              <Plus size={14} className="mr-1" />
              Add
            </Button>
          </div>
        </div>

        {activeTab === 'prosecution' ? (
          <div className="p-4">
            <Suspense fallback={<div className="p-6 text-sm text-text-muted">Loading IP workflow…</div>}>
              <IpProsecutionPanel />
            </Suspense>
          </div>
        ) : activeTab === 'publications' ? (
          pubError && pubRows.length === 0 ? (
            <EmptyState
              variant="error"
              title="Couldn't load publications"
              description={pubError}
              className="h-64 m-4"
            />
          ) : !pubLoading && totalPublicationsCount === 0 && !debouncedSearch ? (
            <EmptyState
              icon={BarChart3}
              title="No publications"
              description="Scientific output data hasn't been loaded yet."
              className="h-64 m-4"
            />
          ) : (
            <DataTable
              data={filteredPubs}
              columns={pubColumns}
              keyExtractor={(item) => item.id}
              itemsPerPage={PUB_PAGE_SIZE}
              serverPagination={supabase ? {
                totalCount: pubTotalCount,
                page: pubPage,
                pageSize: PUB_PAGE_SIZE,
                onPageChange: setPubPage,
              } : undefined}
              onRowClick={(pub) => {
                setSelectedPub(pub);
                setPubForm({
                  title: pub.title,
                  authors: pub.authors.join(', '),
                  journal: pub.journal,
                  year: String(pub.year),
                  doi: pub.doi || '',
                  impactFactor: pub.impactFactor != null ? String(pub.impactFactor) : '',
                  citationCount: pub.citationCount != null ? String(pub.citationCount) : '',
                  divisionCode: pub.divisionCode,
                });
                setDeleteConfirm(false);
                setPubModalMode('edit');
              }}
            />
          )
        ) : (
          !isLoading && error && ipIntelligence.length === 0 ? (
            <EmptyState
              variant="error"
              title="Couldn't load IP records"
              description={error}
              className="h-64 m-4"
            />
          ) : ipIntelligence.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No patents or IP records"
              description="IP intelligence data hasn't been loaded yet."
              className="h-64 m-4"
            />
          ) : (
            <DataTable
              data={filteredIP}
              columns={ipColumns}
              keyExtractor={(item) => item.id}
              onRowClick={(ip) => {
                setSelectedIP(ip);
                setIPForm({
                  title: ip.title,
                  type: ip.type,
                  status: ip.status,
                  filingDate: ip.filingDate,
                  grantDate: ip.grantDate || '',
                  inventors: ip.inventors.join(', '),
                  divisionCode: ip.divisionCode,
                });
                setDeleteConfirm(false);
                setIPModalMode('edit');
              }}
            />
          )
        )}

        <div className="p-4 border-t border-border bg-surface text-xs text-text-muted flex items-center gap-2">
          <BarChart3 size={14} />
          {activeTab === 'publications'
            ? `Total ${matchedPublicationsCount} journals matched`
            : `Total ${filteredIP.length} IP records matched`}
        </div>
      </Card>

      {(pubModalMode !== null || ipModalMode !== null) && (
        <Suspense fallback={null}>
          <IntelligenceModals
            pubModalMode={pubModalMode}
            onClosePub={() => setPubModalMode(null)}
            pubForm={pubForm}
            setPubForm={setPubForm}
            onSavePub={handlePubSave}
            onDeletePub={handlePubDelete}
            ipModalMode={ipModalMode}
            onCloseIP={() => setIPModalMode(null)}
            ipForm={ipForm}
            setIPForm={setIPForm}
            onSaveIP={handleIPSave}
            onDeleteIP={handleIPDelete}
            deleteConfirm={deleteConfirm}
            setDeleteConfirm={setDeleteConfirm}
            isSaving={isSaving}
          />
        </Suspense>
      )}
    </div>
  );
}
