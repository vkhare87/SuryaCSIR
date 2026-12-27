import type { AparBehavioralEntry, AparCadreGroup, AparGradeCode, AparStatus } from '../../types/apar';

export interface SevenPointGrade {
  code: AparGradeCode;
  label: string;
  marks100: number;
  marks75: number;
}

export const SEVEN_POINT_SCALE: SevenPointGrade[] = [
  { code: 'OUTSTANDING', label: 'Outstanding', marks100: 100, marks75: 75 },
  { code: 'EXCELLENT', label: 'Excellent', marks100: 90, marks75: 67.5 },
  { code: 'VERY_GOOD', label: 'Very Good', marks100: 75, marks75: 56.25 },
  { code: 'GOOD', label: 'Good', marks100: 60, marks75: 45 },
  { code: 'SATISFACTORY', label: 'Satisfactory', marks100: 50, marks75: 37.5 },
  { code: 'FAIR', label: 'Fair', marks100: 35, marks75: 26.25 },
  { code: 'POOR', label: 'Poor', marks100: 20, marks75: 15 },
];

export const GRADE_LABEL: Record<AparGradeCode, string> = {
  OUTSTANDING: 'Outstanding (100)',
  EXCELLENT: 'Excellent (90)',
  VERY_GOOD: 'Very Good (75)',
  GOOD: 'Good (60)',
  SATISFACTORY: 'Satisfactory (50)',
  FAIR: 'Fair (35)',
  POOR: 'Poor (20)',
};

export interface BehavioralAttribute {
  key: string;
  label: string;
}

export const BEHAVIORAL_ATTRIBUTES: Record<AparCadreGroup, BehavioralAttribute[]> = {
  GROUP_III: [
    { key: 'intelligence', label: 'Intelligence' },
    { key: 'creativity_motivation', label: 'Creativity & Motivation' },
    { key: 'teamwork', label: 'Ability to work in a team' },
    { key: 'responsibility', label: 'Responsibility / Discipline' },
    { key: 'leadership', label: 'Leadership' },
  ],
  GROUP_II: [
    { key: 'intelligence', label: 'Intelligence & Industry' },
    { key: 'creativity_motivation', label: 'Creativity & Motivation' },
    { key: 'teamwork', label: 'Ability to work in a team' },
    { key: 'responsibility', label: 'Sense of responsibility / discipline' },
    { key: 'punctuality', label: 'Punctuality and Attendance' },
  ],
  GROUP_I: [
    { key: 'intelligence', label: 'Intelligence & Industry' },
    { key: 'creativity_motivation', label: 'Creativity & Motivation' },
    { key: 'teamwork', label: 'Ability to work in a team' },
    { key: 'responsibility', label: 'Sense of responsibility / discipline' },
    { key: 'punctuality', label: 'Punctuality and Attendance' },
  ],
};

export const CADRE_LABEL: Record<AparCadreGroup, string> = {
  GROUP_III: 'Group III (Technical Officer)',
  GROUP_II: 'Group II (Technical Support)',
  GROUP_I: 'Group I (Support Staff)',
};

export const STATUS_LABEL: Record<AparStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED_TO_RO: 'With Reporting Officer',
  SUBMITTED_TO_REVO: 'With Reviewing Officer',
  HEAD_OF_LAB_REVIEW: 'Head of Institute Review',
  REVIEWED_PENDING_DISCLOSURE: 'Pending Disclosure',
  COMMUNICATED: 'Communicated (4w Window)',
  REPRESENTATION_FILED: 'Representation Filed',
  FINALIZED: 'Finalized',
};

