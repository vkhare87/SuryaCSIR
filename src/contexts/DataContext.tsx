/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, useEffect, useCallback, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import type {
  DivisionInfo,
  StaffMember,
  ProjectInfo,
  ProjectStaff,
  PhDStudent,
  PhDMilestone,
  Equipment,
  Lab,
  ScientificOutput,
  IPIntelligence,
  MoU,
  TechTransfer,
  ContractStaff,
  VacancyAdvertisement,
  VacancyApplication,
  Role,
  Committee,
  CommitteeMember,
  Meeting,
  AgendaItem,
  ActionItem,
  MeetingDocument,
  Ticket,
  TicketResponse,
  TicketEvent,
  HelpdeskRouting,
  CalendarEvent,
  Holiday,
  ImportEvent,
  ContributionRequest,
  DataSteward,
  IdentityLinkGap,
} from '../types';
import { supabase, isProvisioned } from '../utils/supabaseClient';
import {
  mapDivisionRow,
  mapStaffRow,
  mapProjectRow,
  mapProjectStaffRow,
  mapPhDStudentRow,
  mapPhDMilestoneRow,
  mapEquipmentRow,
  mapLabRow,
  mapScientificOutputRow,
  mapIPIntelligenceRow,
  mapMoURow,
  mapTechTransferRow,
  mapContractStaffRow,
  mapVacancyAdvertisementRow,
  mapVacancyApplicationRow,
  mapCommitteeRow,
  mapCommitteeMemberRow,
  mapMeetingRow,
  mapAgendaItemRow,
  mapActionItemRow,
  mapMeetingDocumentRow,
  mapTicketRow,
  mapTicketResponseRow,
  mapTicketEventRow,
  mapHelpdeskRoutingRow,
  mapCalendarEventRow,
  mapHolidayRow,
  mapImportEventRow,
  mapContributionRow,
  mapStewardRow,
} from '../utils/dataMapper';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { useFeatureControls } from './FeatureControlContext';
import { logger } from '../utils/logger';
import { fetchAll, isMissingTable } from '../lib/data/fetchAll';
import { withPostTotals } from '../lib/recruitment/posts';
import { friendlyError } from '../lib/errors';
import { primeDivisionStrength } from '../lib/people/useDivisionStrength';
import type { DivisionStrength } from '../lib/people/api';

// ---------------------------------------------------------------------------
// Client-side division scoping helpers (applied after data load)
// ---------------------------------------------------------------------------

function scopeData<T extends { Division?: string }>(
  items: T[],
  role: Role | null,
  divisionCode: string | null
): T[] {
  if ((role === 'DivisionHead' || role === 'HOD' || role === 'Technician') && divisionCode) {
    return items.filter(item => item.Division === divisionCode);
  }
  return items;
}

function scopeProjects(
  items: ProjectInfo[],
  role: Role | null,
  divisionCode: string | null
): ProjectInfo[] {
  if ((role === 'DivisionHead' || role === 'HOD' || role === 'Technician') && divisionCode) {
    return items.filter(item => item.DivisionCode === divisionCode);
  }
  return items;
}

// ---------------------------------------------------------------------------
// Context types
// ---------------------------------------------------------------------------

export type DataSlice =
  | 'hr'
  | 'projects'
  | 'phd'
  | 'outputs'
  | 'partnerships'
  | 'facilities'
  | 'committees'
  | 'tickets'
  | 'recruitment';

export type LazyDataSlice = DataSlice | 'contributions' | 'calendar' | 'import_events';

type SeqKey = 'startup' | LazyDataSlice | 'holidays';

const ALL_SEQ_KEYS: SeqKey[] = [
  'startup', 'hr', 'projects', 'phd', 'outputs', 'partnerships', 'facilities',
  'committees', 'tickets', 'recruitment', 'contributions', 'calendar', 'holidays', 'import_events',
];

/** Loaded eagerly at sign-in: only tiny startup dictionaries (divisions, holidays, caller's own staff row). */
const CORE_KEYS: SeqKey[] = ['startup'];

