/**
 * One made-up BD, PME and APAR story, told through the real RPCs with each
 * step signed in as the role that does it. Two callers:
 *   scripts/db/bdPmeAparScenario.db.test.ts  — in-process Postgres, checks EXPECTED
 *   scripts/demo/loadBdPmeApar.ts            — the LOCAL Supabase, to look at on screen
 * People, firms and money are invented. Never point this at the live database.
 */
export type Who = 'dir' | 'hr' | 'pme' | 'bd' | 'fin' | 'ro' | 'ro2' | 'revo' | 'emp3' | 'emp2' | 'emp1' | 'master';
type Row = Record<string, unknown>;

export interface Driver {
  /** Set-up rows no RPC makes (staff, divisions, the cycle). */
  admin(table: string, rows: Row[]): Promise<void>;
  rpc(who: Who, fn: string, args: Row): Promise<unknown>;
  /** Insert as that user, under RLS; returns the new id. */
  insert(who: Who, table: string, row: Row): Promise<string>;
}

export const PEOPLE: Record<Who, { email: string; role: string; staffId?: string; name: string; group?: string; post: string; reportsTo?: string }> = {
  dir:    { email: 'demo.director@test.local', role: 'Director', staffId: 'DEMO-DIR', name: 'Dr Demo Director', post: 'Director' },
  hr:     { email: 'demo.hr@test.local', role: 'HRAdmin', name: 'Demo HR', post: 'HR' },
  pme:    { email: 'demo.pme@test.local', role: 'PME', name: 'Demo PME', post: 'PME' },
  bd:     { email: 'demo.bd@test.local', role: 'BD', name: 'Demo BD', post: 'BD' },
  fin:    { email: 'demo.finance@test.local', role: 'FinanceAdmin', name: 'Demo Finance', post: 'Finance' },
  revo:   { email: 'demo.reviewing@test.local', role: 'HOD', staffId: 'DEMO-REVO', name: 'Dr Demo Reviewing', group: 'Group IV', post: 'Chief Scientist', reportsTo: 'DEMO-DIR' },
  ro:     { email: 'demo.reporting@test.local', role: 'Scientist', staffId: 'DEMO-RO', name: 'Dr Demo Reporting', group: 'Group IV', post: 'Principal Scientist', reportsTo: 'DEMO-REVO' },
  ro2:    { email: 'demo.reporting2@test.local', role: 'Scientist', staffId: 'DEMO-RO2', name: 'Dr Demo Reporting Two', group: 'Group IV', post: 'Senior Scientist', reportsTo: 'DEMO-REVO' },
  emp3:   { email: 'demo.group3@test.local', role: 'Technician', staffId: 'DEMO-G3', name: 'Demo Officer Three', group: 'Group III(3)', post: 'Technical Officer', reportsTo: 'DEMO-RO' },
  emp2:   { email: 'demo.group2@test.local', role: 'Technician', staffId: 'DEMO-G2', name: 'Demo Technician Two', group: 'Group II(2)', post: 'Technician', reportsTo: 'DEMO-RO' },
  emp1:   { email: 'demo.group1@test.local', role: 'Technician', staffId: 'DEMO-G1', name: 'Demo Helper One', group: 'Group I(1)', post: 'Lab Attendant', reportsTo: 'DEMO-RO' },
  master: { email: 'demo.master@test.local', role: 'MasterAdmin', name: 'Demo Master', post: 'Admin' },
};

export const DIV = 'DEMO';
export const CYCLE = 'de300000-0000-4000-8000-000000000001';
export const GRANT = 'DEMO-GAP-01';
export const CONSULT = 'DEMO-CNP-01';

const L = 100_000;

