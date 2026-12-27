import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronRight, RefreshCw } from 'lucide-react';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';
import { fetchGoLiveReadinessSummary, type GoLiveReadinessSummary } from '../../lib/admin/readinessApi';
import { friendlyError } from '../../lib/errors';

interface CheckRow {
  key: string;
  label: string;
  detail: string;
  ready: boolean;
  to: string;
  action: string;
}

export function GoLiveReadinessCard() {
  const [summary, setSummary] = useState<GoLiveReadinessSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setSummary(await fetchGoLiveReadinessSummary());
    } catch (e) {
      setError(friendlyError(e, 'Could not load readiness checklist'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <Skeleton className="h-64 w-full" />;
  if (error) {
    return (
      <Card className="p-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-danger">{error}</p>
        <Button size="sm" variant="secondary" onClick={() => void load()}>Retry</Button>
      </Card>
    );
  }
  if (!summary) return null;

  const aparGap = Math.max(0, summary.apar_eligible_staff_count - summary.apar_mapped_in_open_cycle_count);
  const checks: CheckRow[] = [
    {
      key: 'staff-links',
      label: 'Staff logins linked',
      detail: summary.staff_unlinked_login === 0
        ? `All ${summary.staff_total} active staff linked`
        : `${summary.staff_unlinked_login} of ${summary.staff_total} active staff missing a portal login`,
      ready: summary.staff_unlinked_login === 0,
      to: '/data/links',
      action: 'Link people',
    },
    {
      key: 'desks',
      label: 'Operations desks staffed',
      detail: summary.desks_missing_officers === 0
        ? `All ${summary.desks_total} desks have assigned officers`
        : `${summary.desks_missing_officers} of ${summary.desks_total} desks have nobody named`,
      ready: summary.desks_missing_officers === 0,
      to: '/admin/setup',
      action: 'Assign desks',
    },
    {
      key: 'rooms',
      label: 'Bookable rooms, vehicles & guest house',
      detail: summary.active_rooms_count > 0
        ? `${summary.active_rooms_count} active space(s) configured`
        : 'No active rooms added yet — bookings are blocked',
      ready: summary.active_rooms_count > 0,
      to: '/admin/setup',
      action: 'Add rooms',
    },
    {
      key: 'equipment',
      label: 'Instruments have an in-charge',
      detail: summary.equipment_without_in_charge === 0
        ? `All ${summary.equipment_total} instruments assigned`
        : `${summary.equipment_without_in_charge} of ${summary.equipment_total} instruments missing an active in-charge`,
      ready: summary.equipment_without_in_charge === 0,
      to: '/facilities',
      action: 'Assign in-charge',
    },
    {
      key: 'rules',
      label: 'CSIR Rules verified against OMs',
      detail: summary.unverified_csir_rules_count === 0
        ? 'All rules marked verified'
        : `${summary.unverified_csir_rules_count} rule(s) still awaiting OM verification`,
      ready: summary.unverified_csir_rules_count === 0,
      to: '/admin/rules',
      action: 'Review rules',
    },
    {
      key: 'cycle',
      label: 'Open appraisal cycle',
      detail: summary.open_appraisal_cycles_count > 0
        ? `${summary.open_appraisal_cycles_count} active cycle open`
        : 'No open cycle — scientists & Group I–III staff cannot start appraisals',
      ready: summary.open_appraisal_cycles_count > 0,
      to: '/pms/cycles',
      action: 'Manage cycles',
    },
    {
      key: 'apar-mappings',
      label: 'Group I–III APAR officer mappings',
      detail: summary.open_appraisal_cycles_count === 0
        ? `${summary.apar_eligible_staff_count} eligible staff (open a cycle first)`
        : aparGap === 0
          ? `All ${summary.apar_eligible_staff_count} eligible staff mapped`
          : `${aparGap} of ${summary.apar_eligible_staff_count} eligible staff unmapped in open cycle`,
      ready: summary.open_appraisal_cycles_count > 0 && aparGap === 0,
      to: '/apar/admin',
      action: 'Open register',
    },
    {
      key: 'stewards',
      label: 'Data stewards assigned',
      detail: summary.data_stewards_count > 0
        ? `${summary.data_stewards_count} steward assignment(s) active`
        : 'No data stewards assigned for freshness requests',
      ready: summary.data_stewards_count > 0,
      to: '/data',
      action: 'Manage stewards',
    },
    {
      key: 'access-requests',
      label: 'Pending access requests',
      detail: summary.pending_access_requests_count === 0
        ? 'No pending access requests'
        : `${summary.pending_access_requests_count} user request(s) waiting for review`,
      ready: summary.pending_access_requests_count === 0,
      to: '/admin/access-requests',
      action: 'Review queue',
    },
  ];

  const readyCount = checks.filter((c) => c.ready).length;

  return (
    <Card className="p-0 overflow-hidden">
      <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-text uppercase tracking-wide flex items-center gap-2">
            Go-Live Readiness Checklist
            <Badge variant={readyCount === checks.length ? 'success' : 'warning'}>
              {readyCount} / {checks.length} ready
            </Badge>
          </h2>
          <p className="text-xs text-text-muted mt-0.5">
            One place to see unlinked accounts, empty desks, unverified rules, and missing officer mappings.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => void load()}>
          <RefreshCw size={13} className="mr-1.5" /> Refresh
        </Button>
      </div>

      <ul className="divide-y divide-border">
        {checks.map((c) => (
          <li key={c.key} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              {c.ready ? (
                <CheckCircle2 size={18} className="text-archive-green shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle size={18} className="text-badge-warning-fg shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-medium text-text">{c.label}</p>
                <p className="text-xs text-text-muted">{c.detail}</p>
              </div>
            </div>
            <Link
              to={c.to}
              className="inline-flex items-center gap-1 text-xs font-medium text-terracotta hover:underline shrink-0"
            >
              {c.action} <ChevronRight size={13} />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
