import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/index.css', 'utf8').replace(/\r/g, '');

function block(opening: string): string {
  const start = css.indexOf(opening);
  if (start < 0) throw new Error(`index.css has no "${opening}"`);
  return css.slice(start, css.indexOf('\n}', start));
}

const tokens = (source: string, prefix: string): Record<string, string> =>
  Object.fromEntries([...source.matchAll(new RegExp(`${prefix}([a-z-]+):\\s*(#[0-9a-f]{6})`, 'gi'))].map(m => [m[1], m[2]]));

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(i => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const GROUNDS = ['background', 'surface', 'surface-hover', 'surface-raised'];

describe('text contrast (WCAG 1.4.3, 4.5:1)', () => {
  it.each([
    ['light', '\n:root {\n  --color-background', '\n:root,\n.bg-ivory'],
    ['dark', '\n.dark {\n  --color-background', '\n.dark,\n.bg-near-black'],
  ])('every text shade is readable on every %s ground', (_theme, surfaces, texts) => {
    const grounds = tokens(block(surfaces), '--color-');
    const shades = { ...tokens(block(texts), '--text-color-'), 'text-muted': grounds['text-muted'], text: grounds.text };
    expect(Object.keys(shades).length).toBeGreaterThan(10);
    const weak = Object.entries(shades).flatMap(([name, shade]) =>
      GROUNDS.filter(g => contrast(shade, grounds[g]) < 4.5).map(g => `${name} on ${g}`));
    expect(weak).toEqual([]);
  });

  it('ivory text is readable on every filled button colour', () => {
    const theme = block('@theme {');
    const fills = Object.values(tokens(theme, '--background-color-'))
      .concat(css.match(/--gradient-brand:.*/)?.[0].match(/#[0-9a-f]{6}/gi) ?? []);
    expect(fills.length).toBe(5);
    expect(fills.filter(f => contrast(tokens(theme, '--color-').ivory, f) < 4.5)).toEqual([]);
  });
});
