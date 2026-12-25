/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import type {
  AppraisalCycle, PMSReport, PMSReportSection, PMSAnnexure,
  PMSEvaluationCommittee, PMSEvaluationCommitteeMember,
  PMSEmpoweredCommitteeMember, PMSGrievanceMember,
  PMSEvaluation, PMSCommitteeDecision, PMSAWPActivity, PMSRepresentation, PMSNotification,
  PenPicture,
} from '../types/pms';
import { supabase, isProvisioned } from '../utils/supabaseClient';
import { useAuth } from './AuthContext';
import { registerDocument, unregisterDocument } from '../lib/documents/registry';
import { fileFinalizedReport } from '../lib/pms/fileFinalized';
import type { BasicInfoPayload } from '../lib/pms/basicInfo';
import { acceptNotification, mapAppNotificationRow, updateNotificationStatus } from '../lib/notifications/notifications';
import type { AppNotification, NotificationStatus } from '../types';
import { SCORE_RANGE } from '../lib/pms/constants';
import { isValidScore, requiresBelowThresholdReasons, requiresOutstandingReasons } from '../lib/pms/scoring';
import {
  mapCycleRow, mapReportRow, mapSectionRow,
  mapAnnexureRow, mapCommitteeRow, mapCommitteeMemberRow,
  mapEmpoweredMemberRow, mapGrievanceMemberRow,
  mapEvaluationRow, mapCommitteeDecisionRow, mapAWPActivityRow,
  mapRepresentationRow, mapNotificationRow,
} from '../utils/pmsMappers';
import { fetchAll } from '../lib/data/fetchAll';
import { friendlyError } from '../lib/errors';

function ensureUser<T>(user: T | null | undefined): asserts user is T {
  if (!user) throw new Error('Not authenticated');
}

function assertScoreInRange(score: number, label: string): void {
  if (!isValidScore(score)) {
    throw new Error(`${label} must be a whole number between ${SCORE_RANGE.min} and ${SCORE_RANGE.max}`);
  }
}

function assertScoreReasons(
  score: number,
  reasons: { reasonsForOutstanding?: string; reasonsBelowThreshold?: string; suggestionsForImprovement?: string }
): void {
  if (requiresOutstandingReasons(score) && !reasons.reasonsForOutstanding?.trim()) {
    throw new Error('Scores of 90 or above require reasons for the Outstanding grade');
  }
  if (requiresBelowThresholdReasons(score)
      && (!reasons.reasonsBelowThreshold?.trim() || !reasons.suggestionsForImprovement?.trim())) {
    throw new Error('Scores of 75 or below require reasons and suggestions for improvement');
  }
}

export interface EvaluationPayload {
  scores: Record<string, number>;
  totalScore: number;
  comments: string;
  reasonsForOutstanding?: string;
  reasonsBelowThreshold?: string;
  suggestionsForImprovement?: string;
}

function evaluationUpdatePayload(payload: EvaluationPayload) {
  assertScoreInRange(payload.totalScore, 'Total score');
  assertScoreReasons(payload.totalScore, payload);
  return {
    scores: payload.scores,
    total_score: payload.totalScore,
    comments: payload.comments,
    reasons_for_outstanding: payload.reasonsForOutstanding ?? null,
    reasons_below_threshold: payload.reasonsBelowThreshold ?? null,
    suggestions_for_improvement: payload.suggestionsForImprovement ?? null,
  };
}

export interface FinalDecisionPayload {
  finalScore: number;
  justification: string;
  reasonsForOutstanding?: string;
  reasonsBelowThreshold?: string;
  suggestionsForImprovement?: string;
}

interface PMSContextType {
  // State
  cycles: AppraisalCycle[];
  reports: PMSReport[];
  committees: PMSEvaluationCommittee[];
  empoweredMembers: PMSEmpoweredCommitteeMember[];
  grievanceMembers: PMSGrievanceMember[];
  evaluations: PMSEvaluation[];
  representations: PMSRepresentation[];
  notifications: PMSNotification[];
  appNotifications: AppNotification[];
  /** Name of an appraisee or evaluator; the start of the login id when it is not known. */
  personName: (userId: string) => string;
  isLoading: boolean;
  error: string | null;

  // Cycles
  createCycle: (data: Omit<AppraisalCycle, 'id' | 'createdAt'>) => Promise<AppraisalCycle>;
  updateCycle: (id: string, data: Partial<Omit<AppraisalCycle, 'id' | 'createdAt'>>) => Promise<void>;

