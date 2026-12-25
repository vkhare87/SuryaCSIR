import { describe, it, expect } from 'vitest';
import { groundingOf, briefFileName } from './grounding';
import type { AskCitation } from './client';

const cite = (document_id: string): AskCitation =>
  ({ document_id, title: 't', node_title: 'n', page_start: 1, page_end: 1, storage_path: '' });

describe('groundingOf', () => {
  it('structured answers come from records', () => {
    expect(groundingOf({ mode: 'structured', citations: [] })).toEqual({ level: 'grounded', label: 'From SURYA records' });
  });
  it('counts distinct documents', () => {
    expect(groundingOf({ mode: 'document', citations: [cite('a'), cite('b')] }).label).toBe('Grounded in 2 sources');
    expect(groundingOf({ mode: 'hybrid', citations: [cite('a'), cite('a')] })).toEqual({ level: 'partial', label: 'One source' });
  });
  it('no citations is never grounded', () => {
    expect(groundingOf({ mode: 'document', citations: [] })).toEqual({ level: 'none', label: 'Not grounded in a document' });
  });
});

describe('briefFileName', () => {
  it('dates and slugs the first five words', () => {
    expect(briefFileName('What is the PhD count in IMD?', new Date('2026-12-03'))).toBe('SURYA_brief_2026-12-03_what-is-the-phd-count.pdf');
  });
});
