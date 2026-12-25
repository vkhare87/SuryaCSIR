import { describe, it, expect } from 'vitest';
import { canVerify, toTraceRow } from './trace';
import { verifiedUntil } from '../ask/client';

describe('decision trace rows (7.2)', () => {
  it('maps a query_log row and allows verify only for cited document answers', () => {
    const r = toTraceRow({
      id: 'q1', created_at: '2026-12-06', question: 'TA?', mode: 'document', route: 'document',
      doc_nodes: [{ document_id: 'd1', node_title: 'TA', page_start: 2, page_end: 2 }], refusal_reason: null,
      citations: [{}],
    });
    expect(r.docNodes[0].node_title).toBe('TA');
    expect(canVerify(r)).toBe(true);
    expect(canVerify({ ...r, refusalReason: 'no_grounded_answer' })).toBe(false);
    expect(canVerify({ ...r, mode: 'structured' })).toBe(false);
    expect(canVerify({ ...r, citationCount: 0 })).toBe(false);
    expect(canVerify({ ...r, route: 'verified' })).toBe(false);
    expect(toTraceRow({ id: 'x' }).docNodes).toEqual([]);
  });

  it('reads the verified-until date only from a verified answer', () => {
    expect(verifiedUntil({ trace: { route: 'verified', expires_on: '2027-03-01' } })).toBe('2027-03-01');
    expect(verifiedUntil({ trace: { route: 'document' } })).toBeNull();
    expect(verifiedUntil({})).toBeNull();
  });
});
