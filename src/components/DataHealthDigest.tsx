import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Activity, ChevronRight } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useData, useDataLoading } from '../contexts/DataContext';
import { usePMS } from '../contexts/PMSContext';
import { Card, Badge } from './ui/Cards';
import { Pager, usePager } from './ui/Pager';
import { ACCESS_MAP } from '../constants/access';
import type { Role } from '../types';
import { instituteFreshness } from '../lib/divisions/freshness';
import { domainUploadLedger } from '../lib/divisions/uploadFreshness';
import { buildDataHealthDigest, buildUploadRecencyDigest, sortAndCap, type DigestSeverity } from '../lib/digest/dataHealth';
import { buildExecutiveDigest } from '../lib/digest/executive';
import { buildPmsDigest } from '../lib/digest/pms';

const SEVERITY_BADGE: Record<DigestSeverity, { label: string; variant: 'danger' | 'warning' | 'info' }> = {
  urgent: { label: 'Urgent', variant: 'danger' },
  warning: { label: 'Stale', variant: 'warning' },
  info: { label: 'Gaps', variant: 'info' },
};

const DATA_WATCHERS = new Set<Role>(['Director', 'DivisionHead', 'HOD', ...ACCESS_MAP['/data']]);

/** Data-freshness digest for steward roles. Renders nothing when there's
 * nothing to flag, so it stays out of the way on healthy dashboards. */
export function DataHealthDigest() {
  const { user, divisionCode } = useAuth();
  const data = useData();
  const dataLoading = useDataLoading();
  const { evaluations, reports } = usePMS();

  // The checks read almost every table, and this sits on every home page:
  // touch the data only for a role that can get an item from it.
  const watched = user && DATA_WATCHERS.has(user.activeRole) ? data : null;

  const items = useMemo(() => {
    if (!user) return [];
    const pms = buildPmsDigest(user.activeRole, user.id, evaluations, reports);
    if (!watched) return sortAndCap(pms);
    const {
      divisions, staff, projects, scientificOutputs, ipIntelligence, mous, techTransfers, phDStudents, phdMilestones,
      vacancyAdvertisements, importEvents, equipment, projectStaff, contractStaff, dataStewards,
    } = watched;
    const freshness = instituteFreshness(divisions, {
      staff, projects, scientificOutputs, ipIntelligence, mous, techTransfers, phDStudents,
    });
    const uploadLedger = domainUploadLedger(importEvents, dataStewards);
    return sortAndCap([
      ...buildExecutiveDigest(user.activeRole, divisionCode, { projects, phdMilestones, vacancyAdvertisements }),
      ...buildDataHealthDigest(user.activeRole, divisionCode, freshness),
      ...buildUploadRecencyDigest(user.activeRole, uploadLedger, {
        staff: staff.length, divisions: divisions.length, projects: projects.length, projectStaff: projectStaff.length,
        phd: phDStudents.length, equipment: equipment.length, contractStaff: contractStaff.length,
      }),
      ...pms,
    ]);
  }, [user, divisionCode, watched, evaluations, reports]);

  const { rows, pager } = usePager(items, 3);

  // Checks on half-loaded tables would report gaps that are not there.
  if (dataLoading || items.length === 0) return null;

  return (
    <Card className="p-5">
      <div className="flex items-center gap-2 mb-3">
        <Activity size={16} className="text-brand-blue" />
        <h2 className="text-sm font-semibold">Needs Attention</h2>
        <Badge variant="warning">{items.length}</Badge>
      </div>
      <ul className="divide-y divide-border">
        {rows.map(item => (
          <li key={item.id}>
            <Link to={item.href} className="flex items-center gap-3 py-2.5 group">
              <Badge variant={SEVERITY_BADGE[item.severity].variant}>
                {SEVERITY_BADGE[item.severity].label}
              </Badge>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate group-hover:text-brand-blue transition-colors" title={item.title}>{item.title}</p>
                <p className="text-xs text-text-muted truncate" title={item.detail}>{item.detail}</p>
              </div>
              <ChevronRight size={14} className="text-text-muted shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
      <Pager pager={pager} label="needs attention" className="pt-2" />
    </Card>
  );
}
