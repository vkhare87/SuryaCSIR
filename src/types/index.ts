// Core entities based on the Excel/CSV data schema
import type { FileType } from '../utils/fileTypes';

export interface DivisionInfo {
  divCode: string;
  divName: string;
  divDescription: string;
  divResearchAreas: string;
  divHoD: string;
  divHoDID: string; // References StaffMember.ID
  divSanctionedstrength: number;
  divCurrentStrength: number;
  divStatus: 'Active' | 'Inactive';
}

export interface StaffMember {
  ID: string;
  /** auth.users.id when the roster row is linked to a login (20260725000002).
   *  Null until HR reconciles an ambiguous or missing email. */
  user_id: string | null;
  LabCode: string;
  EmployeeType: string;
  Name: string;
  Designation: string;
  Group: string;
  Division: string; // References DivisionInfo.divCode
  DoAPP: string;
  DOJ: string;
  DOB: string;
  Cat: string;
  AppointmentType: string;
  /** Level at entry, for writing only: reads give '' (20261226000008). See useEntryLevel and currentLevel. */
  Level: string;
  CoreArea: string;
  Expertise: string;
  Email: string;
  Ext: string;
  VidwanID: string;
  ReportingID: string; // References StaffMember.ID
  HighestQualification: string;
  Gender: string; // 'Male' | 'Female'
  /** ORCID iD; the person keeps it current (update_own_profile). */
  orcid?: string | null;
}

export interface ProjectInfo {
  ProjectID: string;
  ProjectNo: string;
  ProjectName: string;
  FundType: string;
  SponsorerType: string;
  SponsorerName: string;
  ProjectCategory: string;
  ProjectStatus: string;
  StartDate: string;
  CompletioDate: string;
  SanctionedCost: string;
  UtilizedAmount: string;
  PrincipalInvestigator: string; // May reference StaffName or StaffID
  DivisionCode: string;
  Extension: string;
  ApprovalAuthority: string;
  /** Derived by the database from ProjectStatus; absent until 20261110000002 is applied. */
  stage?: ProjectStage | null;
  /** project_schemes.code — 'ULIP' | 'HQ'; null until PME classifies a legacy project. */
  track?: string | null;
  /** staff."ID" of the PI, when the name resolved to one person. */
  piStaffId?: string | null;
  /** The proposal this project was sanctioned from. */
  proposalId?: string | null;
  /** When PME brought a pre-SURYA project in (sanction by head, money to date). */
  legacyCompletedAt?: string | null;
  /** Theme '01'–'09' (DOMAIN_THEMES order) and TRL 1–9, set by PME or the PI (20261113000007). */
  themeCode?: string | null;
  trlTarget?: number | null;
  trlReached?: number | null;
  /** Optional commercial/BD metadata (Wave 2, 20261227000002). */
  mouId?: string | null;
  overheadPct?: number | null;
  gstApplicable?: boolean;
  sanctionRef?: string | null;
  sanctionDate?: string | null;
}

export type ProjectStage =
  | 'SANCTIONED' | 'ACTIVE' | 'ON_HOLD' | 'CLOSING' | 'CLOSED' | 'ARCHIVED' | 'FORECLOSED';

export type Project = ProjectInfo;

export interface ProjectStaff {
  /** project_staff_persons.id: the same person across projects. */
  personId?: string | null;
  projectId?: string | null;
  staffId?: string | null;
  id: string; // Generated UUID
  ProjectNo: string; // References ProjectInfo.ProjectNo
  StaffName: string;
  Designation: string;
  RecruitmentCycle: string;
  DateOfJoining: string;
  DateOfProjectDuration: string;
  PIName: string;
  DivisionCode: string;
}

export interface PhDStudent {
  projectId?: string | null;
  EnrollmentNo: string;
  StudentName: string;
  Specialization: string;
  SupervisorName: string; // References StaffName
  CoSupervisorName: string;
  FellowshipDetails: string;
  /** ISO date the fellowship money ends; drives the fellowship-end alert. */
  fellowship_end?: string | null;
  CurrentStatus: string;
  ThesisTitle: string;
  ProjectNo: string; // Optional reference to ProjectInfo
  DivisionCode: string;
  /** Login of the student, when HR has linked it. */
  userId?: string | null;
  supervisorStaffId?: string | null;
  coSupervisorStaffId?: string | null;
}

