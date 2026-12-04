import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer';
import type { BookEntry } from './minutesApi';
import type { TermRow } from './constitutionApi';

const styles = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 10, padding: 40, color: '#141413', backgroundColor: '#ffffff' },
  org: { fontSize: 9, color: '#5e5d59', textAlign: 'center' },
  cover: { fontSize: 18, fontFamily: 'Helvetica-Bold', textAlign: 'center', marginTop: 120 },
  sub: { fontSize: 10, textAlign: 'center', color: '#5e5d59', marginTop: 8 },
  head: { fontSize: 12, fontFamily: 'Helvetica-Bold', marginBottom: 4 },
  meta: { fontSize: 8, color: '#5e5d59', marginBottom: 10 },
  body: { lineHeight: 1.4 },
  code: { marginTop: 12, fontSize: 8, fontFamily: 'Courier', color: '#5e5d59' },
});

/** Bound minutes book: a cover with the terms, then each issued / confirmed version in meeting order. */
export function MinutesBookPdf({ committee, terms, entries }: { committee: string; terms: TermRow[]; entries: BookEntry[] }) {
  return (
    <Document title={`Minutes book — ${committee}`}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.org}>CSIR-Advanced Materials and Processes Research Institute, Bhopal</Text>
        <Text style={styles.cover}>Minutes book — {committee}</Text>
        {[...terms].sort((a, b) => a.term_no - b.term_no).map((t) => (
          <Text key={t.id} style={styles.sub}>
            Term {t.term_no}: {t.from_on} to {t.to_on ?? 'present'}{t.order_ref ? ` · ${t.order_ref}` : ''}
          </Text>
        ))}
        <Text style={styles.sub}>{entries.length} set(s) of minutes</Text>
      </Page>
      {entries.map((e) => (
        <Page key={e.id} size="A4" style={styles.page}>
          <Text style={styles.head}>
            {e.meetings.meeting_no ? `Meeting no. ${e.meetings.meeting_no} — ` : ''}{e.meetings.title}
          </Text>
          <Text style={styles.meta}>
            {e.meetings.meeting_date} · version {e.version_no} · {e.status}{e.corrigendum_reason ? ` · corrigendum: ${e.corrigendum_reason}` : ''}
          </Text>
          <Text style={styles.body}>{e.body_markdown}</Text>
          <View>
            <Text style={styles.code}>Verification code: {e.verification_code ?? '—'}</Text>
            <Text style={styles.code}>Text fingerprint (SHA-256): {e.pdf_hash ?? '—'}</Text>
          </View>
        </Page>
      ))}
    </Document>
  );
}
