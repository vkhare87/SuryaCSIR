import { describe, it, expect } from 'vitest';
import { verifyUrl } from './minutesPdf';

describe('verifyUrl', () => {
  it('points at the hash-routed verify page', () => {
    expect(verifyUrl('SURYA-ABC123', { origin: 'https://surya.example', pathname: '/app/' }))
      .toBe('https://surya.example/app/#/verify/SURYA-ABC123');
  });
});