/** Worked out by hand from the inputs below, not read back from the app. */
export const EXPECTED = {
  // grant 25L + 15L in; 23.5L + 8L out; order of 3L with 1L paid, so 2L still promised
  grant:   { sanctioned: 50 * L, received: 40 * L, spent: 31.5 * L, balance: 8.5 * L, promised: 2 * L, free: 6.5 * L },
  consult: { sanctioned: 10 * L, received: 6 * L, spent: 3 * L, balance: 3 * L },
  // interest of 20,000 in 2025-26 must be carried into 2026-27
  uc2526:  { opening: 0, grants: 25 * L, interest: 20_000, spent: 23.5 * L, closing: 1.7 * L },
  uc2627:  { opening: 1.7 * L, grants: 15 * L, interest: 10_000, spent: 8 * L, closing: 880_000 },
  // (40,000 + 5 x 4,000) + 25% + 18% GST   and   (10 x 1,500) + 20% + 18% GST
  cnp:     { direct: 60_000, overhead: 15_000, subtotal: 75_000, gst: 13_500, total: 88_500 },
  tsp:     { direct: 15_000, overhead: 3_000, subtotal: 18_000, gst: 3_240, total: 21_240 },
  licence:  { lab: 2 * L, hq: 1 * L, team: 2 * L, people: [1.2 * L, 0.8 * L] },
  consultancySplit: { distributable: 75_000, lab: 30_000, hq: 15_000, team: 30_000 },
  // 2026-27 money only: 21L project receipts + 88,500 consultancy + 5L licence fee
  ecf2627: 21 * L + 88_500 + 5 * L,
  licencePipeline: 1.5 * L,
  apar: {
    // RO 56.25 + 20; RevO 67.5 + 21; they differ, the Director takes 88.5
    g3: { ro: 76.25, revo: 88.5, final: 88.5, perf: 67.5, beh: 21, grade: 'EXCELLENT' },
    // two ROs, 96 and 75.25: mean 65.63 + 20; RevO 67.5 + the same 20
    g2: { ro: 85.63, revo: 87.5, final: 87.5, perf: 67.5, beh: 20, grade: 'EXCELLENT' },
    // RO and RevO 45 + 17; after the representation 56.25 + 17
    g1: { ro: 62, revo: 62, final: 73.25, perf: 56.25, beh: 17, grade: 'VERY_GOOD' },
  },
} as const;

const marks = (fifth: 'leadership' | 'punctuality', m: number[]) => Object.fromEntries(
  ['intelligence', 'creativity_motivation', 'teamwork', 'responsibility', fifth].map((k, i) => [k, { marks: m[i], remarks: '' }]),
);

export async function seedPeople(d: Driver, userId: Record<Who, string>): Promise<void> {
  await d.admin('divisions', [{ divCode: DIV, divName: 'Demo Division (practice only)', divHoD: PEOPLE.revo.name, divHoDID: 'DEMO-REVO' }]);
  await d.admin('staff', (Object.keys(PEOPLE) as Who[]).filter(w => PEOPLE[w].staffId).map(w => {
    const p = PEOPLE[w];
    return {
      ID: p.staffId, Name: p.name, Designation: p.post, Group: p.group ?? null, Division: DIV, Email: p.email,
      DOB: '1985-01-01', DOJ: '2012-04-01', DoAPP: '2020-04-01', HighestQualification: 'Demo', ReportingID: p.reportsTo ?? null,
      user_id: userId[w],
    };
  }));
  await d.admin('appraisal_cycles', [{ id: CYCLE, name: 'FY 2025-26 (practice)', start_date: '2025-04-01', end_date: '2026-03-31', status: 'OPEN' }]);
}