export type PhDMilestoneName =
  | 'Joining' | 'Coursework' | 'Comprehensive Exam' | 'Registration'
  | 'Synopsis Submission' | 'Thesis Submission' | 'Viva Voce' | 'Degree Awarded';

export interface PhDMilestone {
  id: string;
  enrollmentNo: string;
  milestone: PhDMilestoneName;
  dueDate?: string;
  completedDate?: string;
  remarks?: string;
}

export interface Equipment {
  /** Project this came out of (20261110000002 / 20261111000002); null when not linked. */
  projectId?: string | null;
  UInsID: string;
  instrument_code?: string;
  Name: string;
  serial_number?: string;
  manufacturer?: string;
  year_of_manufacture?: number;
  EndUse: string;
  lab_id?: string;
  Division: string;
  IndenterName: string;
  owner_user_id?: string;
  OperatorName: string;
  Location: string;
  amc_end_date?: string;
  WorkingStatus: string;
  Movable: string;
  RequirementInstallation: string;
  purchase_cost?: number;
  procurement_date?: string;
  Justification: string;
  Remark: string;
}

export interface Lab {
  id: string;
  lab_code: string;
  lab_name: string;
  div_code?: string;
}

export interface ScientificOutput {
  /** Project this came out of (20261110000002 / 20261111000002); null when not linked. */
  projectId?: string | null;
  id: string;
  title: string;
  authors: string[];
  journal: string;
  year: number;
  doi?: string;
  impactFactor?: number;
  citationCount?: number;
  divisionCode: string;
}

export interface IPIntelligence {
  /** Project this came out of (20261110000002 / 20261111000002); null when not linked. */
  projectId?: string | null;
  id: string;
  title: string;
  type: 'Patent' | 'Copyright' | 'Design' | 'Trademark';
  status: 'Filed' | 'Published' | 'Granted';
  filingDate: string;
  grantDate?: string;
  inventors: string[];
  divisionCode: string;
}

export interface MoU {
  /** Project this came out of (20261110000002 / 20261111000002); null when not linked. */
  projectId?: string | null;
  id: string;
  partnerName: string;
  partnerType: 'Academic' | 'Industry' | 'Government' | 'International' | 'Other';
  purpose: string;
  signedDate: string;
  validUntil: string;
  status: 'Draft' | 'Active' | 'Expired' | 'Under Renewal' | 'Terminated';
  divisionCode: string;
  linkedProjectNo?: string;
  remarks?: string;
}

export interface TechTransfer {
  /** Project this came out of (20261110000002 / 20261111000002); null when not linked. */
  projectId?: string | null;
  id: string;
  technologyTitle: string;
  licensee: string;
  licenseeType: 'Industry' | 'Startup' | 'PSU' | 'Government' | 'Other';
  agreementType: 'License' | 'Know-how Transfer' | 'Joint Development' | 'Consultancy' | 'Sponsored';
  agreementDate: string;
  valueLakhs?: number;
  status: 'Under Negotiation' | 'Signed' | 'Active' | 'Completed' | 'Terminated';
  linkedProjectNo?: string;
  linkedIpId?: string;
  divisionCode: string;
  remarks?: string;
}

// UI State Types

export type Role =
  | 'Director'
  | 'DivisionHead'
  | 'HOD'
  | 'Scientist'
  | 'Technician'
  | 'HRAdmin'
  | 'FinanceAdmin'
  | 'SystemAdmin'
  | 'MasterAdmin'
  | 'Student'
  | 'ProjectStaff'
  | 'Guest'
  | 'DefaultUser'
  | 'EmpoweredCommittee'
  | 'PME'
  | 'BD';

export interface UserAccount {
  id: string;
  email: string;
  roles: Role[];         // all assigned roles
  activeRole: Role;      // currently active role (drives dashboard view)
  divisionCode: string | null;
  mustChangePassword: boolean;
}

export interface ContractStaff {
  id: string;
  Name: string;
  Designation: string;
  Division: string;
  DateOfJoining: string;
  ContractEndDate: string;
  LabCode: string;
  DateOfBirth: string;
  AttachedToStaffID: string;
  service: string;           // Security, Cleaning & Horticulture, …
  contractor: string;
  unit: string;              // the part of the division: Guest House, Canteen, …
}

