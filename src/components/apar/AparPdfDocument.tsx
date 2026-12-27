import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import {
  BEHAVIORAL_ATTRIBUTES,
  CADRE_LABEL,
  GRADE_LABEL,
  SEVEN_POINT_SCALE,
  STATUS_LABEL,
} from '../../lib/apar/scoring';
import type { AparReportBundle } from '../../types/apar';

const styles = StyleSheet.create({
  page: { padding: 30, fontSize: 9, color: '#1F1E1D', fontFamily: 'Helvetica', lineHeight: 1.35 },
  header: { borderBottomWidth: 1.2, borderBottomColor: '#1F1E1D', paddingBottom: 8, marginBottom: 12, textAlign: 'center' },
  org: { fontSize: 12, fontFamily: 'Helvetica-Bold' },
  title: { fontSize: 11, fontFamily: 'Helvetica-Bold', marginTop: 2 },
  subtitle: { fontSize: 9, color: '#5A5550', marginTop: 2 },
  sectionTitle: { fontSize: 10, fontFamily: 'Helvetica-Bold', marginTop: 10, marginBottom: 4, borderBottomWidth: 0.8, borderBottomColor: '#8B857B', paddingBottom: 2 },
  subTitle: { fontSize: 9, fontFamily: 'Helvetica-Bold', marginTop: 6, marginBottom: 2, color: '#30302E' },
  row: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: '#DDD7CC', paddingVertical: 2.5 },
  label: { width: '38%', color: '#5A5550' },
  val: { width: '62%' },
  tableHead: { flexDirection: 'row', backgroundColor: '#F3EFE8', borderBottomWidth: 0.8, borderBottomColor: '#8B857B', paddingVertical: 3, paddingHorizontal: 3, fontFamily: 'Helvetica-Bold', fontSize: 8 },
  tableRow: { flexDirection: 'row', borderBottomWidth: 0.4, borderBottomColor: '#DDD7CC', paddingVertical: 3, paddingHorizontal: 3, fontSize: 8 },
  cell: { flex: 1, paddingRight: 4 },
  box: { borderWidth: 0.6, borderColor: '#B8B1A6', padding: 6, marginTop: 3, minHeight: 28 },
  signGrid: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 28 },
  signBox: { width: '30%', borderTopWidth: 0.8, borderTopColor: '#1F1E1D', paddingTop: 4, textAlign: 'center', fontSize: 8 },
  note: { fontSize: 7.5, color: '#5A5550', marginTop: 6 },
  footer: { position: 'absolute', bottom: 18, left: 30, right: 30, fontSize: 7.5, color: '#7A746C', flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 0.4, borderTopColor: '#DDD7CC', paddingTop: 4 },
});

function str(v: unknown): string {
  return typeof v === 'string' || typeof v === 'number' ? String(v) : '';
}

function arr(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
}

function sectionMap(bundle: AparReportBundle): Map<string, Record<string, unknown>> {
  const m = new Map<string, Record<string, unknown>>();
  for (const s of bundle.sections) m.set(s.section_key, s.data ?? {});
  return m;
}

function GenericTable({ headers, keys, rows }: { headers: string[]; keys: string[]; rows: Record<string, unknown>[] }) {
  if (rows.length === 0) {
    return <Text style={styles.note}>Nil / No entries recorded.</Text>;
  }
  return (
    <View>
      <View style={styles.tableHead}>
        {headers.map((h, i) => <Text key={i} style={styles.cell}>{h}</Text>)}
      </View>
      {rows.map((r, ri) => (
        <View key={ri} style={styles.tableRow}>
          {keys.map((k, ki) => <Text key={ki} style={styles.cell}>{str(r[k]) || '—'}</Text>)}
        </View>
      ))}
    </View>
  );
}

