import type { DivisionInfo, StaffMember, ProjectInfo, ProjectStaff, PhDStudent, PhDMilestone, Equipment, ScientificOutput, IPIntelligence, MoU, TechTransfer, ContractStaff, VacancyAdvertisement, VacancyApplication, Committee, CommitteeMember, Meeting, AgendaItem, ActionItem, MeetingDocument, Ticket, TicketResponse, TicketEvent, HelpdeskRouting, CalendarEvent, Holiday, ImportEvent, ContributionRequest, ContributionEvent, DataSteward } from '../types';

/**
 * These mappers will eventually transform raw Supabase rows 
 * (which might have snake_case or different types) into our 
 * strongly-typed frontend models.
 * 
 * For now, they act as passthrough functions for the mock data,
 * but this creates the necessary boundary for when we connect the DB.
 */

export const mapDivisionRow = (row: any): DivisionInfo => {
  return {
    divCode: row.divCode || row.div_code || '',
    divName: row.divName || row.div_name || '',
    divDescription: row.divDescription || row.div_description || '',
    divResearchAreas: row.divResearchAreas || row.div_research_areas || '',
    divHoD: row.divHoD || row.div_hod || '',
    divHoDID: row.divHoDID || row.div_hod_id || '',
    divSanctionedstrength: parseInt(row.divSanctionedstrength || row.div_sanctionedstrength || '0', 10),
    divCurrentStrength: parseInt(row.divCurrentStrength || row.div_current_strength || '0', 10),
    divStatus: row.divStatus || row.div_status || 'Active',
  };
};

export const mapStaffRow = (row: any): StaffMember => {
  return {
    ID: String(row.ID || row.id || ''),
    user_id: row.user_id ?? null,
    LabCode: row.LabCode || row.lab_code || '',
    EmployeeType: row.EmployeeType || row.employee_type || '',
    Name: row.Name || row.name || '',
    Designation: row.Designation || row.designation || '',
    Group: row.Group || row.group_name || '',
    Division: row.Division || row.division || '',
    DoAPP: row.DoAPP || row.doapp || '',
    DOJ: row.DOJ || row.doj || '',
    DOB: row.DOB || row.dob || '',
    Cat: row.Cat || row.cat || '',
    AppointmentType: row.AppointmentType || row.appointment_type || '',
    Level: String(row.Level || row.level || ''),
    CoreArea: row.CoreArea || row.core_area || '',
    Expertise: row.Expertise || row.expertise || '',
    Email: row.Email || row.email || '',
    Ext: String(row.Ext || row.ext || ''),
    VidwanID: row.VidwanID || row.vidwan_id || '',
    ReportingID: String(row.ReportingID || row.reporting_id || ''),
    HighestQualification: row.HighestQualification || row.highest_qualification || '',
    Gender: row.Gender || row.gender || '',
    orcid: row.orcid ?? null,
  };
};

export const mapProjectRow = (row: any): ProjectInfo => {
  return {
    ProjectID: row.ProjectID || row.project_id || '',
    ProjectNo: row.ProjectNo || row.project_no || '',
    ProjectName: row.ProjectName || row.project_name || '',
    FundType: row.FundType || row.fund_type || '',
    SponsorerType: row.SponsorerType || row.sponsorer_type || '',
    SponsorerName: row.SponsorerName || row.sponsorer_name || '',
    ProjectCategory: row.ProjectCategory || row.project_category || '',
    ProjectStatus: row.ProjectStatus || row.project_status || '',
    StartDate: row.StartDate || row.start_date || '',
    CompletioDate: row.CompletioDate || row.completio_date || row.completion_date || '',
    SanctionedCost: String(row.SanctionedCost || row.sanctioned_cost || ''),
    UtilizedAmount: String(row.UtilizedAmount || row.utilized_amount || ''),
    PrincipalInvestigator: row.PrincipalInvestigator || row.principal_investigator || '',
    DivisionCode: row.DivisionCode || row.division_code || '',
    Extension: row.Extension || row.extension || '',
    ApprovalAuthority: row.ApprovalAuthority || row.approval_authority || '',
    stage: row.stage ?? null,
    track: row.track ?? null,
    piStaffId: row.pi_staff_id ?? null,
    proposalId: row.proposal_id ?? null,
    legacyCompletedAt: row.legacy_completed_at ?? null,
    themeCode: row.theme_code ?? null,
    trlTarget: row.trl_target ?? null,
    trlReached: row.trl_reached ?? null,
    mouId: row.mou_id ?? null,
    overheadPct: row.overhead_pct != null ? Number(row.overhead_pct) : null,
    gstApplicable: Boolean(row.gst_applicable),
    sanctionRef: row.sanction_ref ?? null,
    sanctionDate: row.sanction_date ?? null,
  };
};