export interface VacancyAdvertisement {
  id: string;
  advtNo: string;            // the number people know it by; id is a uuid on live
  title: string;
  description: string;
  designation: string;       // from its vacancy_posts
  division: string;          // division_code
  numberOfPositions: number; // sum of its vacancy_posts.no_of_positions
  applicationDeadline: string; // closing_date
  createdAt: string;
  status: 'Draft' | 'Open' | 'Published' | 'Closed' | 'Cancelled';
  staffCategory: 'Permanent' | 'Project';
  driveStage: 'Application' | 'Walk-in Interview'
            | 'Application Started' | 'Application Closed' | 'Screening' | 'Trade Test Due' | 'Written Test Due'
            | 'Document Verification Pending' | 'Offer Letter Issued' | 'Closed';
}

export interface VacancyApplication {
  id: string;
  vacancyId: string; // References VacancyAdvertisement.id
  postId?: string;   // References vacancy_posts.id
  candidateName: string;
  email: string;
  phoneNumber: string;
  qualifications: string;
  experience: string;
  applicationDate: string;
  status: 'Received' | 'Shortlisted' | 'Interviewed' | 'Selected' | 'Rejected';
  notes?: string;
}

export type UIDensity = 'compact' | 'medium' | 'relaxed';
export type ThemeMode = 'light' | 'dark' | 'system';

// --- v1.0 Committees & Helpdesk ---

export type CommitteeConfidentiality = 'institute' | 'members' | 'confidential';
export type CommitteeSignPolicy = 'CHAIR_SECRETARY' | 'ALL_PRESENT';
export type MeetingStage =
  | 'PLANNED' | 'NOTICE_ISSUED' | 'AGENDA_CIRCULATED'
  | 'HELD' | 'MINUTES_DRAFT' | 'MINUTES_CIRCULATED' | 'MINUTES_SIGNED' | 'CONFIRMED'
  | 'POSTPONED' | 'CANCELLED' | 'ADJOURNED';
export type CommitteeSeat =
  | 'CHAIRPERSON' | 'MEMBER_SECRETARY' | 'CONVENER'
  | 'MEMBER' | 'EXTERNAL_EXPERT' | 'NOMINEE' | 'INVITEE';

export interface Committee {
  id: string;
  name: string;
  committee_type: 'Standing' | 'AdHoc' | 'Review' | 'Advisory';
  mandate: string;
  chairperson_id: string;
  secretary_id: string;
  status: 'Active' | 'Inactive';
  formed_date: string;
  created_at: string;
  confidentiality?: CommitteeConfidentiality;
  parent_committee_id?: string | null;
  rule_key?: string | null;
  sign_policy?: CommitteeSignPolicy;
  dissolved_on?: string | null;
  dissolution_ref?: string | null;
}

export interface CommitteeMember {
  id: string;
  committee_id: string;
  staff_id: string;
  role: 'Member' | 'Invitee' | 'ExternalExpert';
}

export interface CommitteeTerm {
  id: string;
  committee_id: string;
  term_no: number;
  from_on: string;
  to_on: string | null;
  order_ref: string;
  order_document_id: string | null;
  terms_of_reference: string;
  quorum_min: number;
  quorum_needs_chair: boolean;
  cadence_months: number | null;
  status: 'ACTIVE' | 'EXPIRED' | 'SUPERSEDED';
  created_at: string;
}

export interface ExternalMember {
  id: string;
  name: string;
  organisation: string;
  designation: string;
  email: string | null;
  phone: string | null;
  user_id: string | null;
  active: boolean;
  created_at: string;
}

export interface CommitteeMembership {
  id: string;
  committee_id: string;
  term_id: string;
  staff_id: string | null;
  external_member_id: string | null;
  seat: CommitteeSeat;
  from_on: string;
  to_on: string | null;
  ended_reason: string | null;
  created_at: string;
}

export interface Meeting {
  id: string;
  committee_id: string;
  meeting_date: string;
  venue: string;
  title: string;
  summary: string;
  status: 'Scheduled' | 'Completed' | 'Cancelled';
  created_at: string;
  teams_url: string | null;
  pamphlet_url: string | null;
  stage?: MeetingStage;
  meeting_no?: number | null;
  starts_at?: string | null;
  ends_at?: string | null;
  mode?: 'IN_PERSON' | 'ONLINE' | 'HYBRID';
  term_id?: string | null;
  adjourned_from_id?: string | null;
  notice_days?: number | null;
}