  // Evaluation Committees (tiers I/II/III)
  createCommittee: (data: Omit<PMSEvaluationCommittee, 'id' | 'createdAt' | 'members'>) => Promise<PMSEvaluationCommittee>;
  addCommitteeMember: (committeeId: string, userId: string, role: PMSEvaluationCommitteeMember['role']) => Promise<void>;
  removeCommitteeMember: (memberId: string) => Promise<void>;

  // Empowered Committee configuration (3/5/7 + Chairman)
  addEmpoweredMember: (cycleId: string, userId: string, isChairman: boolean) => Promise<void>;
  removeEmpoweredMember: (memberId: string) => Promise<void>;

  // Grievance Redressal Committee (5 members)
  addGrievanceMember: (cycleId: string, userId: string) => Promise<void>;
  removeGrievanceMember: (memberId: string) => Promise<void>;

  // Reports
  createReport: (cycleId: string) => Promise<PMSReport>;
  getReport: (reportId: string) => Promise<PMSReport & { sections: PMSReportSection[]; annexures: PMSAnnexure[]; awpActivities: PMSAWPActivity[] }>;
  saveSection: (reportId: string, sectionKey: string, data: Record<string, unknown>) => Promise<void>;
  saveBasicInfo: (reportId: string, data: BasicInfoPayload) => Promise<void>;
  saveAWPActivities: (reportId: string, activities: Omit<PMSAWPActivity, 'id' | 'reportId' | 'createdAt' | 'updatedAt'>[]) => Promise<void>;
  uploadSignature: (reportId: string, file: File) => Promise<string>;
  uploadAnnexure: (reportId: string, file: File) => Promise<PMSAnnexure>;
  deleteAnnexure: (annexureId: string, filePath: string) => Promise<void>;
  submitReport: (reportId: string) => Promise<void>;
  getSignedUrl: (path: string, bucket: 'signatures' | 'annexures') => Promise<string>;
  refreshData: () => Promise<void>;

  // Admin business rules
  setDutyDays: (reportId: string, dutyDays: number) => Promise<void>;
  markNotAssessed: (reportId: string, remark?: string) => Promise<void>;
  recordNonSubmission: (reportId: string, certificate: File) => Promise<void>;
  condoneDelay: (reportId: string, condonedUntil: string, reason: string) => Promise<void>;

  // Evaluation flow
  assignEvaluators: (reportId: string, committeeId: string) => Promise<void>;
  saveEvaluationScores: (evaluationId: string, payload: EvaluationPayload) => Promise<void>;
  completeEvaluation: (evaluationId: string, payload: EvaluationPayload) => Promise<void>;
  savePenPicture: (evaluationId: string, penPicture: PenPicture, complete: boolean) => Promise<void>;
  getReportEvaluations: (reportId: string) => Promise<PMSEvaluation[]>;
  getCommitteeDecision: (reportId: string) => Promise<PMSCommitteeDecision | null>;
  /** Resolves true when the finalized PDF was also filed; false means retry with refileFinalizedReport. */
  finalizeReport: (reportId: string, decision: FinalDecisionPayload) => Promise<boolean>;
  refileFinalizedReport: (reportId: string) => Promise<boolean>;
  finalizeSeniorReport: (reportId: string, remarks: string) => Promise<void>;

  // Representation / grievance
  submitRepresentation: (reportId: string, grounds: string) => Promise<void>;
  resolveRepresentation: (reportId: string, resolution: string, revised?: FinalDecisionPayload, malaFideReasons?: string) => Promise<void>;
  /** Evaluation or Empowered Committee member's observation on a pending representation. */
  addRepresentationObservation: (representationId: string, body: string) => Promise<void>;

  markNotificationRead: (id: string) => Promise<void>;
  /** Move one of my notifications to read / accepted / dismissed. */
  setAppNotificationStatus: (id: string, status: NotificationStatus) => Promise<void>;
  /** Run a suggestion's whitelisted action as the user (notification_accept); returns its link. */
  acceptAppNotification: (id: string) => Promise<string | null>;
}

const PMSContext = createContext<PMSContextType | undefined>(undefined);