export async function runProjects(d: Driver) {
  const doc = (project: string, type: string) => d.insert('pme', 'project_documents', {
    project_id: project, doc_type: type, storage_path: `${project}/${type}.pdf`, file_name: `${type}.pdf`,
  });

  await d.rpc('pme', 'project_onboard_direct', {
    p_payload: {
      project_id: GRANT, project_no: 'GAP-DEMO-01', project_name: 'Demo grant: light alloy panels', track: 'GAP', stage: 'SANCTIONED',
      pi_staff_id: 'DEMO-RO', start_date: '2025-04-01', end_date: '2027-03-31', sanctioned_cost: 50 * L, sanction_ref: 'DEMO/SANC/01',
      sanction_date: '2025-03-20', fund_type: 'External', sponsorer_type: 'Government', sponsorer_name: 'Demo Science Fund', division_code: DIV,
    },
    p_budget_lines: [
      { fiscal_year: '2025-26', head: 'EQUIPMENT', item: 'Furnace', amount: 20 * L },
      { fiscal_year: '2025-26', head: 'CONSUMABLES', item: '', amount: 5 * L },
      { fiscal_year: '2025-26', head: 'MANPOWER', item: '', amount: 5 * L },
      { fiscal_year: '2026-27', head: 'CONSUMABLES', item: '', amount: 8 * L },
      { fiscal_year: '2026-27', head: 'MANPOWER', item: '', amount: 8 * L },
      { fiscal_year: '2026-27', head: 'TA_INDIA', item: '', amount: 2 * L },
      { fiscal_year: '2026-27', head: 'CONTINGENCY', item: '', amount: 2 * L },
    ],
    p_positions: [{ position_code: 'JRF', sanctioned_count: 1, monthly_emoluments: 37000 }],
  });
  await d.rpc('bd', 'project_onboard_direct', {
    p_payload: {
      project_id: CONSULT, project_no: 'CNP-DEMO-01', project_name: 'Demo consultancy: slag bricks', track: 'CNP', stage: 'SANCTIONED',
      pi_staff_id: 'DEMO-RO2', start_date: '2026-05-01', end_date: '2027-04-30', sanctioned_cost: 10 * L, overhead_pct: 25, gst_applicable: true,
      fund_type: 'External', sponsorer_type: 'Industry', sponsorer_name: 'Demo Steel Works', division_code: DIV,
    },
    p_budget_lines: [
      { fiscal_year: '2026-27', head: 'CONSUMABLES', item: '', amount: 6 * L },
      { fiscal_year: '2026-27', head: 'OVERHEAD', item: '', amount: 2.5 * L },
      { fiscal_year: '2026-27', head: 'GST_TAXES', item: '', amount: 1.5 * L },
    ],
    p_positions: [],
  });

  const receipt = async (project: string, on: string, amount: number, no: string) => d.rpc('pme', 'project_record_receipt', {
    p_project_id: project, p_received_on: on, p_amount: amount, p_head: null, p_source: 'Demo release', p_order_no: no,
    p_order_date: on, p_ifd_file_no: null, p_ifd_date: null, p_document_id: await doc(project, 'receipt_order'),
  });
  const spend = async (project: string, fy: string, period: string, head: string, amount: number) => String(await d.rpc('pme', 'project_record_expenditure', {
    p_project_id: project, p_fiscal_year: fy, p_period: period, p_head: head, p_amount: amount,
    p_document_id: await doc(project, 'expenditure_statement'),
  }));

  await receipt(GRANT, '2025-06-10', 25 * L, 'DEMO/REL/1');
  await receipt(GRANT, '2026-06-15', 15 * L, 'DEMO/REL/2');
  await receipt(CONSULT, '2026-05-20', 6 * L, 'DEMO/REL/3');
  await spend(GRANT, '2025-26', 'FY', 'EQUIPMENT', 15 * L);
  await spend(GRANT, '2025-26', 'FY', 'CONSUMABLES', 4 * L);
  await spend(GRANT, '2025-26', 'FY', 'MANPOWER', 4.5 * L);
  await spend(GRANT, '2026-27', 'Q1', 'CONSUMABLES', 2.5 * L);
  await spend(GRANT, '2026-27', 'Q1', 'MANPOWER', 2 * L);
  await spend(GRANT, '2026-27', 'Q2', 'CONSUMABLES', 1.5 * L);
  await spend(GRANT, '2026-27', 'Q2', 'MANPOWER', 2 * L);
  const wrong = await spend(GRANT, '2026-27', 'Q2', 'CONTINGENCY', 0.7 * L);
  await d.rpc('pme', 'project_reverse_entry', { p_kind: 'expenditure', p_entry_id: wrong, p_reason: 'Demo: entered by mistake' });
  await spend(CONSULT, '2026-27', 'Q1', 'CONSUMABLES', 2 * L);
  await spend(CONSULT, '2026-27', 'Q2', 'OVERHEAD', 1 * L);

  // Money promised, not yet paid
  const po1 = await d.rpc('ro', 'project_commitment_save', {
    p_id: null, p_project_id: GRANT, p_fiscal_year: '2026-27', p_head: 'CONSUMABLES', p_indent_or_po_no: 'DEMO-PO-1',
    p_vendor_name: 'Demo Supplies', p_description: 'Alloy powder', p_committed_amount: 3 * L,
  });
  await d.rpc('fin', 'project_commitment_settle', { p_id: po1, p_additional_settled: 1 * L });
  const po2 = await d.rpc('ro', 'project_commitment_save', {
    p_id: null, p_project_id: GRANT, p_fiscal_year: '2026-27', p_head: 'CONTINGENCY', p_indent_or_po_no: 'DEMO-PO-2',
    p_vendor_name: 'Demo Supplies', p_description: 'Not needed', p_committed_amount: 1 * L,
  });
  await d.rpc('pme', 'project_commitment_cancel', { p_id: po2, p_reason: 'Demo: order dropped' });

  // Team, work, results and risks
  await d.rpc('pme', 'project_team_member_save', { p_project_id: GRANT, p_staff_id: 'DEMO-RO2', p_role: 'CO_PI', p_effort_pct: 20 });
  const wp = await d.rpc('ro', 'project_wp_save', {
    p_id: null, p_project_id: GRANT, p_wp_code: 'WP1', p_title: 'Make the panels', p_lead_staff_id: 'DEMO-RO2',
    p_start_date: '2025-04-01', p_end_date: '2026-12-31', p_weight_pct: 60, p_status: 'ACTIVE',
  });
  const task = await d.rpc('ro2', 'project_task_save', {
    p_id: null, p_project_id: GRANT, p_title: 'Cast 20 test panels', p_work_package_id: wp, p_assignee_staff_id: 'DEMO-RO2', p_due_date: '2026-09-30',
  });
  await d.rpc('ro2', 'project_task_set_progress', { p_task_id: task, p_status: 'DONE', p_progress_pct: 100 });
  const milestone = await d.rpc('pme', 'project_milestone_add', { p_project_id: GRANT, p_title: 'First panel tested', p_target_date: '2026-10-31' });
  await d.rpc('pme', 'project_milestone_add', { p_project_id: GRANT, p_title: 'Final report', p_target_date: '2027-03-15' });
  await d.rpc('ro', 'project_milestone_report', { p_id: milestone, p_achieved_on: '2026-10-20', p_note: 'Demo test passed', p_document_id: await d.insert('ro', 'project_documents', {
    project_id: GRANT, doc_type: 'milestone_evidence', storage_path: `${GRANT}/evidence.pdf`, file_name: 'evidence.pdf',
  }) });
  const result = await d.rpc('ro', 'project_deliverable_save', {
    p_id: null, p_project_id: GRANT, p_title: 'Panel test report', p_deliverable_type: 'TEST_REPORT', p_milestone_id: milestone, p_due_date: '2026-11-15', p_status: 'SUBMITTED',
  });
  await d.rpc('pme', 'project_deliverable_decide', { p_id: result, p_status: 'CLIENT_ACCEPTED', p_signoff_ref: 'DEMO-ACK-1', p_signed_off_on: '2026-11-20' });
  await d.rpc('ro', 'project_risk_save', {
    p_id: null, p_project_id: GRANT, p_kind: 'RISK', p_title: 'Late alloy supply', p_category: 'PROCUREMENT', p_likelihood: 3, p_impact: 4, p_mitigation_plan: 'Second supplier',
  });

  // Use certificates for both years: signed and sent, then one left waiting for Finance
  const uc2526 = String(await d.rpc('ro', 'project_uc_generate', { p_project_id: GRANT, p_fiscal_year: '2025-26', p_kind: 'GFR_12A', p_interest_earned: 20_000 }));
  await d.rpc('pme', 'project_uc_advance', { p_id: uc2526, p_action: 'PME_VERIFY' });
  await d.rpc('fin', 'project_uc_advance', { p_id: uc2526, p_action: 'FINANCE_VERIFY' });
  await d.rpc('dir', 'project_uc_advance', { p_id: uc2526, p_action: 'DIRECTOR_SIGN' });
  await d.rpc('pme', 'project_uc_advance', { p_id: uc2526, p_action: 'MARK_SENT' });
  const uc2627 = String(await d.rpc('ro', 'project_uc_generate', { p_project_id: GRANT, p_fiscal_year: '2026-27', p_kind: 'GFR_12A', p_interest_earned: 10_000 }));
  await d.rpc('pme', 'project_uc_advance', { p_id: uc2627, p_action: 'PME_VERIFY' });
  return { uc2526, uc2627 };
}