export interface AgendaItem {
  id: string;
  meeting_id: string;
  sequence: number;
  description: string;
  proposed_by: string;
  status: 'Pending' | 'Discussed' | 'Deferred';
  item_type?: 'CONFIRM_MINUTES' | 'ACTION_TAKEN' | 'DECISION' | 'INFORMATION' | 'OTHER';
  title?: string;
  presenter_staff_id?: string | null;
  minutes_allotted?: number | null;
  proposal_state?: 'PROPOSED' | 'ACCEPTED' | 'DECLINED';
}

export interface ActionItem {
  id: string;
  meeting_id: string | null;
  source: 'meeting' | 'manual';
  task: string;
  assigned_to: string;
  assigned_staff_id?: string | null;
  deadline: string;
  status: 'Pending' | 'InProgress' | 'Completed' | 'Blocked' | 'Dropped' | 'Verified';
  completed_at: string | null;
  notes: string;
  priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
}

export interface MeetingDocument {
  id: string;
  meeting_id: string;
  file_name: string;
  storage_path: string;
  uploaded_at: string;
}

// --- Helpdesk Types ---

export type TicketCategory =
  | 'Infrastructure'
  | 'EquipmentIT'
  | 'Administrative'
  | 'HRGrievance'
  | 'Finance'
  | 'LabResearch'
  | 'Library'
  | 'Transport';

export type TicketUrgency = 'Low' | 'Medium' | 'High' | 'Critical';

export type TicketStatus = 'Open' | 'InProgress' | 'Resolved' | 'Closed';

export type TicketEventType =
  | 'Created'
  | 'Assigned'
  | 'StatusChanged'
  | 'Resolved'
  | 'Closed'
  | 'Reopened';