export function PMSProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const provisioned = isProvisioned();
  const userId = user?.id ?? null;
  const rolesKey = user?.roles ? [...user.roles].sort().join('\0') : '';

  const [cycles, setCycles] = useState<AppraisalCycle[]>([]);
  const [reports, setReports] = useState<PMSReport[]>([]);
  const [committees, setCommittees] = useState<PMSEvaluationCommittee[]>([]);
  const [empoweredMembers, setEmpoweredMembers] = useState<PMSEmpoweredCommitteeMember[]>([]);
  const [peopleNames, setPeopleNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [grievanceMembers, setGrievanceMembers] = useState<PMSGrievanceMember[]>([]);
  const [evaluations, setEvaluations] = useState<PMSEvaluation[]>([]);
  const [representations, setRepresentations] = useState<PMSRepresentation[]>([]);
  const [notifications, setNotifications] = useState<PMSNotification[]>([]);
  const [appNotifications, setAppNotifications] = useState<AppNotification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

  const loadData = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    const isCurrent = () => seq === loadSeqRef.current;
    setIsLoading(true);
    setError(null);
    try {
      if (!provisioned || !supabase || !userId) {
        if (!isCurrent()) return;
        setCycles([]);
        setReports([]);
        setCommittees([]);
        setEmpoweredMembers([]);
        setGrievanceMembers([]);
        setEvaluations([]);
        setRepresentations([]);
        setNotifications([]);
        setAppNotifications([]);
        return;
      }
      const [cycleRes, reportRes, evalRes, notifRes, appNotifRes] = await Promise.all([
        supabase.from('appraisal_cycles').select('*').order('created_at', { ascending: false }),
        fetchAll(supabase.from('pms_reports').select('*').order('created_at', { ascending: false }).order('id')),
        fetchAll(supabase.from('pms_evaluations').select('*').order('created_at', { ascending: false }).order('id')),
        fetchAll(supabase.from('pms_notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).order('id')),
        fetchAll(supabase.from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).order('id')),
      ]);
      if (!isCurrent()) return;
      const firstErr = cycleRes.error ?? reportRes.error ?? evalRes.error ?? notifRes.error ?? appNotifRes.error;
      if (firstErr) throw firstErr;

      const nextCycles = cycleRes.data ? cycleRes.data.map(mapCycleRow) : [];
      const cycleById = new Map(nextCycles.map(c => [c.id, c]));
      setCycles(nextCycles);
      setReports(reportRes.data ? reportRes.data.map(row => {
        const mapped = mapReportRow(row as Record<string, unknown>);
        return { ...mapped, cycle: cycleById.get(mapped.cycleId) };
      }) : []);
      setEvaluations(evalRes.data ? evalRes.data.map(r => mapEvaluationRow(r as Record<string, unknown>)) : []);
      setNotifications(notifRes.data ? notifRes.data.map(r => mapNotificationRow(r as Record<string, unknown>)) : []);
      setAppNotifications(appNotifRes.data ? appNotifRes.data.map(r => mapAppNotificationRow(r as Record<string, unknown>)) : []);

      const [committeeRes, empoweredRes, grievanceRes, reprRes] = await Promise.all([
        supabase.from('pms_evaluation_committees').select('*, pms_evaluation_committee_members(*)').order('created_at', { ascending: false }),
        supabase.from('pms_empowered_committee_members').select('*'),
        supabase.from('pms_grievance_members').select('*'),
        fetchAll(supabase.from('pms_representations').select('*').order('submitted_at', { ascending: false }).order('id')),
      ]);
      if (!isCurrent()) return;
      const secondErr = committeeRes.error ?? empoweredRes.error ?? grievanceRes.error ?? reprRes.error;
      if (secondErr) throw secondErr;

      setCommittees(committeeRes.data ? committeeRes.data.map(row => ({
        ...mapCommitteeRow(row as Record<string, unknown>),
        members: Array.isArray(row.pms_evaluation_committee_members)
          ? row.pms_evaluation_committee_members.map((m: Record<string, unknown>) => mapCommitteeMemberRow(m))
          : [],
      })) : []);
      setEmpoweredMembers(empoweredRes.data ? empoweredRes.data.map(r => mapEmpoweredMemberRow(r as Record<string, unknown>)) : []);
      setGrievanceMembers(grievanceRes.data ? grievanceRes.data.map(r => mapGrievanceMemberRow(r as Record<string, unknown>)) : []);
      setRepresentations(reprRes.data ? reprRes.data.map(r => mapRepresentationRow(r as Record<string, unknown>)) : []);

      const { data: people, error: peopleErr } = await supabase.rpc('pms_people');
      if (!isCurrent()) return;
      if (peopleErr) console.error('Appraisal names did not load', peopleErr);
      setPeopleNames(new Map(((people ?? []) as { user_id: string; name: string; designation: string | null }[])
        .map(p => [p.user_id, p.designation ? `${p.name}, ${p.designation}` : p.name])));
    } catch (err) {
      if (!isCurrent()) return;
      setError(friendlyError(err, 'Failed to load PMS data'));
    } finally {
      if (isCurrent()) setIsLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rolesKey re-triggers load: RLS scopes PMS rows by role
  }, [provisioned, userId, rolesKey]);

  useEffect(() => { void loadData(); }, [loadData]);

  // --- Cycles ---

  const createCycle = useCallback(async (data: Omit<AppraisalCycle, 'id' | 'createdAt'>): Promise<AppraisalCycle> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { data: row, error: err } = await supabase
      .from('appraisal_cycles')
      .insert({ name: data.name, start_date: data.startDate, end_date: data.endDate, status: data.status })
      .select()
      .single();
    if (err) throw err;
    const cycle = mapCycleRow(row as Record<string, unknown>);
    setCycles(prev => [cycle, ...prev]);
    return cycle;
  }, []);

  const updateCycle = useCallback(async (id: string, data: Partial<Omit<AppraisalCycle, 'id' | 'createdAt'>>): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const payload: Record<string, unknown> = {};
    if (data.name)      payload.name       = data.name;
    if (data.startDate) payload.start_date = data.startDate;
    if (data.endDate)   payload.end_date   = data.endDate;
    if (data.status)    payload.status     = data.status;
    const { error: err } = await supabase.from('appraisal_cycles').update(payload).eq('id', id);
    if (err) throw err;
    setCycles(prev => prev.map(c => c.id === id ? { ...c, ...data } : c));
  }, []);

  // --- Evaluation Committees ---

  const createCommittee = useCallback(async (data: Omit<PMSEvaluationCommittee, 'id' | 'createdAt' | 'members'>): Promise<PMSEvaluationCommittee> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { data: row, error: err } = await supabase
      .from('pms_evaluation_committees')
      .insert({ name: data.name, description: data.description, cycle_id: data.cycleId, tier: data.tier })
      .select()
      .single();
    if (err) throw err;
    const committee = { ...mapCommitteeRow(row as Record<string, unknown>), members: [] };
    setCommittees(prev => [committee, ...prev]);
    return committee;
  }, []);

  const addCommitteeMember = useCallback(async (committeeId: string, userId: string, role: PMSEvaluationCommitteeMember['role']): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { data: row, error: err } = await supabase
      .from('pms_evaluation_committee_members')
      .insert({ committee_id: committeeId, user_id: userId, role })
      .select()
      .single();
    if (err) throw err;
    const member = mapCommitteeMemberRow(row as Record<string, unknown>);
    setCommittees(prev => prev.map(c =>
      c.id === committeeId ? { ...c, members: [...(c.members ?? []), member] } : c
    ));
  }, []);

  const removeCommitteeMember = useCallback(async (memberId: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { error: err } = await supabase.from('pms_evaluation_committee_members').delete().eq('id', memberId);
    if (err) throw err;
    setCommittees(prev => prev.map(c => ({
      ...c,
      members: c.members?.filter(m => m.id !== memberId) ?? [],
    })));
  }, []);

  // --- Empowered Committee configuration ---

  const addEmpoweredMember = useCallback(async (cycleId: string, userId: string, isChairman: boolean): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { data: row, error: err } = await supabase
      .from('pms_empowered_committee_members')
      .insert({ cycle_id: cycleId, user_id: userId, is_chairman: isChairman })
      .select()
      .single();
    if (err) throw err;
    setEmpoweredMembers(prev => [...prev, mapEmpoweredMemberRow(row as Record<string, unknown>)]);
  }, []);

  const removeEmpoweredMember = useCallback(async (memberId: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { error: err } = await supabase.from('pms_empowered_committee_members').delete().eq('id', memberId);
    if (err) throw err;
    setEmpoweredMembers(prev => prev.filter(m => m.id !== memberId));
  }, []);

  // --- Grievance Redressal Committee ---

  const addGrievanceMember = useCallback(async (cycleId: string, userId: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { data: row, error: err } = await supabase
      .from('pms_grievance_members')
      .insert({ cycle_id: cycleId, user_id: userId })
      .select()
      .single();
    if (err) throw err;
    setGrievanceMembers(prev => [...prev, mapGrievanceMemberRow(row as Record<string, unknown>)]);
  }, []);

  const removeGrievanceMember = useCallback(async (memberId: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { error: err } = await supabase.from('pms_grievance_members').delete().eq('id', memberId);
    if (err) throw err;
    setGrievanceMembers(prev => prev.filter(m => m.id !== memberId));
  }, []);

  // --- Reports ---

  const createReport = useCallback(async (cycleId: string): Promise<PMSReport> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    if (!user) throw new Error('Not authenticated');
    const { data: existing } = await supabase
      .from('pms_reports')
      .select('*')
      .eq('cycle_id', cycleId)
      .eq('scientist_id', user.id)
      .maybeSingle();
    if (existing) return mapReportRow(existing as Record<string, unknown>);

    const { data: row, error: err } = await supabase
      .from('pms_reports')
      .insert({ cycle_id: cycleId, scientist_id: user.id })
      .select()
      .single();
    if (err) throw err;
    const report = mapReportRow(row as Record<string, unknown>);
    setReports(prev => [report, ...prev]);
    return report;
  }, [user]);

  // Stable identity: EvaluateReport refetches whenever this changes.
  const getReport = useCallback(async (reportId: string): Promise<PMSReport & { sections: PMSReportSection[]; annexures: PMSAnnexure[]; awpActivities: PMSAWPActivity[] }> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const [reportRes, sectionsRes, annexuresRes, awpRes] = await Promise.all([
      supabase.from('pms_reports').select('*, appraisal_cycles(*)').eq('id', reportId).single(),
      supabase.from('pms_report_sections').select('*').eq('report_id', reportId),
      supabase.from('pms_annexures').select('*').eq('report_id', reportId).order('uploaded_at'),
      supabase.from('pms_awp_activities').select('*').eq('report_id', reportId).order('created_at'),
    ]);
    if (reportRes.error) throw reportRes.error;
    if (sectionsRes.error) throw sectionsRes.error;
    if (annexuresRes.error) throw annexuresRes.error;
    if (awpRes.error) throw awpRes.error;
    const report = {
      ...mapReportRow(reportRes.data as Record<string, unknown>),
      cycle: reportRes.data.appraisal_cycles
        ? mapCycleRow(reportRes.data.appraisal_cycles as Record<string, unknown>)
        : undefined,
    };
    return {
      ...report,
      sections: sectionsRes.data ? sectionsRes.data.map(r => mapSectionRow(r as Record<string, unknown>)) : [],
      annexures: annexuresRes.data ? annexuresRes.data.map(r => mapAnnexureRow(r as Record<string, unknown>)) : [],
      awpActivities: awpRes.data ? awpRes.data.map(r => mapAWPActivityRow(r as Record<string, unknown>)) : [],
    };
  }, []);

  const saveSection = useCallback(async (reportId: string, sectionKey: string, data: Record<string, unknown>): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { error: err } = await supabase
      .from('pms_report_sections')
      .upsert({ report_id: reportId, section_key: sectionKey, data }, { onConflict: 'report_id,section_key' });
    if (err) throw err;
  }, []);

  const saveBasicInfo = useCallback(async (reportId: string, data: BasicInfoPayload): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { error: err } = await supabase
      .from('pms_reports')
      .update({
        previous_pms_submitted_on_time: data.previousPmsSubmittedOnTime,
        previous_pms_submission_date: data.previousPmsSubmissionDate,
        period_from: data.periodFrom,
        period_to: data.periodTo,
        self_score: data.selfScore,
      })
      .eq('id', reportId);
    if (err) throw err;
    setReports(prev => prev.map(r => r.id === reportId ? { ...r, ...data } : r));
  }, []);

  const saveAWPActivities = useCallback(async (
    reportId: string,
    activities: Omit<PMSAWPActivity, 'id' | 'reportId' | 'createdAt' | 'updatedAt'>[]
  ): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const payload = activities.map(a => ({
      nature_of_activity: a.natureOfActivity,
      role: a.role,
      time_committed_percentage: a.timeCommittedPercentage,
      milestones: a.milestones,
    }));
    if (typeof supabase.rpc === 'function') {
      const { error: rpcErr } = await supabase.rpc('pms_save_awp_activities', {
        p_report_id: reportId,
        p_activities: payload,
      });
      if (rpcErr) throw rpcErr;
      return;
    }
    const { error: delErr } = await supabase.from('pms_awp_activities').delete().eq('report_id', reportId);
    if (delErr) throw delErr;
    if (activities.length === 0) return;
    const { error: insErr } = await supabase.from('pms_awp_activities').insert(
      payload.map(a => ({ report_id: reportId, ...a }))
    );
    if (insErr) throw insErr;
  }, []);

  const uploadSignature = useCallback(async (reportId: string, file: File): Promise<string> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const rawExt = file.name.includes('.') ? file.name.split('.').pop() ?? 'png' : 'png';
    const ext = rawExt.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'png';
    const path = `${reportId}/signature_${Date.now()}.${ext}`;
    const { error: err } = await supabase.storage.from('signatures').upload(path, file, { upsert: true });
    if (err) throw err;
    const { error: updateErr } = await supabase
      .from('pms_reports')
      .update({ signature_url: path })
      .eq('id', reportId);
    if (updateErr) throw updateErr;
    return path;
  }, []);

  const uploadAnnexure = useCallback(async (reportId: string, file: File): Promise<PMSAnnexure> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'file';
    const path = `${reportId}/${Date.now()}_${safeName}`;
    const { error: uploadErr } = await supabase.storage.from('annexures').upload(path, file);
    if (uploadErr) throw uploadErr;
    const { data: row, error: dbErr } = await supabase
      .from('pms_annexures')
      .insert({ report_id: reportId, file_name: file.name, file_path: path, file_size: file.size, mime_type: file.type })
      .select()
      .single();
    if (dbErr) throw dbErr;
    // Dual-write into the unified registry (T1). Non-fatal.
    void registerDocument({
      entityType: 'pms_report',
      entityId: reportId,
      docType: 'annexure',
      title: file.name,
      storageBucket: 'annexures',
      storagePath: path,
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type,
      accessTier: 'confidential',
    });
    return mapAnnexureRow(row as Record<string, unknown>);
  }, []);

  const deleteAnnexure = useCallback(async (annexureId: string, filePath: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { error: storageErr } = await supabase.storage.from('annexures').remove([filePath]);
    if (storageErr) throw storageErr;
    const { error: dbErr } = await supabase.from('pms_annexures').delete().eq('id', annexureId);
    if (dbErr) throw dbErr;
    void unregisterDocument('annexures', filePath);
  }, []);

  const submitReport = useCallback(async (reportId: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    const { error: err } = await supabase.rpc('pms_submit_report', { p_report_id: reportId });
    if (err) throw err;
    setReports(prev => prev.map(r => r.id === reportId ? { ...r, status: 'SUBMITTED' as const } : r));
  }, [user]);

  const getSignedUrl = useCallback(async (path: string, bucket: 'signatures' | 'annexures'): Promise<string> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { data, error: err } = await supabase.storage.from(bucket).createSignedUrl(path, 3600);
    if (err) throw err;
    return data.signedUrl;
  }, []);

  // --- Admin business rules ---

  const setDutyDays = useCallback(async (reportId: string, dutyDays: number): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    const { error: err } = await supabase.rpc('pms_set_duty_days', {
      p_report_id: reportId,
      p_duty_days: dutyDays,
    });
    if (err) throw err;
    setReports(prev => prev.map(r => r.id === reportId ? { ...r, dutyDays } : r));
  }, [user]);

  const markNotAssessed = useCallback(async (reportId: string, remark?: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    const { error: err } = await supabase.rpc('pms_mark_not_assessed', {
      p_report_id: reportId,
      p_remark: remark ?? null,
    });
    if (err) throw err;
    await loadData();
  }, [user, loadData]);

  const recordNonSubmission = useCallback(async (reportId: string, certificate: File): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    const safeName = certificate.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'certificate';
    const path = `${reportId}/non_submission_${Date.now()}_${safeName}`;
    const { error: uploadErr } = await supabase.storage.from('annexures').upload(path, certificate);
    if (uploadErr) throw uploadErr;
    const { error: err } = await supabase.rpc('pms_record_non_submission', {
      p_report_id: reportId,
      p_cert_path: path,
    });
    if (err) throw err;
    await loadData();
  }, [user, loadData]);

  const condoneDelay = useCallback(async (reportId: string, condonedUntil: string, reason: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    const { error: err } = await supabase.rpc('pms_condone_delay', {
      p_report_id: reportId,
      p_condoned_until: condonedUntil,
      p_reason: reason,
    });
    if (err) throw err;
    await loadData();
  }, [user, loadData]);

  // --- Evaluation flow ---

  const assignEvaluators = useCallback(async (reportId: string, committeeId: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    const { error: err } = await supabase.rpc('pms_assign_evaluators', {
      p_report_id: reportId,
      p_committee_id: committeeId,
    });
    if (err) throw err;
    setReports(prev => prev.map(r =>
      r.id === reportId ? { ...r, status: 'UNDER_EVALUATION_COMMITTEE_REVIEW' as const } : r
    ));
  }, [user]);


  const saveEvaluationScores = useCallback(async (evaluationId: string, payload: EvaluationPayload): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    const { data: row, error: err } = await supabase
      .from('pms_evaluations')
      .update({ ...evaluationUpdatePayload(payload), status: 'IN_PROGRESS' })
      .eq('id', evaluationId)
      .select()
      .single();
    if (err) throw err;
    const mapped = mapEvaluationRow(row as Record<string, unknown>);
    setEvaluations(prev => prev.map(e => (e.id === evaluationId ? mapped : e)));
  }, [user]);

  const completeEvaluation = useCallback(async (evaluationId: string, payload: EvaluationPayload): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    const { error: err } = await supabase
      .from('pms_evaluations')
      .update({ ...evaluationUpdatePayload(payload), status: 'COMPLETED' })
      .eq('id', evaluationId);
    if (err) throw err;
    await loadData();
  }, [user, loadData]);

  // Senior tracks (Annexure-I / II) have no 0–100 score: Appendix-C is a
  // categorical pen picture plus a ~100 word narrative. scores/total_score are
  // left at their defaults so the standard-track scoring rules never see them.
  const savePenPicture = useCallback(async (evaluationId: string, penPicture: PenPicture, complete: boolean): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    if (complete && !penPicture.narrative.trim()) {
      throw new Error('An evaluation report is required before submitting the appraisal');
    }
    const { data: row, error: err } = await supabase
      .from('pms_evaluations')
      .update({
        pen_picture: penPicture,
        comments: penPicture.narrative,
        status: complete ? 'COMPLETED' : 'IN_PROGRESS',
      })
      .eq('id', evaluationId)
      .select()
      .single();
    if (err) throw err;
    if (complete) {
      await loadData();
      return;
    }
    const mapped = mapEvaluationRow(row as Record<string, unknown>);
    setEvaluations(prev => prev.map(e => (e.id === evaluationId ? mapped : e)));
  }, [user, loadData]);

  const getReportEvaluations = useCallback(async (reportId: string): Promise<PMSEvaluation[]> => {
    if (!supabase) return [];
    const { data, error: err } = await supabase
      .from('pms_evaluations')
      .select('*')
      .eq('report_id', reportId);
    if (err) throw err;
    return data ? data.map(r => mapEvaluationRow(r as Record<string, unknown>)) : [];
  }, []);

  const getCommitteeDecision = useCallback(async (reportId: string): Promise<PMSCommitteeDecision | null> => {
    if (!supabase) return null;
    const { data, error: err } = await supabase
      .from('pms_committee_decisions')
      .select('*')
      .eq('report_id', reportId)
      .maybeSingle();
    if (err) throw err;
    return data ? mapCommitteeDecisionRow(data as Record<string, unknown>) : null;
  }, []);

  // File the finalized report PDF (permanent record + RAG registry, T2).
  const refileFinalizedReport = useCallback(async (reportId: string): Promise<boolean> => {
    try {
      const [full, decision] = await Promise.all([getReport(reportId), getCommitteeDecision(reportId)]);
      return await fileFinalizedReport({
        report: full,
        sections: full.sections,
        annexures: full.annexures,
        finalScore: decision?.finalScore ?? null,
        justification: decision?.justification ?? full.systemRemark ?? null,
        panelScore: decision?.panelScore ?? null,
        ecAction: decision?.ecAction ?? null,
      });
    } catch (e) {
      console.error('[pms] finalized filing failed', e);
      return false;
    }
  }, [getReport, getCommitteeDecision]);

  const finalizeReport = useCallback(async (reportId: string, decision: FinalDecisionPayload): Promise<boolean> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    assertScoreInRange(decision.finalScore, 'Final score');
    assertScoreReasons(decision.finalScore, decision);
    if (!decision.justification.trim()) throw new Error('Justification is required to finalize the report');
    const current = reports.find(r => r.id === reportId);
    if (current && current.status === 'FINALIZED') {
      throw new Error('Report is already finalized');
    }
    const { error: err } = await supabase.rpc('pms_finalize_report', {
      p_report_id: reportId,
      p_final_score: decision.finalScore,
      p_justification: decision.justification,
      p_reasons_outstanding: decision.reasonsForOutstanding ?? null,
      p_reasons_below: decision.reasonsBelowThreshold ?? null,
      p_suggestions: decision.suggestionsForImprovement ?? null,
    });
    if (err) throw err;
    setReports(prev => prev.map(r =>
      r.id === reportId ? { ...r, status: 'FINALIZED' as const } : r
    ));

    return refileFinalizedReport(reportId);
  }, [user, reports, refileFinalizedReport]);

  const finalizeSeniorReport = useCallback(async (reportId: string, remarks: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    if (remarks.trim().length < 50) {
      throw new Error('Review remarks must be at least 50 characters');
    }
    const { error: err } = await supabase.rpc('pms_finalize_senior_report', {
      p_report_id: reportId,
      p_remarks: remarks,
    });
    if (err) throw err;
    await loadData();
  }, [user, loadData]);

  // --- Representation / grievance ---

  const submitRepresentation = useCallback(async (reportId: string, grounds: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    const { error: err } = await supabase.rpc('pms_submit_representation', {
      p_report_id: reportId,
      p_grounds: grounds,
    });
    if (err) throw err;
    await loadData();
  }, [user, loadData]);

  const resolveRepresentation = useCallback(async (reportId: string, resolution: string, revised?: FinalDecisionPayload, malaFideReasons?: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    if (revised) {
      assertScoreInRange(revised.finalScore, 'Revised score');
      assertScoreReasons(revised.finalScore, revised);
    }
    const { error: err } = await supabase.rpc('pms_resolve_representation', {
      p_report_id: reportId,
      p_resolution: resolution,
      p_revised_score: revised?.finalScore ?? null,
      p_reasons_outstanding: revised?.reasonsForOutstanding ?? null,
      p_reasons_below: revised?.reasonsBelowThreshold ?? null,
      p_suggestions: revised?.suggestionsForImprovement ?? null,
      p_mala_fide: malaFideReasons != null,
      p_mala_fide_reasons: malaFideReasons ?? null,
    });
    if (err) throw err;
    await loadData();
  }, [user, loadData]);

  const addRepresentationObservation = useCallback(async (representationId: string, body: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    ensureUser(user);
    const { error: err } = await supabase.rpc('pms_add_representation_observation', {
      p_representation_id: representationId,
      p_body: body,
    });
    if (err) throw err;
    await loadData();
  }, [user, loadData]);

  const markNotificationRead = useCallback(async (id: string): Promise<void> => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { error: err } = await supabase
      .from('pms_notifications')
      .update({ read: true })
      .eq('id', id);
    if (err) throw err;
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
  }, []);

  const acceptAppNotification = useCallback(async (id: string): Promise<string | null> => {
    const link = await acceptNotification(id);
    setAppNotifications(prev => prev.map(n => n.id === id ? { ...n, status: 'accepted' } : n));
    return link;
  }, []);

  const setAppNotificationStatus = useCallback(async (id: string, status: NotificationStatus): Promise<void> => {
    await updateNotificationStatus(id, status);
    setAppNotifications(prev => prev.map(n => n.id === id ? { ...n, status } : n));
  }, []);

  const personName = useCallback((id: string) => peopleNames.get(id) ?? `${id.slice(0, 8)}…`, [peopleNames]);

  const value = useMemo(() => ({
    personName,
    cycles, reports, committees, empoweredMembers, grievanceMembers,
    evaluations, representations, notifications, appNotifications, isLoading, error,
    createCycle, updateCycle,
    createCommittee, addCommitteeMember, removeCommitteeMember,
    addEmpoweredMember, removeEmpoweredMember,
    addGrievanceMember, removeGrievanceMember,
    createReport, getReport, saveSection, saveBasicInfo, saveAWPActivities,
    uploadSignature, uploadAnnexure, deleteAnnexure,
    submitReport, getSignedUrl,
    setDutyDays, markNotAssessed, recordNonSubmission, condoneDelay,
    assignEvaluators, saveEvaluationScores, completeEvaluation, savePenPicture,
    getReportEvaluations,
    getCommitteeDecision, finalizeReport, refileFinalizedReport, finalizeSeniorReport,
    submitRepresentation, resolveRepresentation, addRepresentationObservation,
    markNotificationRead, setAppNotificationStatus, acceptAppNotification,
    refreshData: loadData,
  }), [
    personName,
    cycles, reports, committees, empoweredMembers, grievanceMembers, evaluations, representations,
    notifications, appNotifications, isLoading, error, createCycle, updateCycle, createCommittee,
    addCommitteeMember, removeCommitteeMember, addEmpoweredMember, removeEmpoweredMember,
    addGrievanceMember, removeGrievanceMember, createReport, getReport, saveSection, saveBasicInfo,
    saveAWPActivities, uploadSignature, uploadAnnexure, deleteAnnexure, submitReport, getSignedUrl,
    setDutyDays, markNotAssessed, recordNonSubmission, condoneDelay, assignEvaluators,
    saveEvaluationScores, completeEvaluation, savePenPicture, getReportEvaluations,
    getCommitteeDecision, finalizeReport, refileFinalizedReport, finalizeSeniorReport,
    submitRepresentation, resolveRepresentation, addRepresentationObservation, markNotificationRead, setAppNotificationStatus, acceptAppNotification,
    loadData,
  ]);

  return (
    <PMSContext.Provider value={value}>
      {children}
    </PMSContext.Provider>
  );
}

export function usePMS(): PMSContextType {
  const ctx = useContext(PMSContext);
  if (!ctx) throw new Error('usePMS must be used inside PMSProvider');
  return ctx;
}
