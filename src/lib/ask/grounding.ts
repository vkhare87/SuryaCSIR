import type { AskAnswer } from './client';

export interface Grounding {
  level: 'grounded' | 'partial' | 'none';
  label: string;
}

/** How well an answer is backed: structured answers come from SURYA's own records;
 * document answers count distinct cited documents, not citation rows. */
export function groundingOf(a: Pick<AskAnswer, 'mode' | 'citations'>): Grounding {
  if (a.mode === 'structured') return { level: 'grounded', label: 'From SURYA records' };
  const n = new Set(a.citations.map((c) => c.document_id)).size;
  if (n >= 2) return { level: 'grounded', label: `Grounded in ${n} sources` };
  if (n === 1) return { level: 'partial', label: 'One source' };
  return { level: 'none', label: 'Not grounded in a document' };
}

/** SURYA_brief_YYYY-MM-DD_<first five words>.pdf */
export function briefFileName(question: string, askedAt: Date): string {
  const slug = question.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).slice(0, 5).join('-') || 'question';
  return `SURYA_brief_${askedAt.toISOString().slice(0, 10)}_${slug}.pdf`;
}