export const GROUP3_OUTPUT_CODES: { code: number; label: string }[] = [
  { code: 1, label: 'Processes, Products, Experimental Prototypes, Apparatus, Instruments, Devices & Materials' },
  { code: 2, label: 'Software / Programmes / New Database / Algorithms' },
  { code: 3, label: 'Technical Manuals, Standard Specifications, Code of Practice, Calibration / Test / Analytical Reports' },
  { code: 4, label: 'Design & Drawing / Flow charts' },
  { code: 5, label: 'Patents' },
  { code: 6, label: 'Consultancy Assignments' },
  { code: 7, label: 'Contract Research' },
  { code: 8, label: 'Training offered / organized' },
  { code: 9, label: 'Fabrication / Production of Special Products / Repair & Maintenance (Job work)' },
  { code: 10, label: 'Technical Assistance rendered' },
  { code: 11, label: 'Papers published or accepted in Scientific / Technical Journals' },
  { code: 12, label: 'Papers presented in organized conferences / symposia / seminars' },
  { code: 13, label: 'Books, Monographs, Chapters in Books, Reviews & Bibliographies' },
  { code: 14, label: 'Internally published Scientific / Technical Reports' },
  { code: 15, label: 'Ph.D / M.Tech / M.D. / Other Thesis supervision' },
  { code: 16, label: 'Invited Lectures' },
  { code: 17, label: 'Membership of Technical Committees' },
  { code: 18, label: 'Workshop' },
  { code: 19, label: 'Breeding & Maintenance of Animals / Culture Media / Cell & Tissue Cultures / Slides' },
  { code: 20, label: 'Operation & Maintenance of Sophisticated Equipment / Facilities' },
  { code: 21, label: 'Operation of Pilot Plants / Batch Production units' },
  { code: 22, label: 'Other Support Services' },
  { code: 23, label: 'Plan Preparation / Project Monitoring / Evaluation / Meetings / PME services' },
  { code: 24, label: 'Information / Publication / Documentation / Library / Translation Services' },
  { code: 25, label: 'Industrial Liaison, Extension, Public Relations & International Scientific Collaborations' },
  { code: 26, label: 'Manpower and Human Resources Development' },
  { code: 27, label: 'Extramural Research and Patents' },
  { code: 28, label: 'Any other (give details)' },
];

export function computeAparScores(
  gradeCode: AparGradeCode | null,
  behavioralScores: Record<string, AparBehavioralEntry>,
): {
  gradeMarks100: number | null;
  performanceMarks75: number | null;
  behavioralTotal25: number;
  behavioralCount: number;
  totalMarks100: number | null;
  hasPoorBehavioral: boolean;
} {
  const grade = gradeCode ? SEVEN_POINT_SCALE.find((g) => g.code === gradeCode) : undefined;
  const gradeMarks100 = grade ? grade.marks100 : null;
  const performanceMarks75 = grade ? Math.round(grade.marks100 * 0.75 * 100) / 100 : null;

  let behavioralTotal25 = 0;
  let behavioralCount = 0;
  let hasPoorBehavioral = false;

  for (const entry of Object.values(behavioralScores)) {
    const m = Number(entry?.marks);
    if (Number.isFinite(m) && m >= 1 && m <= 5) {
      behavioralTotal25 += m;
      behavioralCount += 1;
      if (m === 1) hasPoorBehavioral = true;
    }
  }

  const totalMarks100 =
    performanceMarks75 !== null && behavioralCount > 0
      ? Math.round((performanceMarks75 + behavioralTotal25) * 100) / 100
      : null;

  return { gradeMarks100, performanceMarks75, behavioralTotal25, behavioralCount, totalMarks100, hasPoorBehavioral };
}

export function daysRemaining(isoDate: string | null | undefined, nowMs = Date.now()): number | null {
  if (!isoDate) return null;
  const target = Date.parse(isoDate);
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - nowMs) / 86_400_000);
}

export function detectCadreFromGroup(group: string | null | undefined): AparCadreGroup | null {
  const g = (group ?? '').trim();
  if (/(?:group|grp\.?|gr\.?)[- ]*(?:iii|3)(\b|\(|$)|^(?:iii|3)(\b|\()/i.test(g)) return 'GROUP_III';
  if (/(?:group|grp\.?|gr\.?)[- ]*(?:ii|2)(\b|\(|$)|^(?:ii|2)(\b|\()/i.test(g)) return 'GROUP_II';
  if (/(?:group|grp\.?|gr\.?)[- ]*(?:i|1)(\b|\(|$)|^(?:i|1)(\b|\()/i.test(g)) return 'GROUP_I';
  return null;
}

export function shouldDiscloseBehavioralToEmployee(
  hasPoorBehavioral: boolean,
  integrityStatus: string | null | undefined,
): boolean {
  return hasPoorBehavioral || integrityStatus === 'TO_BE_MONITORED';
}
