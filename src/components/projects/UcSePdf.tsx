import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { headLabel, rupees } from '../../lib/projects/heads';
import type { ProjectInfo } from '../../types';
import type { ProjectUcSe } from '../../lib/projects/workbenchApi';

const styles = StyleSheet.create({
  page: { padding: 36, fontSize: 10, color: '#1F1E1D', fontFamily: 'Helvetica' },
  heading: { fontSize: 14, fontWeight: 'bold', textAlign: 'center', marginBottom: 4 },
  subheading: { fontSize: 10, textAlign: 'center', color: '#5A5550', marginBottom: 16 },
  section: { marginTop: 12, marginBottom: 6, fontSize: 11, fontWeight: 'bold', borderBottomWidth: 1, borderBottomColor: '#D6D1C8', paddingBottom: 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: '#EAE6DF' },
  label: { color: '#5A5550', width: '55%' },
  value: { width: '45%', textAlign: 'right' },
  boldRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, borderTopWidth: 1, borderTopColor: '#1F1E1D', fontWeight: 'bold' },
  footer: { marginTop: 28, fontSize: 9, color: '#5A5550' },
  signGrid: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 32 },
  signBox: { width: '30%', borderTopWidth: 0.8, borderTopColor: '#1F1E1D', paddingTop: 4, textAlign: 'center', fontSize: 9 },
});

const KIND_TITLE: Record<ProjectUcSe['kind'], string> = {
  GFR_12A: 'GFR 12-A — Utilization Certificate',
  GFR_12C: 'GFR 12-C — Utilization Certificate (State / Non-Govt)',
  SE_ANNUAL: 'Annual Statement of Expenditure',
  SE_FINAL: 'Final Statement of Expenditure',
};

export function UcSePdf({ project, record }: { project: ProjectInfo; record: ProjectUcSe }) {
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <Text style={styles.heading}>CSIR-AMPRI, BHOPAL</Text>
        <Text style={styles.subheading}>{KIND_TITLE[record.kind]} · Financial Year {record.fiscal_year}</Text>

        <View>
          <View style={styles.row}><Text style={styles.label}>Project No / ID</Text><Text style={styles.value}>{project.ProjectNo} ({project.ProjectID})</Text></View>
          <View style={styles.row}><Text style={styles.label}>Project Title</Text><Text style={styles.value}>{project.ProjectName}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Principal Investigator</Text><Text style={styles.value}>{project.PrincipalInvestigator}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Sponsoring Agency</Text><Text style={styles.value}>{project.SponsorerName || 'CSIR'}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Document Status</Text><Text style={styles.value}>{record.status}</Text></View>
        </View>

        <Text style={styles.section}>Fund Summary (INR)</Text>
        <View>
          <View style={styles.row}><Text style={styles.label}>Unspent Opening Balance</Text><Text style={styles.value}>{rupees(record.opening_balance)}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Grants / Funds Received ({record.fiscal_year})</Text><Text style={styles.value}>{rupees(record.grants_received)}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Interest Earned / Misc. Receipts</Text><Text style={styles.value}>{rupees(record.interest_earned)}</Text></View>
          <View style={styles.boldRow}><Text style={styles.label}>Total Available Funds</Text><Text style={styles.value}>{rupees(record.total_available)}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Actual Expenditure ({record.fiscal_year})</Text><Text style={styles.value}>{rupees(record.expenditure)}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Unspent Balance Refunded</Text><Text style={styles.value}>{rupees(record.unspent_refunded)}</Text></View>
          <View style={styles.boldRow}><Text style={styles.label}>Closing Unspent Balance</Text><Text style={styles.value}>{rupees(record.closing_balance)}</Text></View>
        </View>

        {record.head_breakdown.length > 0 && (
          <>
            <Text style={styles.section}>Head-wise Expenditure ({record.fiscal_year})</Text>
            <View>
              <View style={styles.boldRow}>
                <Text style={{ width: '40%' }}>Head</Text>
                <Text style={{ width: '30%', textAlign: 'right' }}>Sanctioned</Text>
                <Text style={{ width: '30%', textAlign: 'right' }}>Spent</Text>
              </View>
              {record.head_breakdown.map((h) => (
                <View key={h.head} style={styles.row}>
                  <Text style={{ width: '40%' }}>{headLabel(h.head)}</Text>
                  <Text style={{ width: '30%', textAlign: 'right' }}>{rupees(h.sanctioned)}</Text>
                  <Text style={{ width: '30%', textAlign: 'right' }}>{rupees(h.spent)}</Text>
                </View>
              ))}
            </View>
          </>
        )}

        <View style={styles.signGrid}>
          <Text style={styles.signBox}>Head PME{record.pme_verified_at ? `\n${record.pme_verified_at.slice(0, 10)}` : ''}</Text>
          <Text style={styles.signBox}>Finance &amp; Accounts{record.finance_verified_at ? `\n${record.finance_verified_at.slice(0, 10)}` : ''}</Text>
          <Text style={styles.signBox}>Director{record.director_signed_at ? `\n${record.director_signed_at.slice(0, 10)}` : ''}</Text>
        </View>

        <Text style={styles.footer}>
          {record.verification_code
            ? `SURYA Verification Code: ${record.verification_code}`
            : 'Draft — not yet digitally signed by Director.'}
        </Text>
      </Page>
    </Document>
  );
}
