import { Document, Page, Text, View, Image, StyleSheet } from '@react-pdf/renderer';
import type { MinutesVersionRow, SignatureRow } from './minutesApi';

/** Public link that shows the signature record for a verification code. */
export function verifyUrl(code: string, loc: { origin: string; pathname: string } = window.location): string {
  return `${loc.origin}${loc.pathname}#/verify/${encodeURIComponent(code)}`;
}

const styles = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 10, padding: 40, color: '#141413', backgroundColor: '#ffffff' },
  org: { fontSize: 9, color: '#5e5d59', textAlign: 'center' },
  title: { fontSize: 13, fontFamily: 'Helvetica-Bold', textAlign: 'center', marginTop: 6 },
  sub: { fontSize: 9, textAlign: 'center', color: '#5e5d59', marginBottom: 14 },
  body: { lineHeight: 1.4 },
  head: { fontFamily: 'Helvetica-Bold', marginTop: 18, marginBottom: 4 },
  sig: { flexDirection: 'row', borderBottom: '0.5pt solid #e8e6dc', padding: '3pt', fontSize: 9 },
  foot: { marginTop: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  code: { fontSize: 8, fontFamily: 'Courier', color: '#5e5d59' },
});

interface MinutesPdfProps {
  committee: string;
  meeting: { title: string; meeting_date: string; meeting_no?: number | null };
  version: MinutesVersionRow;
  signatures: SignatureRow[];
  qrDataUrl: string;
}

/** Signed minutes: body, each signer, the verification code and its QR. */
export function MinutesPdf({ committee, meeting, version, signatures, qrDataUrl }: MinutesPdfProps) {
  return (
    <Document title={`Minutes — ${committee} ${meeting.meeting_date}`}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.org}>CSIR-Advanced Materials and Processes Research Institute, Bhopal</Text>
        <Text style={styles.title}>Minutes{meeting.meeting_no ? ` of meeting no. ${meeting.meeting_no}` : ''} — {committee}</Text>
        <Text style={styles.sub}>{meeting.title} · {meeting.meeting_date} · version {version.version_no} · {version.status}</Text>
        {version.corrigendum_reason && <Text style={styles.sub}>Corrigendum: {version.corrigendum_reason}</Text>}
        <Text style={styles.body}>{version.body_markdown}</Text>
        <Text style={styles.head}>Signatures</Text>
        {signatures.map((s) => (
          <View key={s.verification_code} style={styles.sig} wrap={false}>
            <Text style={{ flex: 1 }}>{s.signer_name}{s.seat ? ` (${s.seat})` : ''}</Text>
            <Text style={{ width: 150 }}>{new Date(s.signed_at).toLocaleString('en-IN')}</Text>
            <Text style={{ width: 50 }}>{s.level}</Text>
          </View>
        ))}
        {version.verification_code && (
          <View style={styles.foot} wrap={false}>
            <Image src={qrDataUrl} style={{ width: 72, height: 72 }} />
            <View>
              <Text style={styles.code}>Verification code: {version.verification_code}</Text>
              <Text style={styles.code}>Text fingerprint (SHA-256): {version.pdf_hash}</Text>
            </View>
          </View>
        )}
      </Page>
    </Document>
  );
}