export async function runBusiness(d: Driver) {
  const org = await d.rpc('bd', 'bd_organization_save', { p_id: null, p_name: 'Demo Steel Works', p_org_type: 'INDUSTRY', p_sector: 'Steel', p_city: 'Bhopal', p_state: 'MP', p_tier: 'ACTIVE' });
  await d.rpc('bd', 'bd_contact_save', { p_id: null, p_organization_id: org, p_full_name: 'Demo Contact', p_designation: 'Manager', p_email: 'contact@demo.invalid', p_is_primary: true });

  // Deal one becomes an MoU
  const deal1 = await d.rpc('bd', 'bd_deal_save', { p_id: null, p_partner_name: 'Demo Steel Works', p_partner_type: 'Industry', p_division_code: DIV, p_organization_id: org, p_deal_kind: 'MOU', p_estimated_value_inr: 10 * L, p_probability_pct: 60, p_purpose: 'Slag use' });
  const mou = String(await d.rpc('bd', 'bd_deal_convert_to_mou', { p_thread_id: deal1 }));
  for (const [who, step] of [['bd', 'BD_REVIEW'], ['bd', 'LEGAL_REVIEW'], ['dir', 'DIRECTOR_APPROVED']] as const) {
    await d.rpc(who, 'bd_mou_transition', { p_mou_id: mou, p_workflow_status: step });
  }
  await d.rpc('bd', 'bd_mou_transition', { p_mou_id: mou, p_workflow_status: 'ACTIVE', p_signed_date: '2026-04-15', p_valid_until: '2028-04-14' });
  await d.rpc('bd', 'bd_mou_obligation_save', { p_id: null, p_mou_id: mou, p_title: 'Yearly review meeting', p_party: 'JOINT', p_due_date: '2027-04-15' });

  // Deal two becomes a licence, with fees from two different years
  const tech = await d.rpc('revo', 'bd_technology_save', { p_id: null, p_title: 'Demo light panel', p_division_code: DIV, p_lead_staff_id: 'DEMO-RO', p_trl: 7, p_source_project_id: GRANT, p_commercial_status: 'READY_FOR_TRANSFER', p_indicative_fee_inr: 7 * L });
  const deal2 = await d.rpc('bd', 'bd_deal_save', { p_id: null, p_partner_name: 'Demo Steel Works', p_partner_type: 'Industry', p_division_code: DIV, p_organization_id: org, p_deal_kind: 'LICENSE', p_estimated_value_inr: 8.5 * L, p_probability_pct: 90 });
  const transfer = String(await d.rpc('bd', 'bd_deal_convert_to_transfer', { p_thread_id: deal2, p_technology_title: 'Demo light panel', p_value_lakhs: 8.5 }));
  await d.rpc('bd', 'bd_transfer_update_terms', { p_transfer_id: transfer, p_technology_id: tech, p_organization_id: org, p_upfront_fee_inr: 7 * L, p_royalty_pct: 3, p_license_term_years: 5, p_status: 'Active' });
  const fee = async (kind: string, title: string, due: string, amount: number) => String(await d.rpc('bd', 'bd_transfer_milestone_save', {
    p_id: null, p_transfer_id: transfer, p_milestone_kind: kind, p_title: title, p_due_date: due, p_expected_amount_inr: amount,
  }));
  const fee2526 = await fee('UPFRONT', 'First part of the fee', '2025-12-15', 2 * L);
  const fee2627 = await fee('UPFRONT', 'Second part of the fee', '2026-08-15', 5 * L);
  await fee('ROYALTY', 'First royalty', '2027-03-31', 1.5 * L);
  await d.rpc('fin', 'bd_transfer_milestone_record_receipt', { p_milestone_id: fee2526, p_received_amount_inr: 2 * L, p_received_on: '2025-12-20', p_payment_ref: 'DEMO-UTR-1' });
  await d.rpc('fin', 'bd_transfer_milestone_record_receipt', { p_milestone_id: fee2627, p_received_amount_inr: 5 * L, p_received_on: '2026-08-20', p_payment_ref: 'DEMO-UTR-2' });

  // One consultancy, paid; one testing job, billed but not paid
  const service = async (kind: string, title: string, items: [string, string, number, number][]) => {
    const id = String(await d.rpc('bd', 'bd_service_request_save', { p_id: null, p_service_kind: kind, p_title: title, p_client_name: 'Demo Steel Works', p_division_code: DIV, p_organization_id: org, p_lead_staff_id: 'DEMO-RO2' }));
    for (const [k, text, qty, rate] of items) {
      await d.rpc('bd', 'bd_service_cost_item_save', { p_id: null, p_service_request_id: id, p_item_kind: k, p_description: text, p_quantity: qty, p_unit_rate_inr: rate });
    }
    for (const step of ['QUOTED', 'WORK_ORDER_ISSUED', 'IN_PROGRESS', 'REPORT_DELIVERED', 'INVOICED']) {
      await d.rpc('bd', 'bd_service_transition', { p_service_id: id, p_status: step, p_ref: `DEMO-${kind}-${step}`, p_date: '2026-09-15' });
    }
    return id;
  };
  const cnp = await service('CNP', 'Demo advice on slag bricks', [['MANPOWER', 'Expert time', 1, 40_000], ['CONSUMABLES', 'Test mixes', 5, 4_000]]);
  const tsp = await service('TSP', 'Demo strength tests', [['TESTING_SAMPLE', 'Strength test', 10, 1_500]]);
  await d.rpc('fin', 'bd_service_transition', { p_service_id: cnp, p_status: 'PAID', p_ref: 'DEMO-UTR-3', p_date: '2026-10-05' });

  // Share the licence fee to the end; leave the consultancy share waiting for Finance
  const licence = String(await d.rpc('bd', 'bd_revenue_distribution_create', { p_source_kind: 'LICENSING', p_fiscal_year: '2026-27', p_gross_receipt_inr: 5 * L, p_transfer_id: transfer, p_transfer_milestone_id: fee2627 }));
  await d.rpc('bd', 'bd_revenue_beneficiaries_set', { p_distribution_id: licence, p_items: [
    { staff_id: 'DEMO-RO', beneficiary_name: PEOPLE.ro.name, share_pct: 60 }, { staff_id: 'DEMO-RO2', beneficiary_name: PEOPLE.ro2.name, share_pct: 40 }] });
  await d.rpc('bd', 'bd_revenue_distribution_advance', { p_distribution_id: licence, p_action: 'BD_VERIFY' });
  await d.rpc('fin', 'bd_revenue_distribution_advance', { p_distribution_id: licence, p_action: 'FINANCE_APPROVE' });
  await d.rpc('dir', 'bd_revenue_distribution_advance', { p_distribution_id: licence, p_action: 'DIRECTOR_APPROVE' });
  await d.rpc('fin', 'bd_revenue_distribution_advance', { p_distribution_id: licence, p_action: 'DISBURSE', p_ref: 'DEMO-PAY-1' });
  const consultancy = String(await d.rpc('bd', 'bd_revenue_distribution_create', { p_source_kind: 'CONSULTANCY', p_fiscal_year: '2026-27', p_gross_receipt_inr: 88_500, p_deductions_inr: 13_500, p_service_request_id: cnp }));
  await d.rpc('bd', 'bd_revenue_beneficiaries_set', { p_distribution_id: consultancy, p_items: [{ staff_id: 'DEMO-RO2', beneficiary_name: PEOPLE.ro2.name, share_pct: 100 }] });
  await d.rpc('bd', 'bd_revenue_distribution_advance', { p_distribution_id: consultancy, p_action: 'BD_VERIFY' });

  // One invention filed, one waiting
  const idf = await d.rpc('ro', 'ip_disclosure_save', { p_id: null, p_title: 'Demo panel casting method', p_division_code: DIV, p_project_id: GRANT, p_lead_inventor_staff_id: 'DEMO-RO', p_co_inventors: [PEOPLE.ro2.name], p_submit: true });
  await d.rpc('bd', 'ip_disclosure_review', { p_idf_id: idf, p_status: 'BD_SCREENING' });
  await d.rpc('dir', 'ip_disclosure_review', { p_idf_id: idf, p_status: 'IP_COMMITTEE_APPROVED' });
  const patent = String(await d.rpc('bd', 'ip_disclosure_review', { p_idf_id: idf, p_status: 'FILED', p_filing_date: '2026-07-01' }));
  await d.rpc('bd', 'ip_prosecution_event_add', { p_ip_id: patent, p_event_kind: 'COMPLETE_FILED', p_application_no: 'DEMO-APP-1', p_event_date: '2026-11-01' });
  await d.rpc('bd', 'ip_annuity_save', { p_id: null, p_ip_id: patent, p_annuity_year: 3, p_due_date: '2028-07-01', p_fee_inr: 8_000 });
  await d.rpc('ro2', 'ip_disclosure_save', { p_id: null, p_title: 'Demo slag brick mix', p_division_code: DIV, p_submit: true });
  return { mou, transfer, cnp, tsp, licence, consultancy, patent };
}