/** Fields that load only when a mounted component reads them or calls ensureSliceLoaded(). */
const LAZY_FIELDS = {
  staff: 'hr', earlierStaff: 'hr', contractStaff: 'hr',
  projects: 'projects', projectStaff: 'projects',
  phDStudents: 'phd', phdMilestones: 'phd',
  scientificOutputs: 'outputs', ipIntelligence: 'outputs',
  mous: 'partnerships', techTransfers: 'partnerships',
  equipment: 'facilities', labs: 'facilities',
  vacancyAdvertisements: 'recruitment', vacancyApplications: 'recruitment',
  committees: 'committees', committeeMembers: 'committees', meetings: 'committees',
  agendaItems: 'committees', actionItems: 'committees', meetingDocs: 'committees',
  tickets: 'tickets', ticketResponses: 'tickets', ticketEvents: 'tickets', helpdeskRouting: 'tickets',
  calendarEvents: 'calendar', importEvents: 'import_events',
  contributionRequests: 'contributions', dataStewards: 'contributions',
} as const satisfies Partial<Record<keyof DataContextType, SeqKey>>;

interface TableError { table: string; message: string }

function withKey(set: ReadonlySet<SeqKey>, key: SeqKey, on: boolean): ReadonlySet<SeqKey> {
  if (set.has(key) === on) return set;
  const next = new Set(set);
  if (on) next.add(key); else next.delete(key);
  return next;
}

function createInitialSliceSeq(): Record<SeqKey, number> {
  return Object.fromEntries(ALL_SEQ_KEYS.map(k => [k, 0])) as Record<SeqKey, number>;
}

interface DataContextType {
  divisions: DivisionInfo[];
  currentStaff: StaffMember | null;
  staff: StaffMember[];
  projects: ProjectInfo[];
  projectStaff: ProjectStaff[];
  phDStudents: PhDStudent[];
  phdMilestones: PhDMilestone[];
  /** People who left (archived_on set). `staff` holds only those in service. */
  earlierStaff: StaffMember[];
  contractStaff: ContractStaff[];
  scientificOutputs: ScientificOutput[];
  ipIntelligence: IPIntelligence[];
  mous: MoU[];
  techTransfers: TechTransfer[];
  equipment: Equipment[];
  labs: Lab[];
  vacancyAdvertisements: VacancyAdvertisement[];
  vacancyApplications: VacancyApplication[];
  committees: Committee[];
  committeeMembers: CommitteeMember[];
  meetings: Meeting[];
  agendaItems: AgendaItem[];
  actionItems: ActionItem[];
  meetingDocs: MeetingDocument[];
  tickets: Ticket[];
  ticketResponses: TicketResponse[];
  ticketEvents: TicketEvent[];
  helpdeskRouting: HelpdeskRouting[];
  calendarEvents: CalendarEvent[];
  holidays: Holiday[];
  importEvents: ImportEvent[];
  contributionRequests: ContributionRequest[];
  dataStewards: DataSteward[];
  refreshContributions: () => Promise<void>;
  refreshCalendar: () => Promise<void>;
  refreshHolidays: () => Promise<void>;
  refreshSlice: (slice: DataSlice) => Promise<void>;
  ensureSliceLoaded: (slice: LazyDataSlice) => Promise<void>;
  isLoading: boolean;
  isBackendProvisioned: boolean;
  refreshData: () => Promise<void>;
  saveEquipment: (payload: Record<string, unknown>) => Promise<void>;
  /** Names a person must link to a staff record (admins, Director). */
  identityLinkGaps: () => Promise<IdentityLinkGap[]>;
  /** Link (or, with null, unlink) a name on an output, IP, or staff-keyed table record. */
  setIdentityLink: (kind: string, recordId: string, pos: number | null, staffId: string | null) => Promise<void>;
  /** Re-run the automatic one-match linking; returns the number of names linked. */
  runIdentityAutolink: () => Promise<number>;
  error: string | null;
}

/** Division strength from the post register (division_strength, 20261113000001);
 * the two integers on divisions are no longer read. 0 until HR enters posts. */
function withStrength(divisions: DivisionInfo[], rows: unknown): DivisionInfo[] {
  const strength = new Map(((rows ?? []) as { division_code: string; sanctioned: number; filled: number }[]).map(r => [r.division_code, r]));
  return divisions.map(d => ({
    ...d,
    divSanctionedstrength: strength.get(d.divCode)?.sanctioned ?? 0,
    divCurrentStrength: strength.get(d.divCode)?.filled ?? 0,
  }));
}

interface DataContextInternal extends DataContextType {
  settled: ReadonlySet<SeqKey>;
  /** A slice some component asked for has not answered yet. */
  isSlicePending: boolean;
  /** A table failed on the last load, so an empty list may not be empty. */
  loadFailed: boolean;
  requestSlices: (keys: Iterable<SeqKey>) => void;
}

const DataContext = createContext<DataContextInternal | undefined>(undefined);

// ---------------------------------------------------------------------------
// DataProvider
// ---------------------------------------------------------------------------

