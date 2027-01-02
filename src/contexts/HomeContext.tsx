/* eslint-disable react-refresh/only-export-components */
import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { useAuth } from './AuthContext';
import { useAWP } from './AWPContext';
import { useData, useDataLoadFailed } from './DataContext';
import { usePMS } from './PMSContext';
import { useProposals } from './ProposalsContext';
import { useProjectReports } from './ProjectReportsContext';
import { useToast } from './ToastContext';
import { supabase } from '../utils/supabaseClient';
import { deriveMyActions } from '../lib/dashboard/myActions';
import { fetchRoleCover, type RoleCover } from '../lib/access/roleCover';
import { myChangeSteps, myClosureItems, myDueSlots } from '../lib/projects/projectFileApi';
import { classifyAction, summarizeByGroup, type HomeAction, type HomeGroup } from '../lib/home/classify';
import { canSnoozeForTomorrow } from '../lib/home/doNext';
import { buildTodoList, type TodoItem } from '../lib/home/todoList';
import { buildGreetingSentence } from '../lib/home/greeting';
import type {
  AnswerTimeStat,
  DecisionRow,
  NoticeItem,
  OnTimeRecord,
  WorkPriority,
} from '../lib/home/stage3Api';
import { homeSnoozeTomorrow, homeUndoSnooze, listSnoozedKeys } from '../lib/home/stage3Api';
import type {
  ActionItem, ContributionRequest, ContractStaff, DataSteward, Meeting, StaffMember, Ticket,
} from '../types';
import type { ClosureItem, DueSlot, MyChangeStep, ProjectMilestone } from '../types/projectFile';

export interface ReportTimerRow {
  kind: string;
  subject: string;
  dueDate: string | null;
  state: string;
  draftReady: boolean;
  linesLeft: number;
  link: string;
}

export interface MyDayItem {
  at: string;
  until: string;
  kind: string;
  title: string;
  place: string;
  link: string;
  subjectType: string;
  subjectId: string;
  startsAt: string | null;
}

export interface MyRequestItem {
  kind: string;
  title: string;
  askedAt: string;
  holderLabel: string;
  holderSince: string;
  normDays: number;
  state: string;
  link: string;
  subjectType: string;
  subjectId: string;
  canWithdraw: boolean;
}

export interface RequestCatalogEntry {
  key: string;
  label: string;
  groupName: string;
  desk: string;
  category: string;
  normDays: number;
  handler: string;
}

interface HomeContextType {
  loading: boolean;
  ownStaff: StaffMember | null;
  ownStaffId: string;
  todayIso: string;
  actions: HomeAction[];
  /** Everything that waits for the user, most urgent first. */
  todo: TodoItem[];
  /** False until the list has loaded once for this user. */
  todoReady: boolean;
  /** True when a source of the list failed: an empty list then does not mean that nothing waits. */
  todoIncomplete: boolean;
  /** The first item that is not a priority from a senior; those have their own strip. */
  doNext: TodoItem | null;
  nextUp: TodoItem[];
  groupCounts: Record<HomeGroup, number>;
  greeting: string;
  snoozedIds: ReadonlySet<string>;
  snoozeTomorrow: (action: HomeAction) => void;
  claimedKeys: ReadonlySet<string>;
  registerClaimedKeys: (keys: string[]) => void;
  commonDeskCollapsed: boolean;
  toggleCommonDesk: () => void;
  coPiProposalIds: ReadonlySet<string>;
  milestonesByProject: Record<string, ProjectMilestone[]>;
  reportTimers: ReportTimerRow[];
  myDayItems: MyDayItem[];
  myRequestsItems: MyRequestItem[];
  requestCatalog: RequestCatalogEntry[];
  priorities: WorkPriority[];
  askedPriorities: WorkPriority[];
  decisions: DecisionRow[];
  answerTime: AnswerTimeStat | null;
  onTimeRecord: OnTimeRecord | null;
  notices: NoticeItem[];
  /** Who covers each office role; null when the user is not a MasterAdmin, or when it is not known. */
  roleCover: RoleCover[] | null;
  ensureLoaded: () => void;
  refreshHome: () => Promise<void>;
}

const HomeContext = createContext<HomeContextType | undefined>(undefined);

export function useHome() {
  const ctx = useContext(HomeContext);
  if (ctx === undefined) throw new Error('useHome must be used within a HomeProvider');
  return ctx;
}

function readStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorageJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function localIsoDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const NO_ACTION_ITEMS: ActionItem[] = [];
const NO_MEETINGS: Meeting[] = [];
const NO_STAFF: StaffMember[] = [];
const NO_TICKETS: Ticket[] = [];
const NO_CONTRACTS: ContractStaff[] = [];
const NO_CONTRIBUTIONS: ContributionRequest[] = [];
const NO_STEWARDS: DataSteward[] = [];

export function HomeProvider({ children }: { children: ReactNode }) {
  const { user, activeRole } = useAuth();
  const { push: pushToast } = useToast();
  const data = useData();
  const dataLoadFailed = useDataLoadFailed();
  const pms = usePMS();
  const proposalsCtx = useProposals();
  const reportsCtx = useProjectReports();
  const { reports, evaluations } = pms;
  const { proposals } = proposalsCtx;
  const { reports: progressReports } = reportsCtx;

  const [todayIso, setTodayIso] = useState(() => localIsoDate());
  const userId = user?.id ?? '';

  useEffect(() => {
    const syncDate = () => {
      const next = localIsoDate();
      setTodayIso((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(syncDate, 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncDate();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const [activated, setActivated] = useState(false);
  const awp = useAWP(activated);
  // Mounted on every page; heavy slices load only once the home screen opens.
  const actionItems = activated ? data.actionItems : NO_ACTION_ITEMS;
  const meetings = activated ? data.meetings : NO_MEETINGS;
  const staff = activated ? data.staff : NO_STAFF;
  const tickets = activated ? data.tickets : NO_TICKETS;
  const contractStaff = activated ? data.contractStaff : NO_CONTRACTS;
  const contributionRequests = activated ? data.contributionRequests : NO_CONTRIBUTIONS;
  const dataStewards = activated ? data.dataStewards : NO_STEWARDS;
  const [loading, setLoading] = useState(false);
  const [dueSlots, setDueSlots] = useState<DueSlot[]>([]);
  const [changeSteps, setChangeSteps] = useState<MyChangeStep[]>([]);
  const [closureItems, setClosureItems] = useState<ClosureItem[]>([]);
  const [coPiProposalIds, setCoPiProposalIds] = useState<Set<string>>(new Set());
  const [milestonesByProject, setMilestonesByProject] = useState<Record<string, ProjectMilestone[]>>({});
  const [reportTimers, setReportTimers] = useState<ReportTimerRow[]>([]);
  const [myDayItems, setMyDayItems] = useState<MyDayItem[]>([]);
  const [myRequestsItems, setMyRequestsItems] = useState<MyRequestItem[]>([]);
  const [requestCatalog, setRequestCatalog] = useState<RequestCatalogEntry[]>([]);
  const [priorities, setPriorities] = useState<WorkPriority[]>([]);
  const [askedPriorities, setAskedPriorities] = useState<WorkPriority[]>([]);
  const [decisions, setDecisions] = useState<DecisionRow[]>([]);
  const [answerTime, setAnswerTime] = useState<AnswerTimeStat | null>(null);
  const [onTimeRecord, setOnTimeRecord] = useState<OnTimeRecord | null>(null);
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [roleCover, setRoleCover] = useState<RoleCover[] | null>(null);

  const [snoozedIds, setSnoozedIds] = useState<Set<string>>(new Set());
  const [commonDeskCollapsed, setCommonDeskCollapsed] = useState<boolean>(
    () => (userId ? readStorageJson<boolean>(`surya.home.deskCollapsed.${userId}`, false) : false),
  );
  const [claimedKeys, setClaimedKeys] = useState<Set<string>>(new Set());
  const loadedForUserRef = useRef<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // The user whose first load has ended, and the user whose list was complete enough to show once.
  const [loadedFor, setLoadedFor] = useState('');
  const [readyFor, setReadyFor] = useState('');
  // Only the newest load may write: an older answer can belong to the user before.
  const loadSeqRef = useRef(0);
  const loadingRef = useRef(false);

  useEffect(() => {
    loadSeqRef.current += 1;
    loadingRef.current = false;
    loadedForUserRef.current = null;
    setLoadFailed(false);
    setLoadedFor('');
    setReadyFor('');
    setDueSlots([]);
    setChangeSteps([]);
    setClosureItems([]);
    setPriorities([]);
    setAskedPriorities([]);
    setDecisions([]);
    setRoleCover(null);
  }, [userId]);

  // Sync per-user local preferences when switching accounts
  useEffect(() => {
    if (!userId) {
      setSnoozedIds(new Set());
      setCommonDeskCollapsed(false);
      return;
    }
    setSnoozedIds(new Set());
    setCommonDeskCollapsed(readStorageJson<boolean>(`surya.home.deskCollapsed.${userId}`, false));
    let live = true;
    listSnoozedKeys(todayIso)
      .then((keys) => { if (live) setSnoozedIds(new Set(keys)); })
      .catch((e) => console.error('Failed to load snoozed items', e));
    return () => { live = false; };
  }, [userId, todayIso]);

  // SH1: Match staff strictly by linked user_id (never name or email); prefer startup currentStaff.
  const ownStaff = useMemo(() => {
    if (!userId) return null;
    if (data.currentStaff?.user_id === userId) return data.currentStaff;
    return staff.find((s) => s.user_id === userId) ?? null;
  }, [data.currentStaff, staff, userId]);
  const ownStaffId = ownStaff?.ID ?? '';
  const ownStaffName = ownStaff?.Name ?? '';

  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const retryFailedRef = useRef<() => void>(() => {});
  const reloadProposalsRef = useRef<() => Promise<void>>(async () => {});
  const refreshHome = useCallback(async () => {
    if (!user) return;
    const seq = ++loadSeqRef.current;
    const isCurrent = () => seq === loadSeqRef.current;
    let failed = false;
    // null = failed; the caller then keeps the rows of the last load.
    const orNull = <T,>(load: Promise<T>) => load.catch((e): T | null => {
      console.error('[home] a list source failed', e);
      failed = true;
      return null;
    });
    loadingRef.current = true;
    setLoading(true);
    retryFailedRef.current();
    try {
      const [slots, steps, closures, cover] = await Promise.all([
        orNull(myDueSlots()), orNull(myChangeSteps()), orNull(myClosureItems()),
        activeRole === 'MasterAdmin' ? orNull(fetchRoleCover()) : null,
      ]);
      if (!isCurrent()) return;
      setRoleCover(cover);
      if (slots) setDueSlots(slots);
      if (steps) setChangeSteps(steps);
      if (closures) setClosureItems(closures);

      if (supabase) {
        const [
          timersRes, dayRes, reqRes, catRes,
          prioRes, decRes, ansTimeRes, onTimeRes, noticesRes, readsRes,
        ] = await Promise.all([
          supabase.rpc('my_report_timers'),
          supabase.rpc('my_day'),
          supabase.rpc('my_requests'),
          supabase.from('request_catalog').select('key, label, group_name, desk, category, norm_days, handler').eq('active', true).order('sort_order'),
          supabase.from('work_priorities').select('*').eq('status', 'OPEN').order('wanted_by', { ascending: true }),
          supabase.rpc('my_decisions'),
          supabase.rpc('my_answer_time'),
          supabase.rpc('my_on_time_record'),
          supabase.from('notices').select('*').order('issued_on', { ascending: false }).order('created_at', { ascending: false }).limit(20),
          supabase.from('notice_reads').select('notice_id, read_at, acked_at').eq('user_id', user.id),
        ]);
        if (!isCurrent()) return;
        if (prioRes.error || decRes.error) {
          console.error('[home] a list source failed', prioRes.error ?? decRes.error);
          failed = true;
        }
        if (!prioRes.error) {
          const allPrios = (prioRes.data ?? []) as WorkPriority[];
          setPriorities(allPrios.filter((p) => p.assignee_user_id === user.id));
          setAskedPriorities(allPrios.filter((p) => p.asked_by === user.id));
        }
        if (!decRes.error) setDecisions(((decRes.data ?? []) as Record<string, unknown>[]).map((r) => ({
          kind: String(r.kind ?? ''),
          subject_type: String(r.subject_type ?? ''),
          subject_id: String(r.subject_id ?? ''),
          title: String(r.title ?? ''),
          requester_user_id: r.requester_user_id ? String(r.requester_user_id) : null,
          waiting_since: String(r.waiting_since ?? ''),
          quick: Boolean(r.quick),
          // my_decisions() links two kinds to a page their reader cannot use: refreshments are decided on
          // the desk page, and a reviewer reads a progress report, not its author's edit form.
          link: r.kind === 'HOSPITALITY' ? '/desk?tab=services' : String(r.link ?? '/').replace(/^(\/reports\/[^/]+)\/edit$/, '$1'),
          days_waiting: Number(r.days_waiting ?? 0),
          open_question: Boolean(r.open_question),
        })));
        const ansRow = Array.isArray(ansTimeRes.data) ? ansTimeRes.data[0] : ansTimeRes.data;
        setAnswerTime(ansRow ? {
          median_days: Number((ansRow as Record<string, unknown>).median_days ?? 0),
          decision_count: Number((ansRow as Record<string, unknown>).decision_count ?? 0),
        } : null);
        const otRow = Array.isArray(onTimeRes.data) ? onTimeRes.data[0] : onTimeRes.data;
        setOnTimeRecord(otRow ? {
          on_time_count: Number((otRow as Record<string, unknown>).on_time_count ?? 0),
          total_count: Number((otRow as Record<string, unknown>).total_count ?? 0),
        } : null);
        const readsMap = new Map<string, { read_at: string | null; acked_at: string | null }>();
        for (const rd of (readsRes.data ?? []) as Array<{ notice_id: string; read_at: string | null; acked_at: string | null }>) {
          readsMap.set(rd.notice_id, { read_at: rd.read_at, acked_at: rd.acked_at });
        }
        setNotices(((noticesRes.data ?? []) as Record<string, unknown>[]).map((n) => {
          const rd = readsMap.get(String(n.id));
          return {
            id: String(n.id),
            notice_no: String(n.notice_no ?? ''),
            kind: (n.kind as NoticeItem['kind']) ?? 'NOTICE',
            title: String(n.title ?? ''),
            body: String(n.body ?? ''),
            issued_by: String(n.issued_by ?? ''),
            issued_on: String(n.issued_on ?? ''),
            audience: (n.audience as Record<string, unknown>) ?? { scope: 'ALL' },
            must_ack: Boolean(n.must_ack),
            ack_by: n.ack_by ? String(n.ack_by) : null,
            valid_to: n.valid_to ? String(n.valid_to) : null,
            supersedes: n.supersedes ? String(n.supersedes) : null,
            superseded_by: n.superseded_by ? String(n.superseded_by) : null,
            read_at: rd?.read_at ?? null,
            acked_at: rd?.acked_at ?? null,
          };
        }));
        setReportTimers(((timersRes.data ?? []) as Record<string, unknown>[]).map((r) => ({
          kind: String(r.kind ?? ''),
          subject: String(r.subject ?? ''),
          dueDate: r.due_date ? String(r.due_date) : null,
          state: String(r.state ?? ''),
          draftReady: Boolean(r.draft_ready),
          linesLeft: Number(r.lines_left ?? 0),
          link: String(r.link ?? '/reports'),
        })));
        setMyDayItems(((dayRes.data ?? []) as Record<string, unknown>[]).map((r) => ({
          at: String(r.at ?? ''),
          until: String(r.until ?? ''),
          kind: String(r.kind ?? ''),
          title: String(r.title ?? ''),
          place: String(r.place ?? ''),
          link: String(r.link ?? '/calendar'),
          subjectType: String(r.subject_type ?? ''),
          subjectId: String(r.subject_id ?? ''),
          startsAt: r.starts_at ? String(r.starts_at) : null,
        })));
        setMyRequestsItems(((reqRes.data ?? []) as Record<string, unknown>[]).map((r) => ({
          kind: String(r.kind ?? ''),
          title: String(r.title ?? ''),
          askedAt: String(r.asked_at ?? ''),
          holderLabel: String(r.holder_label ?? ''),
          holderSince: String(r.holder_since ?? ''),
          normDays: Number(r.norm_days ?? 3),
          state: String(r.state ?? ''),
          link: String(r.link ?? '/helpdesk'),
          subjectType: String(r.subject_type ?? ''),
          subjectId: String(r.subject_id ?? ''),
          canWithdraw: Boolean(r.can_withdraw),
        })));
        setRequestCatalog(((catRes.data ?? []) as Record<string, unknown>[]).map((r) => ({
          key: String(r.key ?? ''),
          label: String(r.label ?? ''),
          groupName: String(r.group_name ?? ''),
          desk: String(r.desk ?? ''),
          category: String(r.category ?? 'Administrative'),
          normDays: Number(r.norm_days ?? 3),
          handler: String(r.handler ?? 'ticket'),
        })));
      }

      if (supabase && ownStaffId) {
        const [{ data: copiRows }, { data: msRows }] = await Promise.all([
          supabase.from('proposal_copis').select('proposal_id').eq('staff_id', ownStaffId),
          supabase.from('project_milestones').select('*').order('target_date', { ascending: true }),
        ]);
        if (!isCurrent()) return;
        setCoPiProposalIds(new Set((copiRows ?? []).map((r) => String(r.proposal_id))));
        const grouped: Record<string, ProjectMilestone[]> = {};
        for (const row of (msRows ?? []) as Record<string, unknown>[]) {
          const pid = String(row.project_id ?? '');
          if (!pid) continue;
          if (!grouped[pid]) grouped[pid] = [];
          grouped[pid].push({
            id: String(row.id ?? ''),
            title: String(row.title ?? ''),
            targetDate: String(row.target_date ?? ''),
            status: (row.status as ProjectMilestone['status']) ?? 'PLANNED',
            achievedOn: row.achieved_on ? String(row.achieved_on) : null,
            reportNote: row.report_note ? String(row.report_note) : null,
            documentId: row.document_id ? String(row.document_id) : null,
            decisionNote: row.decision_note ? String(row.decision_note) : null,
          });
        }
        setMilestonesByProject(grouped);
      } else {
        setCoPiProposalIds(new Set());
        setMilestonesByProject({});
      }
    } catch (err) {
      console.error('[home] refreshHome failed', err);
      failed = true;
    } finally {
      if (isCurrent()) {
        loadingRef.current = false;
        setLoading(false);
        setLoadFailed(failed);
        setLoadedFor(user.id);
      }
    }
  }, [user, activeRole, ownStaffId]);

  useEffect(() => {
    refreshRef.current = refreshHome;
    reloadProposalsRef.current = proposalsCtx.refresh;
    // "Try again" must also reach the providers that this list only reads.
    retryFailedRef.current = () => {
      if (pms.error) void pms.refreshData();
      if (awp.error) void awp.refresh();
      if (proposalsCtx.error) void proposalsCtx.refresh();
      if (reportsCtx.error) void reportsCtx.refresh();
      if (dataLoadFailed) void data.refreshData();
    };
  });

  // Called each time a page opens the list. The first load is the effect below; later calls load again,
  // so that work finished on another page leaves the list.
  const ensureLoaded = useCallback(() => {
    setActivated(true);
    if (!loadedForUserRef.current || loadingRef.current) return;
    void refreshRef.current();
    // Proposal steps are recorded on the server; no page updates the shared proposal list.
    void reloadProposalsRef.current();
  }, []);

  useEffect(() => {
    if (!activated || !userId) return;
    const key = `${userId}:${ownStaffId}:${activeRole === 'MasterAdmin'}`;
    if (loadedForUserRef.current === key) return;
    loadedForUserRef.current = key;
    void refreshHome();
  }, [activated, userId, ownStaffId, activeRole, refreshHome]);

  const sourcesLoading = pms.isLoading || awp.isLoading || proposalsCtx.isLoading || reportsCtx.isLoading || data.isLoading;
  useEffect(() => {
    if (activated && userId && loadedFor === userId && !sourcesLoading) setReadyFor(userId);
  }, [activated, userId, loadedFor, sourcesLoading]);
  const todoReady = userId !== '' && readyFor === userId;
  const todoIncomplete = activated && (
    loadFailed || dataLoadFailed || Boolean(pms.error || awp.error || proposalsCtx.error || reportsCtx.error)
  );
  // Unknown is not "no report": without loaded PMS data nobody is told that the appraisal is not started.
  const cycles = pms.isLoading || pms.error ? undefined : pms.cycles;

  const rawActions = useMemo(() => {
    if (!user || !activeRole) return [];
    return deriveMyActions({
      userId: user.id,
      staffName: ownStaffName,
      role: activeRole,
      reports,
      evaluations,
      proposals,
      progressReports,
      actionItems,
      tickets,
      staff,
      contractStaff,
      roles: user.roles,
      dueSlots,
      changeSteps,
      closureItems,
      contributions: contributionRequests,
      stewards: dataStewards,
      cycles,
      workPlans: awp.awps,
      ownStaffId,
      meetings,
      coveredRoles: roleCover?.filter((r) => r.covered).map((r) => r.role),
    });
  }, [
    user, activeRole, ownStaffName, reports, evaluations, proposals, progressReports,
    actionItems, tickets, staff, contractStaff, dueSlots, changeSteps, closureItems,
    contributionRequests, dataStewards, cycles, awp.awps, ownStaffId, meetings, roleCover,
  ]);

  const actions = useMemo(() => rawActions.map(classifyAction), [rawActions]);
  const todo = useMemo(
    () => buildTodoList({ priorities, decisions, actions, snoozedIds, todayIso }),
    [priorities, decisions, actions, snoozedIds, todayIso],
  );
  const [doNext, nextUp] = useMemo(() => {
    const own = todo.filter((i) => i.group !== 'senior');
    return [own[0] ?? null, own.slice(1, 6)] as const;
  }, [todo]);

  const groupCounts = useMemo(() => summarizeByGroup(actions), [actions]);
  const knownCount = todo.length || (todoReady && !todoIncomplete ? 0 : null);
  const greeting = useMemo(() => buildGreetingSentence(ownStaff?.Name, knownCount), [ownStaff?.Name, knownCount]);

  const snoozeTomorrow = useCallback((action: HomeAction) => {
    if (!userId || !canSnoozeForTomorrow(action, todayIso)) return;
    setSnoozedIds((prev) => new Set(prev).add(action.id));
    homeSnoozeTomorrow(action.id, action.due ?? null).then(() => {
      pushToast(`Moved to tomorrow: ${[action.label, action.detail].filter(Boolean).join(' · ')}`, 'info', {
        label: 'Undo',
        onClick: () => {
          homeUndoSnooze(action.id).then(() => {
            setSnoozedIds((prev) => {
              const next = new Set(prev);
              next.delete(action.id);
              return next;
            });
          }).catch((e) => {
            console.error('Failed to undo snooze', e);
            pushToast('Could not undo. The item comes back tomorrow.', 'error');
          });
        },
      });
    }).catch((e) => {
      console.error('Failed to snooze item', e);
      setSnoozedIds((prev) => {
        const next = new Set(prev);
        next.delete(action.id);
        return next;
      });
      pushToast('Could not move it to tomorrow. Try again.', 'error');
    });
  }, [userId, todayIso, pushToast]);

  const registerClaimedKeys = useCallback((keys: string[]) => {
    setClaimedKeys((prev) => {
      if (prev.size === keys.length && keys.every((k) => prev.has(k))) return prev;
      return new Set(keys);
    });
  }, []);

  const toggleCommonDesk = useCallback(() => {
    setCommonDeskCollapsed((prev) => {
      const next = !prev;
      if (userId) writeStorageJson(`surya.home.deskCollapsed.${userId}`, next);
      return next;
    });
  }, [userId]);

  const value = useMemo<HomeContextType>(() => ({
    loading,
    ownStaff,
    ownStaffId,
    todayIso,
    actions,
    todo,
    todoReady,
    todoIncomplete,
    doNext,
    nextUp,
    groupCounts,
    greeting,
    snoozedIds,
    snoozeTomorrow,
    claimedKeys,
    registerClaimedKeys,
    commonDeskCollapsed,
    toggleCommonDesk,
    coPiProposalIds,
    milestonesByProject,
    reportTimers,
    myDayItems,
    myRequestsItems,
    requestCatalog,
    priorities,
    askedPriorities,
    decisions,
    answerTime,
    onTimeRecord,
    notices,
    roleCover,
    ensureLoaded,
    refreshHome,
  }), [
    loading, ownStaff, ownStaffId, todayIso, actions, todo, todoReady, todoIncomplete, doNext, nextUp,
    groupCounts, greeting, snoozedIds, snoozeTomorrow, claimedKeys, registerClaimedKeys, commonDeskCollapsed, toggleCommonDesk,
    coPiProposalIds, milestonesByProject, reportTimers, myDayItems, myRequestsItems, requestCatalog,
    priorities, askedPriorities, decisions, answerTime, onTimeRecord, notices, roleCover,
    ensureLoaded, refreshHome,
  ]);

  return <HomeContext.Provider value={value}>{children}</HomeContext.Provider>;
}
