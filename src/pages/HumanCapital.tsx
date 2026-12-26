import { useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { DataTable } from '../components/ui/DataTable';
import { Card } from '../components/ui/Cards';
import { Badge } from '../components/ui/Cards';
import { EmptyState } from '../components/ui/EmptyState';
import { EntityLink } from '../components/EntityLink';
import { Search, Filter, Users, Plus, BarChart3, History } from 'lucide-react';
import { useFeatureControls } from '../contexts/FeatureControlContext';
import { FilterChip } from '../components/viz/FilterChip';
import { useChartFilter } from '../utils/useChartFilter';
import { matchesStaffFilter, STAFF_DIM_LABELS } from '../lib/staff/staffFilter';
import { TableSkeleton } from '../components/ui/Skeleton';
import { useCanEdit } from '../lib/permissions/canEdit';
import { StaffFormModal } from '../components/StaffFormModal';
import { EarlierStaffPanel } from '../components/EarlierStaffPanel';
import { useUrlTab } from '../utils/useUrlTab';
import { QuickInspectorSheet, type InspectTarget } from '../components/QuickInspectorSheet';
import type { StaffMember } from '../types';

const STAFF_TABS = ['current', 'earlier'] as const;

export default function HumanCapital() {
  const { staff, divisions, error, isLoading: loading } = useData();
  const { canAccess } = useFeatureControls();
  const { filter, clearFilter } = useChartFilter();
  const { hasPermission } = useAuth();
  const canUpload = hasPermission(['HRAdmin', 'SystemAdmin', 'MasterAdmin']);
  const canEdit = useCanEdit('hr');
  const navigate = useNavigate();
  const [tab, setTab] = useUrlTab(STAFF_TABS);
  const showEarlier = canEdit && tab === 'earlier';
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDivision, setSelectedDivision] = useState<string>('ALL');
  const [showCreate, setShowCreate] = useState(false);
  const [inspected, setInspected] = useState<InspectTarget | null>(null);


  const filteredStaff = useMemo(() => {
    return staff.filter(member => {
      const searchStr = searchTerm.toLowerCase();
      const matchesSearch = 
        (member.Name?.toLowerCase() || '').includes(searchStr) || 
        (member.Designation?.toLowerCase() || '').includes(searchStr) ||
        (member.ID || '').includes(searchTerm);
      
      const matchesDivision = selectedDivision === 'ALL' || member.Division === selectedDivision;
      
      return matchesSearch && matchesDivision && matchesStaffFilter(member, filter);
    });
  }, [staff, searchTerm, selectedDivision, filter]);

  const columns = [
    {
      header: 'Staff ID',
      accessorKey: 'ID' as const,
      className: 'w-24 font-mono text-text-muted',
    },
    {
      header: 'Name & Designation',
      value: (member: StaffMember) => member.Name ?? '',
      cell: (member: StaffMember) => (
        <div>
          <EntityLink kind="staff" id={member.ID} label={member.Name}
            className="font-semibold text-text hover:text-terracotta transition-colors text-left" />
          <div className="text-xs text-text-muted mt-0.5">{member.Designation}</div>
        </div>
      ),
    },
    {
      header: 'Division',
      accessorKey: 'Division' as const,
      cell: (member: StaffMember) => {
        const divInfo = divisions.find(d => d.divCode === member.Division);
        return (
          <Badge variant="info">
            {divInfo ? divInfo.divCode : member.Division}
          </Badge>
        );
      }
    },
    {
      header: 'Group',
      accessorKey: 'Group' as const,
      cell: (member: StaffMember) => (
        <Badge variant={member.Group === 'Scientific' ? 'success' : 'neutral'}>
          {member.Group}
        </Badge>
      )
    },
    {
      header: 'Contact',
      value: (member: StaffMember) => member.Email ?? '',
      cell: (member: StaffMember) => (
        <div className="text-sm">
          <div className="text-terracotta truncate max-w-[200px]" title={member.Email}>{member.Email}</div>
          <div className="text-xs text-text-muted mt-0.5">Ext: {member.Ext}</div>
        </div>
      ),
    }
  ];

  const renderStaffCard = (member: StaffMember) => {
    const divInfo = divisions.find(d => d.divCode === member.Division);
    return (
      <Card className="h-full flex flex-col bg-surface hover:bg-surface-hover hover:border-terracotta/50 transition-colors pointer-events-none group-hover:bg-surface-hover">
        <div className="flex items-start gap-4 mb-4">
          <div className="w-12 h-12 rounded-full bg-terracotta/10 text-terracotta flex items-center justify-center font-bold text-lg shrink-0 ring-4 ring-background">
            {member.Name?.charAt(0) || '?'}
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-bold text-text truncate" title={member.Name}>{member.Name}</h3>
            <div className="text-sm text-terracotta font-medium mt-0.5 truncate">{member.Designation}</div>
          </div>
        </div>
        
        <div className="space-y-3 mt-auto mb-4">
          <div className="flex flex-wrap gap-2">
            <Badge variant="info">
              {divInfo ? divInfo.divCode : member.Division}
            </Badge>
            <Badge variant={member.Group === 'Scientific' ? 'success' : 'neutral'}>
              {member.Group}
            </Badge>
          </div>
        </div>
        
        <div className="pt-4 border-t border-border/50 text-xs text-text-muted space-y-1.5 mt-auto">
          <div className="flex items-center justify-between">
            <span>Staff ID</span>
            <span className="font-mono font-medium text-text">{member.ID}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Email</span>
            <span className="text-terracotta truncate max-w-[150px]" title={member.Email}>{member.Email}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Extension</span>
            <span className="text-text">{member.Ext || 'N/A'}</span>
          </div>
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-[500] text-text font-serif">Human Capital</h1>
          <p className="text-text-muted mt-1">Staff Directory and Division Assignments</p>
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3">
          {canAccess('/staff/analytics') && (
            <Link
              to="/staff/analytics"
              className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-surface border border-border rounded-lg text-sm font-medium text-text hover:bg-surface-hover transition-colors"
            >
              <BarChart3 size={14} /> Analytics
            </Link>
          )}
          {canEdit && (
            <button
              onClick={() => setTab(showEarlier ? 'current' : 'earlier')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-surface border border-border rounded-lg text-sm font-medium text-text hover:bg-surface-hover transition-colors"
            >
              <History size={14} /> {showEarlier ? 'Current staff' : 'Earlier staff'}
            </button>
          )}
          {canEdit && !showEarlier && (
            <button
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-terracotta text-ivory rounded-lg text-sm font-medium hover:bg-terracotta-hover transition-colors"
            >
              <Plus size={14} /> New Staff
            </button>
          )}
          {!showEarlier && <>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4" />
            <input aria-label="Search staff, ID" 
              type="text" 
              placeholder="Search staff, ID..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 pr-4 py-2 bg-surface border border-border rounded-lg focus:ring-2 focus:ring-focus-blue outline-none text-sm w-full sm:w-64"
            />
          </div>
          
          <div className="relative">
            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4" />
            <select aria-label="Filter by division"
              value={selectedDivision}
              onChange={(e) => setSelectedDivision(e.target.value)}
              className="w-full sm:w-auto sm:max-w-xs max-w-full pl-9 pr-8 py-2 bg-surface border border-border rounded-lg focus:ring-2 focus:ring-focus-blue outline-none text-sm appearance-none cursor-pointer"
            >
              <option value="ALL">All Divisions</option>
              {divisions.map(d => (
                <option key={d.divCode} value={d.divCode}>{d.divCode} - {d.divName}</option>
              ))}
            </select>
          </div>
          </>}
        </div>
      </div>

      {showEarlier ? <EarlierStaffPanel table="staff" /> : <>
      <FilterChip filter={filter} onClear={clearFilter} labelMap={STAFF_DIM_LABELS} />

      <Card className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-8">
            <TableSkeleton />
          </div>
        ) : error && staff.length === 0 ? (
          <EmptyState
            variant="error"
            title="Couldn't load staff records"
            description={error}
          />
        ) : staff.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No staff records"
            description="Staff data hasn't been loaded yet."
            action={canUpload ? { label: 'Upload via Data Management', to: '/data' } : undefined}
          />
        ) : (
          <>
            <DataTable
              data={filteredStaff}
              columns={columns}
              keyExtractor={(item) => item.ID}
              onRowClick={(item) => navigate(`/staff/${item.ID}`)}
              onPeekRow={(item) => setInspected({ kind: 'staff', id: item.ID })}
              itemsPerPage={12}
              renderGridItem={renderStaffCard}
              enableColumnVisibility
              tableId="human-capital"
              exportFileName="staff"
              className="border-0 shadow-none bg-transparent"
            />
          </>
        )}
      </Card>
      </>}

      <QuickInspectorSheet target={inspected} onClose={() => setInspected(null)} />

      {canEdit && (
        <StaffFormModal
          isOpen={showCreate}
          onClose={() => setShowCreate(false)}
        />
      )}
    </div>
  );
}