export const mapProjectStaffRow = (row: any): ProjectStaff => ({
  id: String(row.id || row.ID || ''),
  ProjectNo: row.ProjectNo || row.project_no || '',
  StaffName: row.StaffName || row.staff_name || '',
  Designation: row.Designation || row.designation || '',
  RecruitmentCycle: row.RecruitmentCycle || row.recruitment_cycle || '',
  DateOfJoining: row.DateOfJoining || row.date_of_joining || '',
  DateOfProjectDuration: row.DateOfProjectDuration || row.date_of_project_duration || '',
  PIName: row.PIName || row.pi_name || '',
  DivisionCode: row.DivisionCode || row.division_code || '',
  projectId: row.project_id ?? null,
  staffId: row.staff_id ?? null,
  personId: row.person_id ?? null,
});

export const mapPhDStudentRow = (row: any): PhDStudent => ({
  EnrollmentNo: row.EnrollmentNo || row.enrollment_no || '',
  StudentName: row.StudentName || row.student_name || '',
  Specialization: row.Specialization || row.specialization || '',
  SupervisorName: row.SupervisorName || row.supervisor_name || '',
  CoSupervisorName: row.CoSupervisorName || row.co_supervisor_name || 'None',
  FellowshipDetails: row.FellowshipDetails || row.fellowship_details || '',
  fellowship_end: row.fellowship_end ?? null,
  CurrentStatus: row.CurrentStatus || row.current_status || '',
  ThesisTitle: row.ThesisTitle || row.thesis_title || '',
  ProjectNo: row.ProjectNo || row.project_no || '',
  DivisionCode: row.DivisionCode || row.division_code || '',
  projectId: row.project_id ?? null,
  userId: row.user_id ?? null,
  supervisorStaffId: row.supervisor_staff_id ?? null,
  coSupervisorStaffId: row.cosupervisor_staff_id ?? null,
});

export const mapEquipmentRow = (row: any): Equipment => ({
  UInsID: row.UInsID || row.u_ins_id || row.id || '',
  instrument_code: row.instrument_code || row.InstrumentCode || undefined,
  Name: row.Name || row.Name_Equipment || row.name || '',
  serial_number: row.serial_number || row.SerialNumber || undefined,
  manufacturer: row.manufacturer || row.Manufacturer || undefined,
  year_of_manufacture: row.year_of_manufacture ? Number(row.year_of_manufacture) : undefined,
  EndUse: row.EndUse || row.End_Use || row.end_use || '',
  lab_id: row.lab_id || undefined,
  Division: row.Division || row.division || '',
  IndenterName: row.IndenterName || row.indenter_name || '',
  owner_user_id: row.owner_user_id || undefined,
  OperatorName: row.OperatorName || row.operator_name || '',
  Location: row.Location || row.location || '',
  amc_end_date: row.amc_end_date || undefined,
  WorkingStatus: row.WorkingStatus || row.working_status || '',
  Movable: row.Movable || row.movable || '',
  RequirementInstallation: row.RequirementInstallation || row.requirement_installation || '',
  purchase_cost: row.purchase_cost != null ? Number(row.purchase_cost) : undefined,
  procurement_date: row.procurement_date || undefined,
  Justification: row.Justification || row.justification || '',
  Remark: row.Remark || row.remark || '',
  projectId: row.project_id ?? null,
});

