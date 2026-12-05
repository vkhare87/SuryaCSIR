import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer';
import type { NoticeItem } from './noticeHash';

const styles = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 10, padding: 40, color: '#141413', backgroundColor: '#ffffff' },
  org: { fontSize: 9, color: '#5e5d59', textAlign: 'center' },
  title: { fontSize: 13, fontFamily: 'Helvetica-Bold', textAlign: 'center', marginTop: 6 },
  sub: { fontSize: 9, textAlign: 'center', color: '#5e5d59', marginBottom: 14 },
  row: { flexDirection: 'row', borderBottom: '0.5pt solid #e8e6dc', padding: '4pt' },
  no: { width: 24 }, item: { flex: 1 },
  hash: { marginTop: 24, fontSize: 7, color: '#5e5d59', fontFamily: 'Courier' },
});

interface NoticePdfProps {
  committee: string;
  meetingNo: number | null;
  title: string;
  when: string;
  venue: string;
  items: NoticeItem[];
  hash: string;
}

/** Notice of meeting with its numbered agenda and the notice fingerprint. */
export function NoticePdf({ committee, meetingNo, title, when, venue, items, hash }: NoticePdfProps) {
  return (
    <Document title={`Notice — ${committee}${meetingNo ? ` meeting no. ${meetingNo}` : ''}`}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.org}>CSIR-Advanced Materials and Processes Research Institute, Bhopal</Text>
        <Text style={styles.title}>Notice of meeting{meetingNo ? ` no. ${meetingNo}` : ''} — {committee}</Text>
        <Text style={styles.sub}>{title} · {when} · {venue || 'Venue to be notified'}</Text>
        <Text style={{ fontFamily: 'Helvetica-Bold', marginBottom: 6 }}>Agenda</Text>
        {items.length === 0 && <Text>No agenda items yet.</Text>}
        {items.map((it, i) => (
          <View key={i} style={styles.row} wrap={false}>
            <Text style={styles.no}>{i + 1}.</Text>
            <Text style={styles.item}>{it.title ? `${it.title} — ${it.description}` : it.description}</Text>
          </View>
        ))}
        <Text style={styles.hash}>Notice fingerprint (SHA-256): {hash}</Text>
      </Page>
    </Document>
  );
}
