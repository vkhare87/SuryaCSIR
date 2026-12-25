import { describe, it, expect } from 'vitest';
import { isValidElement, type ReactNode } from 'react';
import { Image } from '@react-pdf/renderer';
import { LetterPdf } from './letterhead';

function count(node: ReactNode, type: unknown): number {
  if (Array.isArray(node)) return node.reduce((n, c) => n + count(c, type), 0);
  if (!isValidElement(node)) return 0;
  const el = node as { type: unknown; props: { children?: ReactNode } };
  return (el.type === type ? 1 : 0) + count(el.props.children, type);
}

const base = { recordNo: 'AMPRI/L/2026/7', date: '2026-12-05', title: 'Bonafide certificate', body: 'Text' };

describe('LetterPdf', () => {
  it('has a QR only when the letter carries a verification code', () => {
    expect(count(LetterPdf({ ...base, verifyCode: null }), Image)).toBe(0);
    expect(count(LetterPdf({ ...base, verifyCode: 'SURYA-1', qrDataUrl: 'data:image/png;base64,x' }), Image)).toBe(1);
  });
});