export const mapLabRow = (row: any): import('../types').Lab => ({
  id: row.id || '',
  lab_code: row.lab_code || '',
  lab_name: row.lab_name || '',
  div_code: row.div_code || undefined,
});

export const mapScientificOutputRow = (row: any): ScientificOutput => ({
  id: String(row.id || ''),
  title: row.title || '',
  authors: Array.isArray(row.authors) ? row.authors : [],
  journal: row.journal || '',
  year: parseInt(row.year || '0', 10),
  doi: row.doi || undefined,
  impactFactor: row.impact_factor != null ? parseFloat(row.impact_factor) : undefined,
  citationCount: row.citation_count != null ? parseInt(row.citation_count, 10) : undefined,
  divisionCode: row.division_code || '',
  projectId: row.project_id ?? null,
});

export const mapIPIntelligenceRow = (row: any): IPIntelligence => ({
  id: String(row.id || ''),
  title: row.title || '',
  type: row.type || 'Patent',
  status: row.status || 'Filed',
  filingDate: row.filing_date || '',
  grantDate: row.grant_date || undefined,
  inventors: Array.isArray(row.inventors) ? row.inventors : [],
  divisionCode: row.division_code || '',
  projectId: row.project_id ?? null,
});

export const mapPhDMilestoneRow = (row: any): PhDMilestone => ({
  id: String(row.id || ''),
  enrollmentNo: row.enrollment_no || '',
  milestone: row.milestone || 'Joining',
  dueDate: row.due_date || undefined,
  completedDate: row.completed_date || undefined,
  remarks: row.remarks || undefined,
});

export const mapMoURow = (row: any): MoU => ({
  id: String(row.id || ''),
  partnerName: row.partner_name || '',
  partnerType: row.partner_type || 'Other',
  purpose: row.purpose || '',
  signedDate: row.signed_date || '',
  validUntil: row.valid_until || '',
  status: row.status || 'Active',
  divisionCode: row.division_code || '',
  linkedProjectNo: row.linked_project_no || undefined,
  remarks: row.remarks || undefined,
  projectId: row.project_id ?? null,
});

export const mapTechTransferRow = (row: any): TechTransfer => ({
  id: String(row.id || ''),
  technologyTitle: row.technology_title || '',
  licensee: row.licensee || '',
  licenseeType: row.licensee_type || 'Other',
  agreementType: row.agreement_type || 'License',
  agreementDate: row.agreement_date || '',
  valueLakhs: row.value_lakhs != null && row.value_lakhs !== '' ? parseFloat(row.value_lakhs) : undefined,
  status: row.status || 'Signed',
  linkedProjectNo: row.linked_project_no || undefined,
  linkedIpId: row.linked_ip_id || undefined,
  divisionCode: row.division_code || '',
  remarks: row.remarks || undefined,
  projectId: row.project_id ?? null,
});

export const mapContractStaffRow = (row: any): ContractStaff => ({
  id: String(row.id || row.ID || ''),
  Name: row.Name || row.name || '',
  Designation: row.Designation || row.designation || '',
  Division: row.Division || row.division || '',
  DateOfJoining: row.DateOfJoining || row.date_of_joining || '',
  ContractEndDate: row.ContractEndDate || row.contract_end_date || '',
  LabCode: row.LabCode || row.lab_code || '',
  DateOfBirth: row.DateOfBirth || row.date_of_birth || '',
  AttachedToStaffID: row.AttachedToStaffID || row.attached_to_staff_id || '',
  service: row.service || '',
  contractor: row.contractor || '',
  unit: row.unit || '',
});

export const mapVacancyAdvertisementRow = (row: any): VacancyAdvertisement => ({
  id: String(row.id || ''),
  advtNo: row.advt_no || String(row.id || ''),
  title: row.title || '',
  description: row.description || '',
  // designation / numberOfPositions live on vacancy_posts; withPostTotals fills them.
  designation: '',
  division: row.division_code || '',
  numberOfPositions: 0,
  applicationDeadline: row.closing_date || '',
  createdAt: row.createdAt || row.created_at || row.issue_date || '',
  status: row.status || 'Open',
  staffCategory: row.staff_category || 'Permanent',
  driveStage: row.drive_stage,
});

