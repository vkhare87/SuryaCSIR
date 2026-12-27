export type AparCadreGroup = 'GROUP_III' | 'GROUP_II' | 'GROUP_I';

export type AparStatus =
  | 'DRAFT'
  | 'SUBMITTED_TO_RO'
  | 'SUBMITTED_TO_REVO'
  | 'HEAD_OF_LAB_REVIEW'
  | 'REVIEWED_PENDING_DISCLOSURE'
  | 'COMMUNICATED'
  | 'REPRESENTATION_FILED'
  | 'FINALIZED';

export type AparGradeCode =
  | 'OUTSTANDING'
  | 'EXCELLENT'
  | 'VERY_GOOD'
  | 'GOOD'
  | 'SATISFACTORY'
  | 'FAIR'
  | 'POOR';

export type AparIntegrityStatus = 'IMPECCABLE' | 'NOT_WATCHED' | 'TO_BE_MONITORED';

export interface AparReportingOfficerMap {
  id: string;
  mapping_id: string;
  ro_staff_id: string;
  ro_user_id: string | null;
  period_from: string | null;
  period_to: string | null;
  is_primary: boolean;
}

export interface AparOfficerMapping {
  id: string;
  cycle_id: string;
  staff_id: string;
  employee_user_id: string | null;
  cadre_group: AparCadreGroup;
  reviewing_officer_staff_id: string | null;
  reviewing_officer_user_id: string | null;
  part1_verified_at: string | null;
  notes: string;
  reporting_officers?: AparReportingOfficerMap[];
}

export interface AparReport {
  id: string;
  cycle_id: string;
  mapping_id: string | null;
  staff_id: string;
  employee_user_id: string | null;
  cadre_group: AparCadreGroup;
  period_from: string | null;
  period_to: string | null;
  status: AparStatus;
  part1_verified_by: string | null;
  part1_verified_at: string | null;
  submitted_at: string | null;
  ro_due_at: string | null;
  ro_completed_at: string | null;
  revo_due_at: string | null;
  revo_completed_at: string | null;
  communicated_at: string | null;
  representation_due_at: string | null;
  finalized_at: string | null;
  signed_pdf_path: string | null;
  difference_of_opinion: boolean;
  ro_performance_marks_75: number | null;
  ro_behavioral_marks_25: number | null;
  ro_total_100: number | null;
  ro_grade_code: AparGradeCode | null;
  revo_performance_marks_75: number | null;
  revo_behavioral_marks_25: number | null;
  revo_total_100: number | null;
  revo_grade_code: AparGradeCode | null;
  final_performance_marks_75: number | null;
  final_behavioral_marks_25: number | null;
  final_total_100: number | null;
  final_grade_code: AparGradeCode | null;
  head_remarks: string | null;
  head_decided_at: string | null;
  entered_on_behalf_by?: string | null;
  entered_on_behalf_note?: string;
  created_at: string;
  updated_at: string;
}

export interface AparSection {
  id?: string;
  report_id: string;
  section_key: string;
  data: Record<string, unknown>;
  updated_at?: string;
}

export interface AparBehavioralEntry {
  marks: number;
  remarks: string;
}

export interface AparRoAppraisal {
  id: string;
  report_id: string;
  ro_staff_id: string;
  ro_user_id: string | null;
  ro_name: string;
  ro_designation: string;
  status: 'PENDING' | 'DRAFT' | 'SUBMITTED';
  work_assigned_summary: string;
  work_completed_summary: string;
  distinguished_service_remarks: string;
  task_remarks: Record<string, string>;
  key_strengths: string;
  areas_of_development: string;
  critical_appraisal: string;
  grade_code: AparGradeCode | null;
  grade_marks_100: number | null;
  performance_marks_75: number | null;
  behavioral_scores: Record<string, AparBehavioralEntry>;
  behavioral_total_25: number | null;
  total_marks_100: number | null;
  has_poor_behavioral: boolean;
  integrity_status: AparIntegrityStatus;
  integrity_remarks: string;
  pen_picture: string;
  submitted_at: string | null;
  behavioral_redacted?: boolean;
}

export interface AparRevoAppraisal {
  id: string;
  report_id: string;
  revo_staff_id: string | null;
  revo_user_id: string | null;
  revo_name: string;
  revo_designation: string;
  status: 'PENDING' | 'DRAFT' | 'SUBMITTED';
  agrees_with_ro: boolean;
  exceptions_remarks: string;
  task_remarks: Record<string, string>;
  distinguished_service_remarks: string;
  key_strengths: string;
  areas_of_development: string;
  grade_code: AparGradeCode | null;
  grade_marks_100: number | null;
  performance_marks_75: number | null;
  behavioral_scores: Record<string, AparBehavioralEntry>;
  behavioral_total_25: number | null;
  total_marks_100: number | null;
  has_poor_behavioral: boolean;
  integrity_status: AparIntegrityStatus;
  integrity_remarks: string;
  pen_picture: string;
  submitted_at: string | null;
  behavioral_redacted?: boolean;
}

export interface AparRepresentation {
  id: string;
  report_id: string;
  employee_user_id: string;
  grounds: string;
  status: 'PENDING' | 'RESOLVED';
  decision_notes: string | null;
  revised_grade_code: AparGradeCode | null;
  revised_total_100: number | null;
  decided_at: string | null;
  created_at: string;
}

export interface AparReportBundle {
  report: AparReport;
  sections: AparSection[];
  ro_appraisals: AparRoAppraisal[];
  revo_appraisal: AparRevoAppraisal | null;
  representations: AparRepresentation[];
  caller_role_on_report: 'EMPLOYEE' | 'RO' | 'REVO' | 'ADMIN';
}
