import type { AparCadreGroup } from '../../types/apar';

export interface AparFieldSpec {
  key: string;
  label: string;
  type?: 'text' | 'textarea' | 'date' | 'number' | 'select';
  options?: { value: string; label: string }[];
  placeholder?: string;
}

export interface AparColumnSpec {
  key: string;
  label: string;
  placeholder?: string;
  type?: 'text' | 'date';
}

export interface AparSubBlock {
  key: string;
  title: string;
  kind: 'fields' | 'table' | 'textarea';
  fields?: AparFieldSpec[];
  columns?: AparColumnSpec[];
  hint?: string;
}

export interface AparStepSpec {
  key: string;
  title: string;
  subtitle: string;
  blocks: AparSubBlock[];
}

const PART1_COMMON_FIELDS: AparFieldSpec[] = [
  { key: 'name', label: '1. Name (in Block Letters)' },
  { key: 'codeNumber', label: '2. Employee Code Number' },
  { key: 'dob', label: '3. Date of Birth', placeholder: 'YYYY-MM-DD' },
  { key: 'dojCsir', label: '4. Date of Joining CSIR', placeholder: 'YYYY-MM-DD' },
  { key: 'division', label: '5(a). Division / Area / Section' },
  { key: 'designation', label: '6(a). Designation' },
  { key: 'groupAndGrade', label: '6(b). Group & Grade' },
  { key: 'doappPresentPost', label: '6(c). Date of Appointment to Present Post' },
  { key: 'dojDivision', label: '6(d). Date of Joining Division / Area / Section' },
  { key: 'reportingOfficers', label: '7. Reporting Officer(s)' },
  { key: 'reviewingOfficer', label: '8. Reviewing Officer' },
];

const QUALIFICATIONS_TABLE: AparSubBlock = {
  key: 'qualifications',
  title: '9. Qualifications (Academic / Scientific / Technical — reverse chronological)',
  kind: 'table',
  columns: [
    { key: 'degree', label: 'Degree / Diploma / Certificate' },
    { key: 'year', label: 'Year' },
    { key: 'subject', label: 'Subject(s)' },
    { key: 'specialization', label: 'Specialization' },
  ],
};

const LEAVE_BLOCK: AparSubBlock = {
  key: 'leaveRecord',
  title: 'Leave Record (other than Casual Leave)',
  kind: 'textarea',
  hint: 'Mention EL, HPL, EOL, Maternity/Paternity or any other leave availed during the period.',
};