export function AparPdfDocument({ bundle }: { bundle: AparReportBundle }) {
  const { report, ro_appraisals, revo_appraisal } = bundle;
  const sm = sectionMap(bundle);
  const p1 = sm.get('part1') ?? {};
  const attrs = BEHAVIORAL_ATTRIBUTES[report.cadre_group];

  const isGroup3 = report.cadre_group === 'GROUP_III';
  const isGroup2 = report.cadre_group === 'GROUP_II';
  const part1Verifier = isGroup3 ? 'US(CO)' : 'COA / AO';

  const p2prog = sm.get('part2a_programmes') ?? {};
  const td = (p2prog.timeDevoted as Record<string, unknown> | undefined) ?? {};
  const annex1 = sm.get('annexure1') ?? {};
  const annex2 = sm.get('annexure2') ?? {};
  const out61 = sm.get('outputs_6_1') ?? {};
  const out62 = sm.get('outputs_6_2_3_4') ?? {};
  const misc = sm.get('part2a_misc') ?? {};
  const aipr = (misc.aipr as Record<string, unknown> | undefined) ?? {};

  const p2Tasks = sm.get('part2_tasks') ?? {};
  const p3Self = sm.get('part3_self') ?? {};
  const p1Notes = sm.get('part1_notes') ?? {};

  const firstRo = ro_appraisals[0] ?? null;

  return (
    <Document title={`APAR ${report.cadre_group} ${report.staff_id}`} author="CSIR-AMPRI SURYA">
      {/* Page 1: Header + Part I */}
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.org}>COUNCIL OF SCIENTIFIC &amp; INDUSTRIAL RESEARCH</Text>
          <Text style={styles.subtitle}>CSIR — Advanced Materials and Processes Research Institute (AMPRI), Bhopal</Text>
          <Text style={styles.title}>ANNUAL PERFORMANCE APPRAISAL REPORT — {CADRE_LABEL[report.cadre_group]}</Text>
          <Text style={styles.subtitle}>
            Reporting Period: {report.period_from ?? '—'} to {report.period_to ?? '—'} · Status: {STATUS_LABEL[report.status]}
          </Text>
        </View>

        <Text style={styles.sectionTitle}>PART I — PARTICULARS OF THE EMPLOYEE</Text>
        {[
          ['1. Name (in block letters)', str(p1.name)],
          ['2. Code Number', str(p1.codeNumber) || report.staff_id],
          ['3. Date of Birth', str(p1.dob)],
          ['4. Date of Joining CSIR', str(p1.dojCsir)],
          ['5(a). Division / Area / Section', str(p1.division)],
          ...(isGroup3 ? [['5(b). Programme(s) / Activity(ies)', str(p1.programme)]] : []),
          ['6(a). Designation', str(p1.designation)],
          ['6(b). Group & Grade', str(p1.groupAndGrade)],
          ['6(c). Date of Appointment to Present Post', str(p1.doappPresentPost)],
          ['6(d). Date of Joining Division / Section', str(p1.dojDivision)],
          ['7. Reporting Officer(s)', str(p1.reportingOfficers)],
          ['8. Reviewing Officer', str(p1.reviewingOfficer)],
        ].map(([lbl, val], i) => (
          <View key={i} style={styles.row}>
            <Text style={styles.label}>{lbl}</Text>
            <Text style={styles.val}>{val || '—'}</Text>
          </View>
        ))}

        <Text style={styles.subTitle}>9. Qualifications (Academic / Scientific / Technical)</Text>
        <GenericTable
          headers={['Degree / Diploma / Certificate', 'Year', 'Subject(s)', 'Specialization']}
          keys={['degree', 'year', 'subject', 'specialization']}
          rows={arr(p1.qualifications)}
        />

        {isGroup3 && (
          <>
            <Text style={styles.subTitle}>10. Membership of Professional Societies</Text>
            <GenericTable
              headers={['Name of the Society', 'Class of Membership']}
              keys={['society', 'class']}
              rows={arr(p1.societies)}
            />
          </>
        )}

        <Text style={styles.subTitle}>{isGroup3 ? '11.' : '10.'} Leave Record (other than Casual Leave)</Text>
        <View style={styles.box}><Text>{str(p1.leaveRecord) || 'Nil'}</Text></View>

        <View style={styles.signGrid}>
          <Text style={styles.signBox}>
            Verified by {part1Verifier}{report.part1_verified_at ? `\n${report.part1_verified_at.slice(0, 10)}` : ''}
          </Text>
          <Text style={styles.signBox}>Signature of Employee with Date</Text>
          <Text style={styles.signBox}>Employee Code: {report.staff_id}</Text>
        </View>

        {report.cadre_group === 'GROUP_I' && str(p1Notes.workSummary) && (
          <>
            <Text style={styles.sectionTitle}>Employee Verification Note / Brief Summary</Text>
            <View style={styles.box}><Text>{str(p1Notes.workSummary)}</Text></View>
          </>
        )}

        <View style={styles.footer} fixed>
          <Text>SURYA · CSIR-AMPRI APAR ({report.cadre_group})</Text>
          <Text>Report ID: {report.id.slice(0, 8)} · Generated {new Date().toISOString().slice(0, 10)}</Text>
        </View>
      </Page>

      {/* Group III Self-Assessment Pages */}
      {isGroup3 && (
        <Page size="A4" style={styles.page}>
          <Text style={styles.sectionTitle}>PART II(A) — SELF ASSESSMENT REPORT BY THE EMPLOYEE</Text>
          <Text style={styles.subTitle}>1–2. Programmes / Activities / Projects &amp; Role</Text>
          <GenericTable
            headers={['Programme / Activity / Project', 'Role']}
            keys={['title', 'role']}
            rows={arr(p2prog.programmes)}
          />

          <Text style={styles.subTitle}>3. Type of Work Engaged In &amp; Time Devoted (months)</Text>
          <View style={styles.row}><Text style={styles.label}>R&amp;D / Design / Testing</Text><Text style={styles.val}>{`${str(td.rd_months) || '0'} / ${str(td.design_months) || '0'} / ${str(td.testing_months) || '0'} mo`}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Doc/Pub / S&amp;T Services / Eng Services</Text><Text style={styles.val}>{`${str(td.doc_months) || '0'} / ${str(td.st_services_months) || '0'} / ${str(td.eng_services_months) || '0'} mo`}</Text></View>
          <View style={styles.row}><Text style={styles.label}>PME &amp; HRD / Other</Text><Text style={styles.val}>{`${str(td.pme_months) || '0'} / ${str(td.other_months) || '0'} mo`}</Text></View>

          <Text style={styles.subTitle}>Annexure I — Tasks Assigned (Output Codes 1–28)</Text>
          <GenericTable
            headers={['Programme', 'Task Assigned', 'Expected Output', 'Code', 'Target Date']}
            keys={['programme', 'task', 'expectedOutput', 'outputCode', 'targetDate']}
            rows={arr(annex1.rows)}
          />

          <Text style={styles.subTitle}>Annexure II — Work Done &amp; Constraints</Text>
          <GenericTable
            headers={['Task Assigned', 'Work Done', 'Target', 'Revised', 'Constraints', 'Code']}
            keys={['task', 'workDone', 'distributedDate', 'revisedDate', 'constraints', 'outputCode']}
            rows={arr(annex2.rows)}
          />

          <Text style={styles.subTitle}>6.1 S&amp;T Outputs — Know-how, Expertise &amp; Services</Text>
          <GenericTable
            headers={['Sub-category', 'Item / Particulars', 'Team Member(s)']}
            keys={['category', 'item', 'teamMembers']}
            rows={arr(out61.items)}
          />

          <Text style={styles.subTitle}>6.2 Research Publications, Reports, Conferences &amp; Lectures</Text>
          <GenericTable
            headers={['Type', 'Particulars', 'Author(s)']}
            keys={['category', 'item', 'authors']}
            rows={arr(out62.publications)}
          />

          <Text style={styles.subTitle}>6.3 Technical Support &amp; 6.4 Other S&amp;T Services</Text>
          <View style={styles.box}><Text>{[str(out62.techSupport), str(out62.otherStServices)].filter(Boolean).join('\n\n') || 'Nil'}</Text></View>

          <Text style={styles.subTitle}>7. Honours / Awards · 8. Training · 8(a). AIPR Declaration</Text>
          <View style={styles.row}><Text style={styles.label}>Honours / Awards</Text><Text style={styles.val}>{str(misc.honours) || 'Nil'}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Additional Qual. / Training</Text><Text style={styles.val}>{str(misc.training) || 'Nil'}</Text></View>
          <View style={styles.row}><Text style={styles.label}>AIPR Filed by 31 Jan?</Text><Text style={styles.val}>{`${str(aipr.aiprFiledOnTime) || '—'} ${str(aipr.aiprFilingDate)}`}</Text></View>

          <View style={styles.signGrid}>
            <Text style={styles.signBox}>Signature of Employee with Date</Text>
            <Text style={styles.signBox}>Signature of Reporting Officer with Date</Text>
          </View>
        </Page>
      )}

      {/* Group II Self-Assessment Page */}
      {isGroup2 && (
        <Page size="A4" style={styles.page}>
          <Text style={styles.sectionTitle}>PART II — TASK ASSIGNMENT</Text>
          <Text style={styles.subTitle}>(a) General Tasks</Text>
          <GenericTable
            headers={['Programme', 'Task', 'Expected Output', 'Assigned', 'Planned', 'Role']}
            keys={['programme', 'task', 'expectedOutput', 'assignedDate', 'plannedDate', 'role']}
            rows={arr(p2Tasks.generalTasks)}
          />
          <Text style={styles.subTitle}>(b) Special Tasks</Text>
          <GenericTable
            headers={['Programme', 'Task', 'Expected Output', 'Assigned', 'Planned', 'Role']}
            keys={['programme', 'task', 'expectedOutput', 'assignedDate', 'plannedDate', 'role']}
            rows={arr(p2Tasks.specialTasks)}
          />

          <Text style={styles.sectionTitle}>PART III — PERFORMANCE SELF APPRAISAL</Text>
          <Text style={styles.subTitle}>(a) General Tasks — Self Appraisal</Text>
          <GenericTable
            headers={['Task Assigned', 'Work Done', 'Actual Date', 'Self Remarks']}
            keys={['task', 'workDone', 'actualDate', 'remarks']}
            rows={arr(p3Self.generalAppraisal)}
          />
          <Text style={styles.subTitle}>(b) Special Tasks — Self Appraisal</Text>
          <GenericTable
            headers={['Task Assigned', 'Work Done', 'Actual Date', 'Self Remarks']}
            keys={['task', 'workDone', 'actualDate', 'remarks']}
            rows={arr(p3Self.specialAppraisal)}
          />
          <Text style={styles.subTitle}>Specialized Work / Distinguished Service</Text>
          <GenericTable
            headers={['Specialized Work / Service', 'Self Appraisal']}
            keys={['service', 'selfAppraisal']}
            rows={arr(p3Self.distinguishedService)}
          />
          <View style={styles.signGrid}>
            <Text style={styles.signBox}>Signature of Employee with Date</Text>
          </View>
        </Page>
      )}

      {/* Appraisal, Behavioral, Final Marks & Head of Lab Page */}
      <Page size="A4" style={styles.page}>
        <Text style={styles.sectionTitle}>
          {isGroup3 ? 'PART II(B) — APPRAISAL BY REPORTING & REVIEWING OFFICER' : isGroup2 ? 'PART III–V — APPRAISAL, BEHAVIORAL & FINAL MARKS' : 'PART II(A) — APPRAISAL BY REPORTING & REVIEWING OFFICER'}
        </Text>

        {ro_appraisals.length === 0 ? (
          <View style={styles.box}><Text>Reporting Officer appraisal not yet submitted / pending disclosure.</Text></View>
        ) : ro_appraisals.map((ro) => (
          <View key={ro.id} style={{ marginBottom: 8 }}>
            <Text style={styles.subTitle}>Reporting Officer: {ro.ro_name || ro.ro_staff_id} ({ro.ro_designation || 'RO'}) · Status: {ro.status}</Text>
            {report.cadre_group === 'GROUP_I' && (
              <>
                <View style={styles.row}><Text style={styles.label}>1. Work Assigned</Text><Text style={styles.val}>{ro.work_assigned_summary || '—'}</Text></View>
                <View style={styles.row}><Text style={styles.label}>2. Work Completed</Text><Text style={styles.val}>{ro.work_completed_summary || '—'}</Text></View>
                <View style={styles.row}><Text style={styles.label}>3. Distinguished Service</Text><Text style={styles.val}>{ro.distinguished_service_remarks || '—'}</Text></View>
              </>
            )}
            <View style={styles.row}><Text style={styles.label}>Critical Appraisal</Text><Text style={styles.val}>{ro.critical_appraisal || ro.key_strengths || '—'}</Text></View>
            {ro.areas_of_development ? <View style={styles.row}><Text style={styles.label}>Areas of Development</Text><Text style={styles.val}>{ro.areas_of_development}</Text></View> : null}
            <View style={styles.row}><Text style={styles.label}>Grade Awarded (7-Point Scale)</Text><Text style={styles.val}>{ro.grade_code ? GRADE_LABEL[ro.grade_code] : '—'}</Text></View>
          </View>
        ))}

        <Text style={styles.subTitle}>Reviewing Officer Appraisal</Text>
        {!revo_appraisal ? (
          <View style={styles.box}><Text>Reviewing Officer appraisal not yet submitted / pending disclosure.</Text></View>
        ) : (
          <View>
            <View style={styles.row}><Text style={styles.label}>Officer</Text><Text style={styles.val}>{revo_appraisal.revo_name || revo_appraisal.revo_staff_id || '—'}</Text></View>
            <View style={styles.row}><Text style={styles.label}>Accepts RO Report?</Text><Text style={styles.val}>{revo_appraisal.agrees_with_ro ? 'Yes' : `No — ${revo_appraisal.exceptions_remarks}`}</Text></View>
            <View style={styles.row}><Text style={styles.label}>Grade Awarded</Text><Text style={styles.val}>{revo_appraisal.grade_code ? GRADE_LABEL[revo_appraisal.grade_code] : '—'}</Text></View>
          </View>
        )}

        <Text style={styles.sectionTitle}>BEHAVIORAL ASPECTS (OUT OF 25) &amp; INTEGRITY</Text>
        {firstRo?.behavioral_redacted ? (
          <Text style={styles.note}>
            Per CSIR APAR Note III, final marks in Behavioral Aspects are confidential and not communicated unless rated Poor (1) or accompanied by adverse Integrity remarks.
          </Text>
        ) : (
          <>
            <View style={styles.tableHead}>
              <Text style={{ width: '50%' }}>Attribute</Text>
              <Text style={{ width: '25%', textAlign: 'right' }}>RO Marks (1–5)</Text>
              <Text style={{ width: '25%', textAlign: 'right' }}>RevO Marks (1–5)</Text>
            </View>
            {attrs.map((a) => (
              <View key={a.key} style={styles.tableRow}>
                <Text style={{ width: '50%' }}>{a.label}</Text>
                <Text style={{ width: '25%', textAlign: 'right' }}>{firstRo?.behavioral_scores?.[a.key]?.marks ?? '—'}</Text>
                <Text style={{ width: '25%', textAlign: 'right' }}>{revo_appraisal?.behavioral_scores?.[a.key]?.marks ?? '—'}</Text>
              </View>
            ))}
            <View style={styles.row}>
              <Text style={styles.label}>Integrity Status (O.M. 51/5/71)</Text>
              <Text style={styles.val}>{firstRo?.integrity_status ?? '—'} {firstRo?.integrity_remarks ? `· ${firstRo.integrity_remarks}` : ''}</Text>
            </View>
          </>
        )}

        <Text style={styles.sectionTitle}>FINAL MARKS APPORTIONMENT (75 + 25 = 100)</Text>
        <View style={styles.tableHead}>
          <Text style={styles.cell}>Component</Text>
          <Text style={{ width: '25%', textAlign: 'right' }}>Reporting Officer</Text>
          <Text style={{ width: '25%', textAlign: 'right' }}>Reviewing Officer</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={styles.cell}>Performance (out of 75)</Text>
          <Text style={{ width: '25%', textAlign: 'right' }}>{report.ro_performance_marks_75 ?? '—'}</Text>
          <Text style={{ width: '25%', textAlign: 'right' }}>{report.revo_performance_marks_75 ?? '—'}</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={styles.cell}>Behavioral (out of 25)</Text>
          <Text style={{ width: '25%', textAlign: 'right' }}>{firstRo?.behavioral_redacted ? 'Confidential' : (report.ro_behavioral_marks_25 ?? '—')}</Text>
          <Text style={{ width: '25%', textAlign: 'right' }}>{revo_appraisal?.behavioral_redacted ? 'Confidential' : (report.revo_behavioral_marks_25 ?? '—')}</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={styles.cell}>Final Grade / Total (100)</Text>
          <Text style={{ width: '25%', textAlign: 'right' }}>{report.ro_grade_code ?? '—'} {firstRo?.behavioral_redacted ? '' : (report.ro_total_100 != null ? `(${report.ro_total_100})` : '')}</Text>
          <Text style={{ width: '25%', textAlign: 'right' }}>{report.revo_grade_code ?? '—'} {revo_appraisal?.behavioral_redacted ? '' : (report.revo_total_100 != null ? `(${report.revo_total_100})` : '')}</Text>
        </View>

        <Text style={styles.subTitle}>Seven-Point Grade Scale Reference</Text>
        <Text style={styles.note}>{SEVEN_POINT_SCALE.map((g) => `${g.label}: ${g.marks100}`).join(' · ')}</Text>

        <Text style={styles.sectionTitle}>DECISION OF THE HEAD OF THE INSTITUTE (if difference of opinion / representation)</Text>
        <View style={styles.box}><Text>{report.head_remarks || ' '}</Text></View>

        <View style={styles.signGrid}>
          <Text style={styles.signBox}>Reporting Officer Signature &amp; Date</Text>
          <Text style={styles.signBox}>Reviewing Officer Signature &amp; Date</Text>
          <Text style={styles.signBox}>Head of Institute Signature &amp; Date</Text>
        </View>
      </Page>
    </Document>
  );
}