export interface Ticket {
  id: string;
  token: string;
  subject: string;
  category: TicketCategory;
  urgency: TicketUrgency;
  description: string;
  submitted_by: string;
  assigned_to: string | null;
  status: TicketStatus;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export interface TicketResponse {
  id: string;
  ticket_id: string;
  author_id: string;
  message: string;
  created_at: string;
}

export interface TicketEvent {
  id: string;
  ticket_id: string;
  event_type: TicketEventType;
  /** auth.users.id. Null when the system acted (auto-assignment on create). */
  actor_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface HelpdeskRouting {
  id: string;
  category: TicketCategory;
  target_type: 'role' | 'division';
  target_id: string;
}

// --- Calendar Event Types ---

export interface CalendarEvent {
  id: string;
  title: string;
  event_date: string;
  event_kind: 'Custom' | 'Pamphlet' | 'Announcement';
  location: string;
  teams_url: string | null;
  pamphlet_url: string | null;
  description: string;
  visibility: 'OrgWide' | 'Division' | 'Personal';
  division_code: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface Holiday {
  id: string;
  holiday_date: string;
  name: string;
  holiday_type: 'Gazetted' | 'Restricted' | 'Institute';
  year: number;
}

export interface ImportEvent {
  id: string;
  file_type: string;
  row_count: number;
  division_code?: string | null;
  uploaded_by: string;
  uploaded_by_email: string;
  uploaded_at: string;
}

export interface HarvestedImport {
  id: string;
  file_name: string;
  source: 'folder' | 'mail';
  source_identifier: string;
  division_code: string | null;
  storage_bucket: string;
  storage_path: string;
  file_size: number;
  content_hash: string;
  status: 'pending' | 'reviewed' | 'discarded';
  landed_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
}

export interface FeatureControl {
  feature_key: string;      // ACCESS_MAP path
  enabled: boolean;         // false = off for everyone (MasterAdmin exempt)
  disabled_roles: Role[];   // off for these roles only
  note: string | null;
  updated_by: string | null;
  updated_at: string;
}

/** One extra feature MasterAdmin opened for one user, beyond their role. */
export interface FeatureGrant {
  user_id: string;
  feature_key: string;      // ACCESS_MAP path
  note: string | null;
  granted_by: string | null;
  created_at: string;
}

export interface AccessRequest {
  id: string;
  user_id: string;
  email: string | null;
  requested_roles: Role[];
  requested_division: string | null;
  justification: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export type NotificationStatus = 'open' | 'read' | 'accepted' | 'dismissed';

// Row of the general `notifications` feed (rule sweep now, background agents later).
export interface AppNotification {
  id: string;
  userId: string;
  kind: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  body: string;
  link: string | null;
  source: 'rule' | 'agent';
  status: NotificationStatus;
  proposedAction: Record<string, unknown> | null;
  createdAt: string;
}

export type ContributionStatus =
  | 'open' | 'prepared' | 'submitted' | 'needs_clarification' | 'blocked' | 'done' | 'declined';

export type ContributionAction =
  | 'delegate' | 'submit' | 'confirm' | 'confirm_unchanged' | 'clarify' | 'answer'
  | 'not_mine' | 'cannot_provide' | 'accept' | 'return' | 'withdraw' | 'claim';

export interface ContributionRequest {
  id: string;
  domain: FileType;
  recordRef: string | null;
  divisionCode: string | null;
  title: string;
  reason: string;
  link: string | null;
  requestedBy: string | null;
  assigneeId: string | null;
  delegateId: string | null;
  status: ContributionStatus;
  dueDate: string | null;
  prefill: Record<string, unknown>;
  response: Record<string, unknown> | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ContributionEvent {
  id: string;
  requestId: string;
  actorId: string | null;
  action: ContributionAction | 'created';
  fromStatus: ContributionStatus | null;
  toStatus: ContributionStatus;
  note: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface DataSteward {
  id: string;
  domain: FileType;
  divisionCode: string | null;
  userId: string;
  kind: 'accountable' | 'steward';
  cadenceDays: number;
}

/** A CSIR rule value from a date on (csir_rules, 20261112000004). */
export interface CsirRule {
  id: string;
  ruleKey: string;
  value: unknown;
  unit: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  sourceRef: string;
  verified: boolean;
  note: string | null;
}

/** A name a person must link to a staff record (identity_link_gaps, 20261112000005). */
export interface IdentityLinkGap {
  kind: string;
  recordId: string;
  name: string;
  candidates: number;
  pos: number | null;
}

/** Sections of staff_profile_facts (20261112000010). */
export type ProfileSection = 'SERVICE' | 'PROJECT' | 'OUTPUT' | 'IP' | 'TECH_TRANSFER' | 'STUDENT'
  | 'COMMITTEE' | 'AWP' | 'LESSON' | 'EQUIPMENT';

/** One line of a person's research profile, with the record behind it. */
export interface ProfileFact {
  section: ProfileSection;
  recordType: string;
  recordId: string;
  title: string;
  role: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  amount: number | null;
  link: string;
}

/** Where a profile and the records disagree (profile_consistency_issues). */
export interface ProfileIssue {
  staffId: string;
  kind: 'IRINS_OUTPUT_NOT_IN_SURYA' | 'OUTPUT_AUTHOR_UNLINKED' | 'PI_NAME_UNLINKED'
    | 'STUDENT_SUPERVISOR_UNLINKED' | 'AWP_PROJECT_NOT_ON_TEAM';
  recordRef: string;
  detail: string;
}

/** One row of entity_timeline (20261112000007). */
export interface TimelineEntry {
  at: string;
  kind: string;
  summary: string;
  source: string;
}

/** A member's conflict-of-interest declaration for a meeting (20261112000013). */
export interface CoiDeclaration {
  id: string;
  meetingId: string;
  memberUserId: string;
  format: 'F1' | 'F2';
  conflictNote: string | null;
  chairDecision: 'CONTINUE' | 'RECUSE' | null;
  declaredAt: string;
}

/** One entry of an instrument's usage logbook (20261112000017). */
export interface EquipmentUsage {
  id: string;
  usedOn: string;
  hours: number;
  userStaffId: string | null;
  purpose: string;
  loggedAt: string;
}

export type ProjectSchemeGroup = 'INTERNAL' | 'CSIR_HQ' | 'EXTERNAL_GRANT' | 'COMMERCIAL_BD';

export interface ProjectSchemeRecord {
  code: string;
  name: string;
  leader_user_id: string | null;
  scheme_group: ProjectSchemeGroup;
  default_overhead_pct: number;
  requires_bd_vetting: boolean;
  requires_mou: boolean;
  active: boolean;
  justification: string;
}

export interface ProjectSchemeCategory {
  code: string;
  scheme_code: string;
  name: string;
  min_months: number | null;
  max_months: number | null;
  target_trl: string | null;
  allows_works_head: boolean;
  active: boolean;
  justification: string;
}