export const mapVacancyApplicationRow = (row: any): VacancyApplication => ({
  id: String(row.id || ''),
  vacancyId: String(row.advertisement_id || ''),
  postId: row.post_id ?? undefined,
  candidateName: row.candidate_name || '',
  email: row.email || '',
  phoneNumber: row.phone || '',
  qualifications: row.qualifications || '',
  experience: row.experience || '',
  applicationDate: row.applied_on || '',
  status: row.status || 'Received',
  notes: row.notes || undefined,
});

// ──────────────────────────────────────────────────────────────
// v1.0 Committees & Helpdesk Mappers
// ──────────────────────────────────────────────────────────────

export const mapCommitteeRow = (row: any): Committee => ({
  id: row.id || '',
  name: row.name || '',
  committee_type: row.committee_type || '',
  mandate: row.mandate || '',
  chairperson_id: row.chairperson_id || '',
  secretary_id: row.secretary_id || '',
  status: row.status || 'Active',
  formed_date: row.formed_date || '',
  created_at: row.created_at || '',
  confidentiality: row.confidentiality || 'institute',
  parent_committee_id: row.parent_committee_id ?? null,
  rule_key: row.rule_key ?? null,
  sign_policy: row.sign_policy || 'CHAIR_SECRETARY',
  dissolved_on: row.dissolved_on ?? null,
  dissolution_ref: row.dissolution_ref ?? null,
});

export const mapCommitteeMemberRow = (row: any): CommitteeMember => ({
  id: row.id || '',
  committee_id: row.committee_id || '',
  staff_id: row.staff_id || '',
  role: row.role || 'Member',
});

export const mapMeetingRow = (row: any): Meeting => ({
  id: row.id || '',
  committee_id: row.committee_id || '',
  meeting_date: row.meeting_date || '',
  venue: row.venue || '',
  title: row.title || '',
  summary: row.summary || '',
  status: row.status || 'Scheduled',
  created_at: row.created_at || '',
  teams_url: row.teams_url ?? null,
  pamphlet_url: row.pamphlet_url ?? null,
  stage: row.stage || 'PLANNED',
  meeting_no: row.meeting_no ?? null,
  starts_at: row.starts_at ?? null,
  ends_at: row.ends_at ?? null,
  mode: row.mode || 'IN_PERSON',
  term_id: row.term_id ?? null,
  adjourned_from_id: row.adjourned_from_id ?? null,
  notice_days: row.notice_days ?? null,
});

export const mapAgendaItemRow = (row: any): AgendaItem => ({
  id: row.id || '',
  meeting_id: row.meeting_id || '',
  sequence: Number(row.sequence) || 0,
  description: row.description || '',
  proposed_by: row.proposed_by || '',
  status: row.status || 'Pending',
  item_type: row.item_type || 'OTHER',
  title: row.title || '',
  presenter_staff_id: row.presenter_staff_id ?? null,
  minutes_allotted: row.minutes_allotted ?? null,
  proposal_state: row.proposal_state || 'ACCEPTED',
});

export const mapActionItemRow = (row: any): ActionItem => ({
  id: row.id || '',
  meeting_id: row.meeting_id || null,
  source: row.source || 'meeting',
  task: row.task || '',
  assigned_to: row.assigned_to || '',
  assigned_staff_id: row.assigned_staff_id ?? null,
  deadline: row.deadline || '',
  status: row.status || 'Pending',
  completed_at: row.completed_at || null,
  notes: row.notes || '',
  priority: row.priority || 'NORMAL',
});

export const mapMeetingDocumentRow = (row: any): MeetingDocument => ({
  id: row.id || '',
  meeting_id: row.meeting_id || '',
  file_name: row.file_name || '',
  storage_path: row.storage_path || '',
  uploaded_at: row.uploaded_at || '',
});

