import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { StaffMember } from '../../types';
import { readSavedPage } from './api';
import { addPapers, mergePapers } from './openalex';
import { assembleProfile } from './parser';
import type { IrinsPublication } from './types';

const page = readFileSync(join(process.cwd(), 'scripts/irins/__fixtures__/profile-625235.html'), 'utf8');
const person = (Name: string, VidwanID: string) => ({ ID: '1', Name, VidwanID }) as StaffMember;
const paper = (title: string, year: string, doi = ''): IrinsPublication => ({ title, year, doi, authors: [], journal: '', type: '' });
const work = (title: string, doi: string) => ({
  title, doi: `https://doi.org/${doi}`, publication_year: 2025, type: 'article', cited_by_count: 3,
  primary_location: { source: { display_name: 'Nanoscale' } }, authorships: [{ author: { display_name: 'Sarika Verma' } }],
});
const reply = (count: number, results: unknown[], status = 200) => new Response(JSON.stringify({ meta: { count }, results }), { status });

describe('readSavedPage', () => {
  it('gives the page to the person with that Vidwan number', () => {
    expect(readSavedPage(page, [person('Dr. Sarika Verma', '625235')]).profile.name).toBe('Dr Sarika Verma');
  });
  it('refuses a wrong person, an unknown number, the robot check and a single-file page', () => {
    expect(() => readSavedPage(page, [person('Dr. Raju Khan', '625235')])).toThrow(/Correct the number/);
    expect(() => readSavedPage(page, [person('Dr. Sarika Verma', '1')])).toThrow(/no staff member/);
    expect(() => readSavedPage('<html><head><title>Just a moment...</title></head></html>', [])).toThrow(/robot check/);
    expect(() => readSavedPage('From: <Saved by Blink>\nSnapshot-Content-Location: x', [])).toThrow(/Webpage, Complete/);
  });
});

describe('papers', () => {
  it('counts the same DOI or title once, newest first', () => {
    const merged = mergePapers([paper('New <x>', '2026'), paper('A B', '2024', '10.1/A')], [paper('a-b', '2024'), paper('Other', '2025', '10.1/a'), paper('Old', '2001')]);
    expect(merged.map(p => p.title)).toEqual(['New <x>', 'A B', 'Old']);
  });
  it('reads every page of OpenAlex by ORCID', async () => {
    const f = vi.fn<typeof fetch>().mockResolvedValueOnce(reply(2, [work('One <sub>2</sub>', '10.1/a')])).mockResolvedValueOnce(reply(2, [work('Two', '10.1/b')]));
    const p = await addPapers(assembleProfile(page), f);
    expect(p.publications.map(x => x.title)).toEqual(['One 2', 'Two']);
    expect(p.publications[0]).toMatchObject({ doi: '10.1/a', journal: 'Nanoscale', citations: 3, year: '2025' });
    expect(String(f.mock.calls[0][0])).toContain('0000-0002-8121-8575');
  });
  it('keeps only the papers written at AMPRI when OpenAlex mixes two people', async () => {
    const by = (title: string, orcid: string, id: string) => ({ ...work(title, `10.1/${title}`), authorships: [{ author: { display_name: 'S Verma', orcid: `https://orcid.org/${orcid}` }, institutions: [{ id }] }] });
    const ampri = 'https://openalex.org/I115635661';
    const p = await addPapers(assembleProfile(page), vi.fn<typeof fetch>().mockResolvedValueOnce(reply(805, [
      by('Theirs', '0000-0002-8121-8575', ampri), by('Namesake', '0000-0002-8121-8575', 'https://openalex.org/I1'), by('Colleague', '0000-0000-0000-0001', ampri),
    ])).mockResolvedValue(reply(805, [])));
    expect(p.publications.map(x => x.title)).toEqual(['Theirs']);
    expect(p._meta.papers_note).toMatch(/805 papers.*IRINS states 222/);
  });
  it('says so when the daily limit is reached', async () => {
    await expect(addPapers(assembleProfile(page), vi.fn<typeof fetch>().mockResolvedValue(reply(0, [], 429)))).rejects.toThrow(/tomorrow/);
  });
});