export const APAR_SPECS: Record<AparCadreGroup, AparStepSpec[]> = {
  GROUP_III: [
    {
      key: 'part1',
      title: 'Part I — Particulars',
      subtitle: 'Employee particulars (verified by US(CO))',
      blocks: [
        {
          key: 'details',
          title: 'Employee Details',
          kind: 'fields',
          fields: [
            ...PART1_COMMON_FIELDS.slice(0, 5),
            { key: 'programme', label: '5(b). Programme(s) / Activity(ies)' },
            ...PART1_COMMON_FIELDS.slice(5),
          ],
        },
        QUALIFICATIONS_TABLE,
        {
          key: 'societies',
          title: '10. Membership of Professional Societies',
          kind: 'table',
          columns: [
            { key: 'society', label: 'Name of the Society' },
            { key: 'class', label: 'Class of Membership' },
          ],
        },
        LEAVE_BLOCK,
      ],
    },
    {
      key: 'part2a_programmes',
      title: 'Part II(A) — Programmes & Time',
      subtitle: 'Programmes, role matrix & months devoted',
      blocks: [
        {
          key: 'programmes',
          title: '1–2. Programmes / Activities / Projects & Role',
          kind: 'table',
          columns: [
            { key: 'title', label: 'Programme / Activity / Project Title' },
            { key: 'role', label: 'Role (Coordinator / Leader / Team Member / Tech Support)' },
          ],
        },
        {
          key: 'timeDevoted',
          title: '3. Type of Work Engaged In & Time Devoted (months)',
          kind: 'fields',
          fields: [
            { key: 'rd_months', label: '(a) Research & Development (months)' },
            { key: 'design_months', label: '(b) Design & Development (months)' },
            { key: 'testing_months', label: '(c) Testing, Evaluation & Calibration (months)' },
            { key: 'doc_months', label: '(d) Documentation, Publication, Library & Translation' },
            { key: 'st_services_months', label: '(e) S&T Services (months)' },
            { key: 'eng_services_months', label: '(f) Engineering Services (months)' },
            { key: 'pme_months', label: '(g) PME, Information, Industrial Liaison & HRD' },
            { key: 'other_months', label: '(h) Any other (specify in remarks)' },
          ],
        },
      ],
    },
    {
      key: 'annexure1',
      title: 'Annexure I — Tasks Assigned',
      subtitle: 'To be filled at start or whenever assigned (Output Codes 1–28)',
      blocks: [
        {
          key: 'rows',
          title: 'Tasks Assigned During the Period',
          kind: 'table',
          columns: [
            { key: 'programme', label: 'Programme / Project / Activity' },
            { key: 'task', label: 'Task Assigned' },
            { key: 'expectedOutput', label: 'Expected S&T Output' },
            { key: 'outputCode', label: 'Output Code (1–28)' },
            { key: 'targetDate', label: 'Completion Date', type: 'date' },
            { key: 'externalInputs', label: 'External Inputs Committed' },
          ],
        },
      ],
    },
    {
      key: 'annexure2',
      title: 'Annexure II — Work Done',
      subtitle: 'Work completed against each assigned task',
      blocks: [
        {
          key: 'rows',
          title: 'Work Done During the Reporting Period',
          kind: 'table',
          columns: [
            { key: 'task', label: 'Task Assigned' },
            { key: 'workDone', label: 'Work Done Against Each Task' },
            { key: 'distributedDate', label: 'Target / Distributed Date', type: 'date' },
            { key: 'revisedDate', label: 'Revised / Actual Date', type: 'date' },
            { key: 'constraints', label: 'Inputs Provided / Constraints Faced' },
            { key: 'outputCode', label: 'Output Code (1–28)' },
          ],
        },
      ],
    },
    {
      key: 'outputs_6_1',
      title: 'Section 6.1 — S&T Outputs',
      subtitle: 'Technical know-how, expertise & S&T services contributed',
      blocks: [
        {
          key: 'items',
          title: '6.1 (a–l) Prototypes, Software, Manuals, Designs, Patents, Consultancy, Training, Job Work, etc.',
          kind: 'table',
          columns: [
            { key: 'category', label: 'Sub-category (6.1 a–l)' },
            { key: 'item', label: 'Item / Particulars (incl. fee realized if applicable)' },
            { key: 'teamMembers', label: 'Team Member(s)' },
          ],
        },
      ],
    },
    {
      key: 'outputs_6_2_3_4',
      title: 'Sections 6.2–6.4 — Pubs & Support',
      subtitle: 'Publications, technical support & other S&T services',
      blocks: [
        {
          key: 'publications',
          title: '6.2 Research Publications, Reports, Conferences, Theses & Invited Lectures',
          kind: 'table',
          columns: [
            { key: 'category', label: 'Type (Journal / Conf / Book / Report / Thesis / Lecture)' },
            { key: 'item', label: 'Full Particulars' },
            { key: 'authors', label: 'Author(s)' },
          ],
        },
        {
          key: 'techSupport',
          title: '6.3 Technical Support Services (Workshop, Equipment, Pilot Plant)',
          kind: 'textarea',
        },
        {
          key: 'otherStServices',
          title: '6.4 Other S&T Services (PME, Library, Industrial Liaison, HRD, Patents)',
          kind: 'textarea',
        },
      ],
    },
    {
      key: 'part2a_misc',
      title: 'Items 7–8 — Awards & AIPR',
      subtitle: 'Honours, training & immovable property return',
      blocks: [
        {
          key: 'honours',
          title: '7. Honours / Awards / Distinctions / Citations',
          kind: 'textarea',
        },
        {
          key: 'training',
          title: '8. Additional Qualifications Obtained / Training Received',
          kind: 'textarea',
        },
        {
          key: 'aipr',
          title: '8(a). Annual Immovable Property Return (AIPR)',
          kind: 'fields',
          fields: [
            {
              key: 'aiprFiledOnTime',
              label: 'Filed within prescribed date (31 January)?',
              type: 'select',
              options: [
                { value: 'YES', label: 'Yes — Filed on or before 31 January' },
                { value: 'NO', label: 'No — Filed late / specify date below' },
                { value: 'NA', label: 'Not Applicable' },
              ],
            },
            { key: 'aiprFilingDate', label: 'Date of Filing (if late)', type: 'date' },
          ],
        },
      ],
    },
  ],

  GROUP_II: [
    {
      key: 'part1',
      title: 'Part I — Particulars',
      subtitle: 'Employee particulars (verified by COA / AO)',
      blocks: [
        {
          key: 'details',
          title: 'Employee Details',
          kind: 'fields',
          fields: PART1_COMMON_FIELDS,
        },
        QUALIFICATIONS_TABLE,
        LEAVE_BLOCK,
      ],
    },
    {
      key: 'part2_tasks',
      title: 'Part II — Task Assignment',
      subtitle: 'General & Special tasks assigned during the period',
      blocks: [
        {
          key: 'generalTasks',
          title: 'Part II (a) — General Tasks',
          kind: 'table',
          columns: [
            { key: 'programme', label: 'Programme / Project / Activity' },
            { key: 'task', label: 'Task Assigned' },
            { key: 'expectedOutput', label: 'Expected Output / Measure of Success' },
            { key: 'assignedDate', label: 'Date Assigned', type: 'date' },
            { key: 'plannedDate', label: 'Planned Completion', type: 'date' },
            { key: 'role', label: 'Role Assigned' },
          ],
        },
        {
          key: 'specialTasks',
          title: 'Part II (b) — Special Tasks',
          kind: 'table',
          columns: [
            { key: 'programme', label: 'Programme / Project / Activity' },
            { key: 'task', label: 'Task Assigned' },
            { key: 'expectedOutput', label: 'Expected Output / Measure of Success' },
            { key: 'assignedDate', label: 'Date Assigned', type: 'date' },
            { key: 'plannedDate', label: 'Planned Completion', type: 'date' },
            { key: 'role', label: 'Role Assigned' },
          ],
        },
      ],
    },
    {
      key: 'part3_self',
      title: 'Part III — Self Appraisal',
      subtitle: 'Work done against Part II tasks & distinguished service',
      blocks: [
        {
          key: 'generalAppraisal',
          title: 'Part III (a) — General Tasks (Self Appraisal)',
          kind: 'table',
          columns: [
            { key: 'task', label: 'Task Assigned' },
            { key: 'workDone', label: 'Work Done' },
            { key: 'actualDate', label: 'Actual Completion Date', type: 'date' },
            { key: 'remarks', label: 'Remarks by Self + Support Docs' },
          ],
        },
        {
          key: 'specialAppraisal',
          title: 'Part III (b) — Special Tasks (Self Appraisal)',
          kind: 'table',
          columns: [
            { key: 'task', label: 'Task Assigned' },
            { key: 'workDone', label: 'Work Done' },
            { key: 'actualDate', label: 'Actual Completion Date', type: 'date' },
            { key: 'remarks', label: 'Remarks by Self + Support Docs' },
          ],
        },
        {
          key: 'distinguishedService',
          title: 'Specialized Work Done or Distinguished Service Rendered',
          kind: 'table',
          columns: [
            { key: 'service', label: 'Specialized Work / Distinguished Service' },
            { key: 'selfAppraisal', label: 'Self Appraisal' },
          ],
        },
      ],
    },
  ],

  GROUP_I: [
    {
      key: 'part1',
      title: 'Part I — Particulars',
      subtitle: 'Employee particulars (verified by COA / AO)',
      blocks: [
        {
          key: 'details',
          title: 'Employee Details',
          kind: 'fields',
          fields: PART1_COMMON_FIELDS,
        },
        QUALIFICATIONS_TABLE,
        LEAVE_BLOCK,
      ],
    },
    {
      key: 'part1_notes',
      title: 'Verification & Work Summary',
      subtitle: 'Optional brief summary before forwarding to Reporting Officer',
      blocks: [
        {
          key: 'workSummary',
          title: 'Optional Brief Summary of Duties Performed',
          kind: 'textarea',
          hint: 'Note: In the official Group-I proforma, Part II(A) items 1–5 (work assigned, work completed, distinguished service, critical appraisal, and grade) are filled directly by the Reporting Officer.',
        },
      ],
    },
  ],
};
