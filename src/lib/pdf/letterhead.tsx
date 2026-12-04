import { Document, Page, Text, View, Image, StyleSheet } from '@react-pdf/renderer';

const styles = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 10.5, padding: 48, color: '#141413', backgroundColor: '#ffffff' },
  org: { fontSize: 12, fontFamily: 'Helvetica-Bold', textAlign: 'center' },
  sub: { fontSize: 8.5, color: '#5e5d59', textAlign: 'center', marginTop: 2 },
  rule: { borderBottom: '1pt solid #141413', marginTop: 8, marginBottom: 12 },
  meta: { flexDirection: 'row', justifyContent: 'space-between', fontSize: 9, marginBottom: 14 },
  title: { fontSize: 12, fontFamily: 'Helvetica-Bold', textAlign: 'center', marginBottom: 12 },
  to: { marginBottom: 10 },
  body: { lineHeight: 1.5 },
  sign: { marginTop: 36, alignItems: 'flex-end' },
  foot: { position: 'absolute', bottom: 36, left: 48, right: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  code: { fontSize: 8, fontFamily: 'Courier', color: '#5e5d59' },
});

export interface LetterProps {
  recordNo: string;
  date: string;
  title: string;
  to?: string;
  body: string;
  signer?: string;
  verifyCode: string | null;
  qrDataUrl?: string;
}

/**
 * One-page institute letter: header, record number and date, body, signature block, and
 * a QR to /verify/:code when the letter carries a signature.
 * ponytail: English header only; @react-pdf cannot shape Devanagari. Add the bilingual
 * letterhead as an <Image> when the institute supplies the artwork.
 */
export function LetterPdf({ recordNo, date, title, to, body, signer, verifyCode, qrDataUrl }: LetterProps) {
  return (
    <Document title={`${recordNo} — ${title}`}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.org}>CSIR-Advanced Materials and Processes Research Institute</Text>
        <Text style={styles.sub}>Council of Scientific &amp; Industrial Research · Hoshangabad Road, Bhopal 462026</Text>
        <View style={styles.rule} />
        <View style={styles.meta}>
          <Text>No. {recordNo}</Text>
          <Text>Date: {date}</Text>
        </View>
        <Text style={styles.title}>{title}</Text>
        {to && <Text style={styles.to}>To: {to}</Text>}
        <Text style={styles.body}>{body}</Text>
        <View style={styles.sign}>
          <Text>{signer ?? 'Authorised signatory'}</Text>
          <Text style={styles.code}>CSIR-AMPRI, Bhopal</Text>
        </View>
        {verifyCode && (
          <View style={styles.foot} fixed>
            {qrDataUrl && <Image src={qrDataUrl} style={{ width: 64, height: 64 }} />}
            <Text style={styles.code}>Digitally attested. Check at the SURYA verify page with code {verifyCode}.</Text>
          </View>
        )}
      </Page>
    </Document>
  );
}