export function DataProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, role, divisionCode, roles } = useAuth();
  const { push: pushToast } = useToast();
  const { canAccess } = useFeatureControls();
  const provisioned = isProvisioned();
  const identityKey = isAuthenticated ? (user?.id ?? '__authenticated__') : null;

  // Tables only HR / data-ops pages read: no request at all for a user who
  // cannot open those pages. ProjectStaff keeps contract_staff (RLS: own row)
  // for the "your engagement ends" action. Checked across all assigned roles so
  // switching activeRole in the header does not re-fetch 31 tables over the network.
  const loadRecruitment = canAccess('/recruitment') || (roles ?? []).some(r => ['Director', 'HRAdmin', 'SystemAdmin', 'MasterAdmin'].includes(r));
  const loadDataOps = canAccess('/data') || (roles ?? []).some(r => ['HRAdmin', 'SystemAdmin', 'MasterAdmin', 'PME'].includes(r));
  const loadContracts = loadDataOps || canAccess('/staff/contract') || role === 'ProjectStaff' || (roles ?? []).includes('ProjectStaff');

  const [divisions, setDivisions] = useState<DivisionInfo[]>([]);
  const [currentStaff, setCurrentStaff] = useState<StaffMember | null>(null);
  const [rawStaff, setRawStaff] = useState<StaffMember[]>([]);
  const [rawProjects, setRawProjects] = useState<ProjectInfo[]>([]);
  const [projectStaff, setProjectStaff] = useState<ProjectStaff[]>([]);
  const [phDStudents, setPhDStudents] = useState<PhDStudent[]>([]);
  const [phdMilestones, setPhdMilestones] = useState<PhDMilestone[]>([]);
  const [contractStaff, setContractStaff] = useState<ContractStaff[]>([]);
  const [earlierStaff, setEarlierStaff] = useState<StaffMember[]>([]);
  const [scientificOutputs, setScientificOutputs] = useState<ScientificOutput[]>([]);
  const [ipIntelligence, setIPIntelligence] = useState<IPIntelligence[]>([]);
  const [mous, setMous] = useState<MoU[]>([]);
  const [techTransfers, setTechTransfers] = useState<TechTransfer[]>([]);
  const [rawEquipment, setRawEquipment] = useState<Equipment[]>([]);
  const [labs, setLabs] = useState<Lab[]>([]);
  const [vacancyAdvertisements, setVacancyAdvertisements] = useState<VacancyAdvertisement[]>([]);
  const [vacancyApplications, setVacancyApplications] = useState<VacancyApplication[]>([]);
  const [committees, setCommittees] = useState<Committee[]>([]);
  const [committeeMembers, setCommitteeMembers] = useState<CommitteeMember[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [agendaItems, setAgendaItems] = useState<AgendaItem[]>([]);
  const [actionItems, setActionItems] = useState<ActionItem[]>([]);
  const [meetingDocs, setMeetingDocs] = useState<MeetingDocument[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [ticketResponses, setTicketResponses] = useState<TicketResponse[]>([]);
  const [ticketEvents, setTicketEvents] = useState<TicketEvent[]>([]);
  const [helpdeskRouting, setHelpdeskRouting] = useState<HelpdeskRouting[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [importEvents, setImportEvents] = useState<ImportEvent[]>([]);
  const [contributionRequests, setContributionRequests] = useState<ContributionRequest[]>([]);
  const [dataStewards, setDataStewards] = useState<DataSteward[]>([]);
  const [settled, setSettled] = useState<ReadonlySet<SeqKey>>(() => new Set());
  const [error, setError] = useState<string | null>(null);

  const identityRef = useRef<string | null>(identityKey);
  const authEpochRef = useRef(0);
  const loadSeqRef = useRef(0);
  /** Slices some mounted component has read since this account signed in. */
  const demandedRef = useRef(new Set<SeqKey>());
  const [failedSlices, setFailedSlices] = useState<ReadonlySet<SeqKey>>(() => new Set());
  const failedSlicesRef = useRef<ReadonlySet<SeqKey>>(new Set());
  const settledRef = useRef<ReadonlySet<SeqKey>>(new Set());
  const inFlightRef = useRef<Partial<Record<SeqKey, { epoch: number; promise: Promise<TableError[]> }>>>({});
  const [demanded, setDemanded] = useState<ReadonlySet<SeqKey>>(() => new Set());
  const coreReadyRef = useRef(false);
  const sliceSeqRef = useRef<Record<SeqKey, number>>(createInitialSliceSeq());

  const updateSettled = useCallback((updater: (prev: ReadonlySet<SeqKey>) => ReadonlySet<SeqKey>) => {
    setSettled(prev => {
      const next = updater(prev);
      settledRef.current = next;
      return next;
    });
  }, []);

  const updateFailedSlices = useCallback((updater: (prev: ReadonlySet<SeqKey>) => ReadonlySet<SeqKey>) => {
    setFailedSlices(prev => {
      const next = updater(prev);
      failedSlicesRef.current = next;
      return next;
    });
  }, []);

  const invalidatePending = useCallback(() => {
    authEpochRef.current += 1;
    loadSeqRef.current += 1;
    inFlightRef.current = {};
    for (const k of ALL_SEQ_KEYS) {
      sliceSeqRef.current[k] += 1;
    }
  }, []);

  const resetAll = useCallback(() => {
    setDivisions([]);
    setCurrentStaff(null);
    setRawStaff([]);
    setRawProjects([]);
    setProjectStaff([]);
    setPhDStudents([]);
    setPhdMilestones([]);
    setContractStaff([]);
    setEarlierStaff([]);
    setRawEquipment([]);
    setLabs([]);
    setScientificOutputs([]);
    setIPIntelligence([]);
    setMous([]);
    setTechTransfers([]);
    setVacancyAdvertisements([]);
    setVacancyApplications([]);
    setCommittees([]);
    setCommitteeMembers([]);
    setMeetings([]);
    setAgendaItems([]);
    setActionItems([]);
    setMeetingDocs([]);
    setTickets([]);
    setTicketResponses([]);
    setTicketEvents([]);
    setHelpdeskRouting([]);
    setCalendarEvents([]);
    setHolidays([]);
    setImportEvents([]);
    setContributionRequests([]);
    setDataStewards([]);
    failedSlicesRef.current = new Set();
    setFailedSlices(new Set());
    primeDivisionStrength(null, null);
  }, []);

  useEffect(() => {
    const changed = identityRef.current !== identityKey;
    identityRef.current = identityKey;
    invalidatePending();
    if (changed) {
      demandedRef.current = new Set();
      coreReadyRef.current = false;
      resetAll();
    }
    return () => {
      invalidatePending();
    };
  }, [identityKey, invalidatePending, resetAll]);

  /** Read one slice. `apply` writes it to state; `errors` lists tables that failed. */
  const readSlice = useCallback(async (key: SeqKey): Promise<{ errors: TableError[]; apply: () => void }> => {
    const sb = supabase;
    if (!sb) return { errors: [], apply: () => {} };
    const errors: TableError[] = [];
    // Every read is paged (fetchAll): an unbounded select is capped at
    // db-max-rows silently, and paging needs a stable .order().
    const read = async (table: string, query: Parameters<typeof fetchAll>[0]) => {
      const res = await fetchAll(query);
      // Missing table = migration not applied yet; stay quiet and leave the array empty.
      const quiet = key === 'contributions' && isMissingTable(res.error);
      if (res.error && !quiet) errors.push({ table, message: res.error.message });
      return (res.data ?? []) as any[];
    };
    const all = (table: string, orderBy = 'id') => read(table, sb.from(table).select('*').order(orderBy));

    switch (key) {
      case 'startup': {
        const strengthCall = Promise.resolve(sb.from('division_strength').select('*').order('division_code'));
        primeDivisionStrength(null, strengthCall.then(r => ((r?.data ?? []) as DivisionStrength[]), () => []));
        const ownStaffCall = user?.id
          ? Promise.resolve(sb.from('staff').select('*').eq('user_id', user.id).order('ID').range(0, 0))
          : Promise.resolve({ data: [] as unknown[], error: null as { message: string } | null });
        const [div, hol, ownRes, strength] = await Promise.all([
          all('divisions', 'divCode'),
          read('holidays', sb.from('holidays').select('*').order('holiday_date', { ascending: true }).order('id')),
          ownStaffCall,
          strengthCall,
        ]);
        if (ownRes.error) errors.push({ table: 'staff', message: ownRes.error.message });
        if (strength.error) errors.push({ table: 'division_strength', message: strength.error.message });
        const ownRow = ((ownRes.data ?? []) as unknown[])
          .map(mapStaffRow)
          .find(s => s.user_id === user?.id) ?? null;
        return { errors, apply: () => {
          // Strength comes from the post register (division_strength, 20261113000001),
          // never the two integers kept on divisions: every page reads these fields.
          primeDivisionStrength((strength.data as DivisionStrength[] | null) ?? []);
          setDivisions(withStrength(div.map(mapDivisionRow), strength.data));
          setHolidays(hol.map(mapHolidayRow));
          setCurrentStaff(ownRow);
        } };
      }
      case 'hr': {
        const [stf, contract] = await Promise.all([
          all('staff', 'ID'),
          loadContracts ? read('contract_staff', sb.from('contract_staff').select('*').order('Name').order('id')) : [],
        ]);
        const mappedStaff = stf.filter(r => !r.archived_on).map(mapStaffRow);
        const ownFromAll = user?.id ? mappedStaff.find(s => s.user_id === user.id) ?? null : null;
        return { errors, apply: () => {
          setRawStaff(mappedStaff);
          setEarlierStaff(stf.filter(r => r.archived_on).map(mapStaffRow));
          setContractStaff(contract.map(mapContractStaffRow));
          if (ownFromAll) setCurrentStaff(ownFromAll);
        } };
      }
      case 'projects': {
        const [proj, ps] = await Promise.all([
          read('projects', sb.from('projects').select('*').order('ProjectNo').order('ProjectID')),
          read('project_staff', sb.from('project_staff').select('*').order('ProjectNo').order('StaffName').order('id')),
        ]);
        return { errors, apply: () => {
          setRawProjects(proj.map(mapProjectRow));
          setProjectStaff(ps.filter(r => !r.archived_on).map(mapProjectStaffRow));
        } };
      }
      case 'phd': {
        const [phd, phm] = await Promise.all([all('phd_students', 'EnrollmentNo'), all('phd_milestones')]);
        return { errors, apply: () => {
          setPhDStudents(phd.map(mapPhDStudentRow));
          setPhdMilestones(phm.map(mapPhDMilestoneRow));
        } };
      }
      case 'outputs': {
        const [so, ip] = await Promise.all([all('scientific_outputs'), all('ip_intelligence')]);
        return { errors, apply: () => {
          setScientificOutputs(so.map(mapScientificOutputRow));
          setIPIntelligence(ip.map(mapIPIntelligenceRow));
        } };
      }
      case 'partnerships': {
        const [mou, tt] = await Promise.all([all('mous'), all('tech_transfers')]);
        return { errors, apply: () => {
          setMous(mou.map(mapMoURow));
          setTechTransfers(tt.map(mapTechTransferRow));
        } };
      }
      case 'facilities': {
        // equipment's PK is "UInsID", not id: ordering by a missing column is a 400.
        const [equip, lab] = await Promise.all([all('equipment', 'UInsID'), all('labs')]);
        return { errors, apply: () => {
          setRawEquipment(equip.map(mapEquipmentRow));
          setLabs(lab.map(mapLabRow));
        } };
      }
      case 'committees': {
        const [cmt, cmm, mtg, agi, act, mdc] = await Promise.all([
          all('committees'), all('committee_members'), all('meetings'),
          all('agenda_items'), all('action_items'), all('meeting_documents'),
        ]);
        return { errors, apply: () => {
          setCommittees(cmt.map(mapCommitteeRow));
          setCommitteeMembers(cmm.map(mapCommitteeMemberRow));
          setMeetings(mtg.map(mapMeetingRow));
          setAgendaItems(agi.map(mapAgendaItemRow));
          setActionItems(act.map(mapActionItemRow));
          setMeetingDocs(mdc.map(mapMeetingDocumentRow));
        } };
      }
      case 'tickets': {
        const [tkt, trs, tev, hrt] = await Promise.all([
          read('tickets', sb.from('tickets').select('*').order('created_at', { ascending: false }).order('id')),
          all('ticket_responses'), all('ticket_events'), all('helpdesk_routing'),
        ]);
        return { errors, apply: () => {
          setTickets(tkt.map(mapTicketRow));
          setTicketResponses(trs.map(mapTicketResponseRow));
          setTicketEvents(tev.map(mapTicketEventRow));
          setHelpdeskRouting(hrt.map(mapHelpdeskRoutingRow));
        } };
      }
      case 'recruitment': {
        if (!loadRecruitment) return { errors, apply: () => {} };
        const [va, vp, vapp] = await Promise.all([
          read('vacancy_advertisements', sb.from('vacancy_advertisements').select('*').order('created_at', { ascending: false }).order('id')),
          all('vacancy_posts'),
          read('vacancy_applications', sb.from('vacancy_applications').select('*').order('applied_on', { ascending: false }).order('id')),
        ]);
        return { errors, apply: () => {
          setVacancyAdvertisements(withPostTotals(va.map(mapVacancyAdvertisementRow), vp));
          setVacancyApplications(vapp.map(mapVacancyApplicationRow));
        } };
      }
      case 'contributions': {
        const [cr, ds] = await Promise.all([
          read('contribution_requests', sb.from('contribution_requests').select('*').order('created_at', { ascending: false }).order('id')),
          all('data_stewards'),
        ]);
        return { errors, apply: () => {
          setContributionRequests(cr.map(mapContributionRow));
          setDataStewards(ds.map(mapStewardRow));
        } };
      }
      case 'calendar': {
        const rows = await read('calendar_events', sb.from('calendar_events').select('*').order('event_date', { ascending: true }).order('id'));
        return { errors, apply: () => setCalendarEvents(rows.map(mapCalendarEventRow)) };
      }
      case 'holidays': {
        const rows = await read('holidays', sb.from('holidays').select('*').order('holiday_date', { ascending: true }).order('id'));
        return { errors, apply: () => setHolidays(rows.map(mapHolidayRow)) };
      }
      case 'import_events': {
        if (!loadDataOps) return { errors, apply: () => {} };
        const rows = await read('import_events', sb.from('import_events').select('*').order('uploaded_at', { ascending: false }).order('id'));
        return { errors, apply: () => setImportEvents(rows.map(mapImportEventRow)) };
      }
    }
  }, [loadContracts, loadRecruitment, loadDataOps, user?.id]);

  /** Load slices and mark them settled. Deduplicates overlapping loads per epoch while dropping stale seq results. */
  const loadSlices = useCallback(async (keys: SeqKey[]): Promise<TableError[]> => {
    const epoch = authEpochRef.current;
    const results = await Promise.all(keys.map(key => {
      const existing = inFlightRef.current[key];
      if (existing && existing.epoch === epoch) return existing.promise;

      const seq = ++sliceSeqRef.current[key];
      const promise = (async (): Promise<TableError[]> => {
        let errors: TableError[];
        let apply = () => {};
        try {
          ({ errors, apply } = await readSlice(key));
        } catch (err) {
          errors = [{ table: key, message: err instanceof Error ? err.message : String(err) }];
        }
        if (epoch !== authEpochRef.current) return [];
        if (seq === sliceSeqRef.current[key]) {
          apply();
          updateSettled(prev => {
            const next = new Set(prev);
            next.add(key);
            if (key === 'startup') next.add('holidays');
            return next;
          });
          updateFailedSlices(prev => withKey(prev, key, errors.length > 0));
        }
        return errors;
      })().finally(() => {
        if (inFlightRef.current[key]?.promise === promise) {
          delete inFlightRef.current[key];
        }
      });

      inFlightRef.current[key] = { epoch, promise };
      return promise;
    }));
    return epoch === authEpochRef.current ? results.flat() : [];
  }, [readSlice, updateSettled, updateFailedSlices]);

  const reportTableErrors = useCallback((tableErrors: TableError[]) => {
    if (tableErrors.length === 0) return;
    // Table names go to the log only (SEC-06).
    const summary = `${tableErrors.length} table(s) failed to load.`;
    logger.error('partial_data_load_failed', new Error(summary), { tableErrors });
    pushToast(`${summary} Some figures may be incomplete.`, 'warning');
  }, [pushToast]);

  const loadData = useCallback(async () => {
    if (identityKey !== identityRef.current) return;
    const epoch = authEpochRef.current;
    const loadSeq = ++loadSeqRef.current;
    const isCurrentLoad = () => epoch === authEpochRef.current && loadSeq === loadSeqRef.current;

    setError(null);
    coreReadyRef.current = false;
    if (!provisioned || !supabase) setError('Backend not configured. Go to Setup.');
    // Before auth resolves every table answers empty under RLS: a wasted
    // round of requests and an empty-data flash.
    if (!provisioned || !supabase || !isAuthenticated) {
      resetAll();
      updateSettled(() => new Set(ALL_SEQ_KEYS));
      return;
    }

    updateSettled(() => new Set());
    const coreErrors = await loadSlices(CORE_KEYS);
    if (!isCurrentLoad()) return;
    // From here a page that asks for a new slice loads it itself (requestSlices / ensureSliceLoaded).
    coreReadyRef.current = true;
    const restKeys = [...demandedRef.current].filter(k => !CORE_KEYS.includes(k) && k !== 'holidays');
    const restErrors = restKeys.length > 0 ? await loadSlices(restKeys) : [];
    if (!isCurrentLoad()) return;
    reportTableErrors([...coreErrors, ...restErrors]);
  }, [provisioned, isAuthenticated, identityKey, loadSlices, reportTableErrors, resetAll, updateSettled]);

  /** A mounted consumer reads these slices: load the ones nobody asked for yet. */
  const requestSlices = useCallback((keys: Iterable<SeqKey>) => {
    const fresh = [...keys].filter(k => !demandedRef.current.has(k));
    if (fresh.length === 0) return;
    for (const k of fresh) demandedRef.current.add(k);
    setDemanded(new Set(demandedRef.current));
    if (coreReadyRef.current) void loadSlices(fresh).then(reportTableErrors);
  }, [loadSlices, reportTableErrors]);

  /** Imperatively ensure a lazy slice is loaded and settled (deduplicated per epoch, race-safe). */
  const ensureSliceLoaded = useCallback(async (slice: LazyDataSlice) => {
    if (!supabase || !provisioned || !isAuthenticated || identityKey !== identityRef.current) return;
    if (settledRef.current.has(slice) && !failedSlicesRef.current.has(slice)) return;
    if (!demandedRef.current.has(slice)) {
      demandedRef.current.add(slice);
      setDemanded(new Set(demandedRef.current));
    }
    const joiningInFlight = inFlightRef.current[slice]?.epoch === authEpochRef.current;
    const errs = await loadSlices([slice]);
    if (!joiningInFlight) reportTableErrors(errs);
  }, [provisioned, isAuthenticated, identityKey, loadSlices, reportTableErrors]);

  const staff = useMemo(() => scopeData(rawStaff, role, divisionCode), [rawStaff, role, divisionCode]);
  const projects = useMemo(() => scopeProjects(rawProjects, role, divisionCode), [rawProjects, role, divisionCode]);
  const equipment = useMemo(() => scopeData(rawEquipment, role, divisionCode), [rawEquipment, role, divisionCode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const refreshKey = useCallback(async (key: SeqKey, label: string) => {
    if (!supabase || !provisioned || !isAuthenticated || identityKey !== identityRef.current) return;
    const epoch = authEpochRef.current;
    const seq = ++sliceSeqRef.current[key];
    delete inFlightRef.current[key];
    let failure: unknown = null;
    let apply = () => {};
    try {
      const res = await readSlice(key);
      apply = res.apply;
      if (res.errors.length > 0) failure = res.errors[0];
    } catch (err) {
      failure = err;
    }
    if (epoch !== authEpochRef.current || seq !== sliceSeqRef.current[key]) return;
    if (failure) {
      logger.error('refresh_slice_failed', failure, { slice: key });
      pushToast(`${label} failed: ${friendlyError(failure)}`, 'error');
      return;
    }
    // The rows are here, so a page that opens later need not fetch them again.
    demandedRef.current.add(key);
    apply();
    updateSettled(prev => new Set(prev).add(key));
    updateFailedSlices(prev => withKey(prev, key, false));
  }, [provisioned, isAuthenticated, identityKey, readSlice, pushToast, updateSettled, updateFailedSlices]);

  const refreshContributions = useCallback(() => refreshKey('contributions', 'Requests refresh'), [refreshKey]);
  const refreshCalendar = useCallback(() => refreshKey('calendar', 'Calendar refresh'), [refreshKey]);
  const refreshHolidays = useCallback(() => refreshKey('holidays', 'Holidays refresh'), [refreshKey]);
  const refreshSlice = useCallback((slice: DataSlice) => refreshKey(slice, 'Refresh'), [refreshKey]);

  const saveEquipment = useCallback(async (payload: Record<string, unknown>) => {
    if (!supabase) throw new Error('Supabase not configured');
    const capturedEpoch = authEpochRef.current;
    const capturedIdentity = identityKey;
    const { data, error: sbErr } = await supabase.from('equipment').upsert(payload).select().single();
    if (sbErr) throw sbErr;
    if (capturedEpoch !== authEpochRef.current || capturedIdentity !== identityRef.current) return;
    const saved = mapEquipmentRow(data);
    setRawEquipment(prev => [saved, ...prev.filter(e => e.UInsID !== saved.UInsID)]);
  }, [identityKey]);

  const identityLinkGaps = useCallback(async (): Promise<IdentityLinkGap[]> => {
    if (!supabase) return [];
    const { data, error: err } = await supabase.rpc('identity_link_gaps');
    if (err) throw err;
    return ((data ?? []) as Record<string, unknown>[]).map(r => ({
      kind: String(r.kind), recordId: String(r.record_id), name: String(r.name ?? ''),
      candidates: Number(r.candidates ?? 0), pos: r.pos == null ? null : Number(r.pos),
    }));
  }, []);

  const setIdentityLink = useCallback(async (kind: string, recordId: string, pos: number | null, staffId: string | null) => {
    if (!supabase) throw new Error('Supabase not configured');
    const { error: err } = await supabase.rpc('identity_set_link', {
      p_kind: kind, p_record_id: recordId, p_position: pos ?? 0, p_staff_id: staffId,
    });
    if (err) throw err;
  }, []);

  const runIdentityAutolink = useCallback(async () => {
    if (!supabase) return 0;
    const { data, error: err } = await supabase.rpc('identity_link_authors');
    if (err) throw err;
    return Number(data ?? 0);
  }, []);

  const isLoading = CORE_KEYS.some(k => !settled.has(k));
  const isSlicePending = [...demanded].some(k => !settled.has(k));
  const loadFailed = failedSlices.size > 0;

  const value = useMemo(() => ({
    divisions, currentStaff, staff, projects, projectStaff, phDStudents, phdMilestones, contractStaff, earlierStaff,
    scientificOutputs, ipIntelligence, mous, techTransfers, equipment, labs, vacancyAdvertisements,
    vacancyApplications, committees, committeeMembers, meetings, agendaItems, actionItems,
    meetingDocs, tickets, ticketResponses, ticketEvents, helpdeskRouting, calendarEvents, holidays,
    importEvents, contributionRequests, dataStewards, refreshContributions, refreshCalendar,
    refreshHolidays, refreshSlice, ensureSliceLoaded, isLoading,
    isBackendProvisioned: provisioned,
    refreshData: loadData,
    saveEquipment,
    identityLinkGaps, setIdentityLink, runIdentityAutolink,
    error, settled, isSlicePending, loadFailed, requestSlices,
  }), [
    divisions, currentStaff, staff, projects, projectStaff, phDStudents, phdMilestones, contractStaff, earlierStaff,
    scientificOutputs, ipIntelligence, mous, techTransfers, equipment, labs, vacancyAdvertisements,
    vacancyApplications, committees, committeeMembers, meetings, agendaItems, actionItems,
    meetingDocs, tickets, ticketResponses, ticketEvents, helpdeskRouting, calendarEvents, holidays,
    importEvents, contributionRequests, dataStewards, refreshContributions, refreshCalendar,
    refreshHolidays, refreshSlice, ensureSliceLoaded, isLoading, provisioned, loadData, saveEquipment,
    identityLinkGaps, setIdentityLink, runIdentityAutolink, error, settled, isSlicePending, loadFailed, requestSlices,
  ]);

  return (
    <DataContext.Provider value={value}>
      {children}
    </DataContext.Provider>
  );
}

/**
 * The context as one consumer sees it. Reading a lazy field notes its slice in
 * `touched`; `isLoading` covers the core tables plus the slices this consumer reads.
 */
function trackReads(context: DataContextInternal, touched: Set<SeqKey>): DataContextType {
  const view = { ...context };
  for (const [field, key] of Object.entries(LAZY_FIELDS) as [keyof typeof LAZY_FIELDS, SeqKey][]) {
    Object.defineProperty(view, field, {
      enumerable: true,
      get: () => { touched.add(key); return context[field]; },
    });
  }
  Object.defineProperty(view, 'isLoading', {
    enumerable: true,
    get: () => context.isLoading || [...touched].some(k => !context.settled.has(k)),
  });
  return view;
}

/**
 * Institute data. A table loads the first time a mounted component reads its
 * field, so read only what the component shows (and read it conditionally in
 * chrome that is always mounted).
 */
export function useData(): DataContextType {
  const context = useContext(DataContext);
  if (context === undefined) {
    throw new Error('useData must be used within a DataProvider');
  }
  const [touched] = useState(() => new Set<SeqKey>());
  const view = useMemo(() => trackReads(context, touched), [context, touched]);
  // Every render: a field can be read for the first time on any of them.
  // Layout effect, so the loading state is up before the browser paints.
  const seenRef = useRef(0);
  const [, rerender] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs after every render; the size check stops the loop
  useLayoutEffect(() => {
    context.requestSlices(touched);
    // `const { isLoading, tickets } = useData()` reads isLoading before tickets is noted.
    if (seenRef.current !== touched.size) {
      seenRef.current = touched.size;
      if ([...touched].some(k => !context.settled.has(k))) rerender(n => n + 1);
    }
  });
  return view;
}

/** Non-throwing loading flag for UI primitives that may render outside a DataProvider. */
export function useDataLoading() {
  const context = useContext(DataContext);
  return context ? context.isLoading || context.isSlicePending : false;
}

/** True when a table failed to load: "nothing here" may be wrong. */
export function useDataLoadFailed() {
  return useContext(DataContext)?.loadFailed ?? false;
}
