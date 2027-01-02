import { lazy, Suspense, type ReactNode } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { MyActions } from '../components/MyActions';
import { DataHealthDigest } from '../components/DataHealthDigest';
import { StartIdeaCard } from '../components/proposals/StartIdeaCard';
import { WorkAs } from '../components/home/WorkAs';
import { HomeShell } from '../components/home/HomeShell';
import { KpiSkeleton, TableSkeleton } from '../components/ui/Skeleton';

const DirectorView           = lazy(() => import('./dashboards/DirectorView').then(m => ({ default: m.DirectorView })));
const DivisionHeadView       = lazy(() => import('./dashboards/DivisionHeadView').then(m => ({ default: m.DivisionHeadView })));
const HoDView                = lazy(() => import('./dashboards/HoDView').then(m => ({ default: m.HoDView })));
const ScientistView          = lazy(() => import('./dashboards/ScientistView').then(m => ({ default: m.ScientistView })));
const TechnicianView         = lazy(() => import('./dashboards/TechnicianView').then(m => ({ default: m.TechnicianView })));
const HRAdminView            = lazy(() => import('./dashboards/HRAdminView').then(m => ({ default: m.HRAdminView })));
const FinanceAdminView       = lazy(() => import('./dashboards/FinanceAdminView').then(m => ({ default: m.FinanceAdminView })));
const SystemAdminView        = lazy(() => import('./dashboards/SystemAdminView').then(m => ({ default: m.SystemAdminView })));
const MasterAdminView        = lazy(() => import('./dashboards/MasterAdminView').then(m => ({ default: m.MasterAdminView })));
const StudentView            = lazy(() => import('./dashboards/StudentView').then(m => ({ default: m.StudentView })));
const ProjectStaffView       = lazy(() => import('./dashboards/ProjectStaffView').then(m => ({ default: m.ProjectStaffView })));
const GuestView              = lazy(() => import('./dashboards/GuestView').then(m => ({ default: m.GuestView })));
const PendingAccessView      = lazy(() => import('./dashboards/PendingAccessView').then(m => ({ default: m.PendingAccessView })));
const EmpoweredCommitteeView = lazy(() => import('./dashboards/EmpoweredCommitteeView').then(m => ({ default: m.EmpoweredCommitteeView })));
const PMEView                = lazy(() => import('./dashboards/PMEView').then(m => ({ default: m.PMEView })));
const BDView                 = lazy(() => import('./dashboards/BDView').then(m => ({ default: m.BDView })));

function ViewFallback() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map(i => <KpiSkeleton key={i} />)}
      </div>
      <TableSkeleton />
    </div>
  );
}

export default function Dashboard() {
  const { activeRole } = useAuth();

  // Unified pending-actions inbox above non-redesigned working-role dashboards;
  // all working roles share the two-half CommonDesk shell (CD0).
  const withActions = (view: ReactNode, includeLegacyActions = true) => (
    <HomeShell>
      {/* Only a MasterAdmin sees it. */}
      {(activeRole === 'MasterAdmin' || activeRole === 'HRAdmin' || activeRole === 'SystemAdmin') && <WorkAs />}
      {includeLegacyActions && <MyActions />}
      {/* Renders nothing for roles that cannot author a proposal. */}
      {includeLegacyActions && <StartIdeaCard />}
      {activeRole !== 'MasterAdmin' && <DataHealthDigest />}
      <Suspense fallback={<ViewFallback />}>
        {view}
      </Suspense>
    </HomeShell>
  );

  switch (activeRole) {
    case 'Director':     return withActions(<DirectorView />, false);
    case 'DivisionHead': return withActions(<DivisionHeadView />, false);
    case 'HOD':          return withActions(<HoDView />, false);
    case 'Scientist':    return withActions(<ScientistView />, false);
    case 'Technician':   return withActions(<TechnicianView />, false);
    case 'HRAdmin':      return withActions(<HRAdminView />);
    case 'FinanceAdmin': return withActions(<FinanceAdminView />);
    case 'SystemAdmin':  return withActions(<SystemAdminView />);
    case 'MasterAdmin':  return withActions(<MasterAdminView />);
    case 'Student':      return withActions(<StudentView />, false);
    case 'ProjectStaff': return withActions(<ProjectStaffView />, false);
    case 'Guest':        return <Suspense fallback={<ViewFallback />}><GuestView /></Suspense>;
    case 'DefaultUser':         return <Suspense fallback={<ViewFallback />}><PendingAccessView /></Suspense>;
    case 'EmpoweredCommittee':  return withActions(<EmpoweredCommitteeView />);
    case 'PME':                 return withActions(<PMEView />);
    case 'BD':                  return withActions(<BDView />);
    default:
      return (
        <div className="flex flex-col items-center justify-center h-64 gap-4 text-stone-gray">
          <p className="text-sm font-medium">No dashboard assigned for this account.</p>
          <p className="text-xs">Contact your System Admin to assign a role.</p>
        </div>
      );
  }
}