export async function runApars(d: Driver) {
  await d.rpc('hr', 'apar_bulk_initialize_mappings', { p_cycle_id: CYCLE });
  await d.rpc('hr', 'apar_mapping_save', { p_cycle_id: CYCLE, p_staff_id: 'DEMO-G2', p_cadre_group: 'GROUP_II', p_revo_staff_id: 'DEMO-REVO', p_ro_staff_ids: ['DEMO-RO', 'DEMO-RO2'] });

  const start = async (who: Who, sections: [string, Row][]) => {
    const id = String(await d.rpc(who, 'apar_report_create_or_get', { p_cycle_id: CYCLE }));
    for (const [key, data] of sections) await d.rpc(who, 'apar_section_save', { p_report_id: id, p_section_key: key, p_data: data });
    await d.rpc('hr', 'apar_part1_verify', { p_report_id: id });
    await d.rpc(who, 'apar_report_submit', { p_report_id: id });
    return id;
  };
  const roMark = (who: Who, id: string, grade: string, scores: Row) => d.rpc(who, 'apar_ro_save', { p_report_id: id, p_submit: true, p_payload: {
    grade_code: grade, behavioral_scores: scores, critical_appraisal: 'Demo appraisal', key_strengths: 'Careful work', areas_of_development: 'Record keeping', integrity_status: 'IMPECCABLE', pen_picture: 'Demo note' } });

  // Group III: the officers differ, the Director decides, the employee accepts
  const g3 = await start('emp3', [
    ['part2a_programmes', { programmes: [{ title: 'Demo furnace', role: 'Tech Support' }], timeDevoted: { testing_months: '9', st_services_months: '3' } }],
    ['annexure1', { rows: [{ programme: 'Furnace', task: 'Run the furnace', expectedOutput: '100 runs', outputCode: '20', targetDate: '2026-03-15' }] }],
    ['annexure2', { rows: [{ task: 'Run the furnace', workDone: '110 runs', distributedDate: '2026-03-15', revisedDate: '2026-03-10', constraints: 'None', outputCode: '20' }] }],
    ['outputs_6_1', { items: [{ category: '6.1(c)', item: '20 test reports', teamMembers: 'Self' }] }],
    ['outputs_6_2_3_4', { publications: [], techSupport: 'Furnace upkeep', otherStServices: 'Trained two students' }],
    ['part2a_misc', { honours: 'None', training: 'Furnace safety', aipr: { aiprFiledOnTime: 'YES' } }],
  ]);
  await roMark('ro', g3, 'VERY_GOOD', marks('leadership', [4, 4, 4, 4, 4]));
  await d.rpc('revo', 'apar_revo_save', { p_report_id: g3, p_submit: true, p_payload: { grade_code: 'EXCELLENT', agrees_with_ro: false, exceptions_remarks: 'More runs than planned', behavioral_scores: marks('leadership', [4, 4, 5, 4, 4]), integrity_status: 'IMPECCABLE' } });
  await d.rpc('dir', 'apar_head_decide', { p_report_id: g3, p_remarks: 'Reviewing Officer marks accepted', p_final_grade_code: 'EXCELLENT', p_final_total_100: 88.5 });
  await d.rpc('hr', 'apar_communicate', { p_report_id: g3 });
  await d.rpc('emp3', 'apar_finalize', { p_report_id: g3 });

  // Group II: two Reporting Officers, the mean is used, the Reviewing Officer agrees
  const g2 = await start('emp2', [
    ['part2_tasks', { generalTasks: [{ programme: 'Workshop', task: 'Make test pieces', expectedOutput: '200 pieces', assignedDate: '2025-04-10', plannedDate: '2026-03-20', role: 'Machinist' }], specialTasks: [] }],
    ['part3_self', { generalAppraisal: [{ task: 'Make test pieces', workDone: '210 pieces', actualDate: '2026-03-18', remarks: 'Done' }], specialAppraisal: [], distinguishedService: [] }],
  ]);
  await roMark('ro', g2, 'OUTSTANDING', marks('punctuality', [4, 5, 4, 4, 4]));
  await roMark('ro2', g2, 'VERY_GOOD', marks('punctuality', [4, 4, 4, 4, 3]));
  await d.rpc('revo', 'apar_revo_save', { p_report_id: g2, p_submit: true, p_payload: { grade_code: 'EXCELLENT', agrees_with_ro: true, behavioral_scores: {}, integrity_status: 'IMPECCABLE' } });
  await d.rpc('hr', 'apar_communicate', { p_report_id: g2 });
  await d.rpc('emp2', 'apar_finalize', { p_report_id: g2 });

  // Group I: the officers agree, the employee writes back, the Director raises the grade
  const g1 = await start('emp1', [['part1_notes', { workSummary: 'Lab cleaning and sample carrying' }]]);
  await roMark('ro', g1, 'GOOD', marks('punctuality', [3, 3, 4, 3, 4]));
  await d.rpc('revo', 'apar_revo_save', { p_report_id: g1, p_submit: true, p_payload: { grade_code: 'GOOD', agrees_with_ro: true, behavioral_scores: {}, integrity_status: 'IMPECCABLE' } });
  await d.rpc('hr', 'apar_communicate', { p_report_id: g1 });
  await d.rpc('emp1', 'apar_representation_submit', { p_report_id: g1, p_grounds: 'The extra night duty in January is not counted.' });
  await d.rpc('dir', 'apar_head_decide', { p_report_id: g1, p_remarks: 'Night duty checked, grade raised', p_final_grade_code: 'VERY_GOOD', p_final_total_100: 73.25 });
  return { g3, g2, g1 };
}