export const mapTicketRow = (row: any): Ticket => ({
  id: row.id || '',
  token: row.token || '',
  subject: row.subject || '',
  category: row.category || 'Infrastructure',
  urgency: row.urgency || 'Medium',
  description: row.description || '',
  submitted_by: row.submitted_by || '',
  assigned_to: row.assigned_to || null,
  status: row.status || 'Open',
  created_at: row.created_at || '',
  updated_at: row.updated_at || '',
  resolved_at: row.resolved_at || null,
});

export const mapTicketResponseRow = (row: any): TicketResponse => ({
  id: row.id || '',
  ticket_id: row.ticket_id || '',
  author_id: row.author_id || '',
  message: row.message || '',
  created_at: row.created_at || '',
});

export const mapTicketEventRow = (row: any): TicketEvent => ({
  id: row.id || '',
  ticket_id: row.ticket_id || '',
  event_type: row.event_type || 'StatusChanged',
  // Null is meaningful here (system-generated event), so don't coerce to ''.
  actor_id: row.actor_id ?? null,
  details: row.details || {},
  created_at: row.created_at || '',
});

export const mapHelpdeskRoutingRow = (row: any): HelpdeskRouting => ({
  id: row.id || '',
  category: row.category,
  target_type: row.target_type,
  target_id: row.target_id || '',
});

export const mapCalendarEventRow = (row: any): CalendarEvent => ({
  id: String(row.id || ''),
  title: row.title || '',
  event_date: row.event_date || '',
  event_kind: row.event_kind || 'Custom',
  location: row.location || '',
  teams_url: row.teams_url ?? null,
  pamphlet_url: row.pamphlet_url ?? null,
  description: row.description || '',
  visibility: row.visibility || 'OrgWide',
  division_code: row.division_code ?? null,
  created_by: String(row.created_by || ''),
  created_at: row.created_at || '',
  updated_at: row.updated_at || '',
});

export const mapHolidayRow = (row: any): Holiday => ({
  id: String(row.id || ''),
  holiday_date: row.holiday_date || '',
  name: row.name || '',
  holiday_type: row.holiday_type || 'Gazetted',
  year: parseInt(row.year || '0', 10),
});

export const mapImportEventRow = (row: any): ImportEvent => ({
  id: String(row.id || ''),
  file_type: row.file_type || '',
  row_count: parseInt(row.row_count || '0', 10),
  division_code: row.division_code ?? null,
  uploaded_by: row.uploaded_by || '',
  uploaded_by_email: row.uploaded_by_email || '',
  uploaded_at: row.uploaded_at || '',
});

export const mapContributionRow = (row: any): ContributionRequest => ({
  id: String(row.id),
  domain: row.domain,
  recordRef: row.record_ref ?? null,
  divisionCode: row.division_code ?? null,
  title: row.title ?? '',
  reason: row.reason ?? '',
  link: row.link ?? null,
  requestedBy: row.requested_by ?? null,
  assigneeId: row.assignee_id ?? null,
  delegateId: row.delegate_id ?? null,
  status: row.status,
  dueDate: row.due_date ?? null,
  prefill: row.prefill ?? {},
  response: row.response ?? null,
  createdAt: row.created_at ?? '',
  resolvedAt: row.resolved_at ?? null,
});

export const mapContributionEventRow = (row: any): ContributionEvent => ({
  id: String(row.id),
  requestId: String(row.request_id),
  actorId: row.actor_id ?? null,
  action: row.action,
  fromStatus: row.from_status ?? null,
  toStatus: row.to_status,
  note: row.note ?? null,
  payload: row.payload ?? {},
  createdAt: row.created_at ?? '',
});

export const mapStewardRow = (row: any): DataSteward => ({
  id: String(row.id),
  domain: row.domain,
  divisionCode: row.division_code ?? null,
  userId: String(row.user_id),
  kind: row.kind === 'accountable' ? 'accountable' : 'steward',
  cadenceDays: Number(row.cadence_days ?? 90),
});
