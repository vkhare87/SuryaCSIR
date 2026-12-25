import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer';
import { groundingOf } from './grounding';
import type { AskAnswer } from './client';

const styles = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 10, padding: 40, color: '#141413', backgroundColor: '#ffffff' },
  org: { fontSize: 8, color: '#5e5d59', textAlign: 'center' },
  title: { fontSize: 13, fontFamily: 'Helvetica-Bold', textAlign: 'center', marginTop: 5, marginBottom: 12 },
  bar: { fontSize: 9, fontFamily: 'Helvetica-Bold', borderBottom: '0.75pt solid #30302e', paddingBottom: 2, marginTop: 12, marginBottom: 4 },
  meta: { fontSize: 8, color: '#5e5d59' },
  body: { lineHeight: 1.4 },
  cite: { fontSize: 9, marginBottom: 2 },
});

/** Ask SURYA answer as a one-page decision brief. */
export function AskBriefPdf({ question, answer, askedAt }: { question: string; answer: AskAnswer; askedAt: Date }) {
  return (
    <Document title={`SURYA brief — ${question}`}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.org}>CSIR-Advanced Materials and Processes Research Institute, Bhopal</Text>
        <Text style={styles.title}>Ask SURYA — decision brief</Text>
        <Text style={styles.meta}>
          Asked {askedAt.toLocaleString('en-IN')} · Mode: {answer.mode} · {groundingOf(answer).label}
        </Text>
        <Text style={styles.bar}>Question</Text>
        <Text style={styles.body}>{question}</Text>
        <Text style={styles.bar}>Answer</Text>
        <Text style={styles.body}>{answer.answer}</Text>
        <Text style={styles.bar}>Sources</Text>
        {answer.citations.length === 0 && <Text>None.</Text>}
        <View>
          {answer.citations.map((c, i) => (
            <Text key={i} style={styles.cite}>
              {i + 1}. {c.title} — {c.node_title} (p.{c.page_start}{c.page_end !== c.page_start ? `–${c.page_end}` : ''})
            </Text>
          ))}
        </View>
      </Page>
    </Document>
  );
}
