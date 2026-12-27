import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { rupees } from '../../lib/projects/heads';
import type { BdServiceCostItem, BdServiceRequest } from '../../lib/bd/commercializationApi';

const styles = StyleSheet.create({
  page: { padding: 36, fontSize: 10, color: '#1F1E1D', fontFamily: 'Helvetica' },
  heading: { fontSize: 14, fontWeight: 'bold', textAlign: 'center', marginBottom: 4 },
  subheading: { fontSize: 10, textAlign: 'center', color: '#5A5550', marginBottom: 16 },
  section: { marginTop: 12, marginBottom: 6, fontSize: 11, fontWeight: 'bold', borderBottomWidth: 1, borderBottomColor: '#D6D1C8', paddingBottom: 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: '#EAE6DF' },
  label: { color: '#5A5550', width: '40%' },
  value: { width: '60%', textAlign: 'right' },
  boldRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, borderTopWidth: 1, borderTopColor: '#1F1E1D', fontWeight: 'bold' },
  itemRow: { flexDirection: 'row', paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: '#EAE6DF' },
  colDesc: { width: '42%' },
  colKind: { width: '18%' },
  colQty: { width: '14%', textAlign: 'right' },
  colRate: { width: '13%', textAlign: 'right' },
  colAmt: { width: '13%', textAlign: 'right' },
  signGrid: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 36 },
  signBox: { width: '30%', borderTopWidth: 0.8, borderTopColor: '#1F1E1D', paddingTop: 4, textAlign: 'center', fontSize: 9 },
  footer: { marginTop: 20, fontSize: 8.5, color: '#5A5550' },
});

export function ServiceQuotationPdf({
  request,
  items,
}: {
  request: BdServiceRequest;
  items: BdServiceCostItem[];
}) {
  const kindLabel = request.service_kind === 'CNP' ? 'Consultancy Project (CNP)' : 'Technical Services / Testing (TSP)';
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <Text style={styles.heading}>CSIR-AMPRI, BHOPAL</Text>
        <Text style={styles.subheading}>Quotation &amp; Cost Sheet · {kindLabel}</Text>

        <View>
          <View style={styles.row}><Text style={styles.label}>Request Code</Text><Text style={styles.value}>{request.request_code || request.id}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Title</Text><Text style={styles.value}>{request.title}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Client / Organisation</Text><Text style={styles.value}>{request.client_name}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Division</Text><Text style={styles.value}>{request.division_code || '—'}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Status</Text><Text style={styles.value}>{request.status}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Quote Valid Until</Text><Text style={styles.value}>{request.quote_valid_until || '30 days from issue'}</Text></View>
        </View>

        {request.scope && (
          <>
            <Text style={styles.section}>Scope of Work</Text>
            <Text>{request.scope}</Text>
          </>
        )}

        <Text style={styles.section}>Cost Sheet Line Items</Text>
        <View style={styles.boldRow}>
          <Text style={styles.colDesc}>Description</Text>
          <Text style={styles.colKind}>Category</Text>
          <Text style={styles.colQty}>Qty</Text>
          <Text style={styles.colRate}>Rate</Text>
          <Text style={styles.colAmt}>Amount</Text>
        </View>
        {items.length === 0 ? (
          <View style={styles.row}><Text>No cost items recorded yet.</Text></View>
        ) : (
          items.map((it) => (
            <View key={it.id} style={styles.itemRow}>
              <Text style={styles.colDesc}>{it.description}</Text>
              <Text style={styles.colKind}>{it.item_kind}</Text>
              <Text style={styles.colQty}>{it.quantity} {it.unit}</Text>
              <Text style={styles.colRate}>{rupees(it.unit_rate_inr)}</Text>
              <Text style={styles.colAmt}>{rupees(it.amount_inr)}</Text>
            </View>
          ))
        )}

        <Text style={styles.section}>Summary (INR)</Text>
        <View>
          <View style={styles.row}><Text style={styles.label}>Direct Cost</Text><Text style={styles.value}>{rupees(request.direct_cost_inr)}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Institutional Overhead ({request.overhead_pct}%)</Text><Text style={styles.value}>{rupees(request.overhead_inr)}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Subtotal</Text><Text style={styles.value}>{rupees(request.subtotal_inr)}</Text></View>
          <View style={styles.row}><Text style={styles.label}>GST ({request.gst_pct}%)</Text><Text style={styles.value}>{rupees(request.gst_inr)}</Text></View>
          <View style={styles.boldRow}><Text style={styles.label}>Grand Total Payable</Text><Text style={styles.value}>{rupees(request.total_inr)}</Text></View>
        </View>

        <View style={styles.signGrid}>
          <Text style={styles.signBox}>Project Leader</Text>
          <Text style={styles.signBox}>Head BD</Text>
          <Text style={styles.signBox}>Director</Text>
        </View>

        <Text style={styles.footer}>
          Generated by SURYA BD Hub. Overhead and GST rates follow effective-dated CSIR rules (csir_rules).
        </Text>
      </Page>
    </Document>
  );
}
