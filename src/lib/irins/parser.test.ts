import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCitations, parsePublications, parseProfilePage, assembleProfile, pageVidwanId } from './parser';

const fx = (f: string) => readFileSync(join(process.cwd(), 'scripts/irins/__fixtures__', f), 'utf8');

describe('parseCitations', () => {
  it('extracts metrics from getgooglecitation JSON', () => {
    const c = parseCitations(fx('citations-625115.json'));
    expect(c.h_index).toBe(64);
    expect(c.i10).toBe(130);
    expect(c.total).toBeGreaterThan(10000);
  });

  it('returns empty object for malformed JSON', () => {
    expect(parseCitations('not json')).toEqual({});
  });
});

describe('parsePublications', () => {
  it('parses 10 publications from a page fragment', () => {
    const pubs = parsePublications(fx('publications-625115-page0.html'));
    expect(pubs.length).toBe(10);
    expect(pubs[0].title.length).toBeGreaterThan(10);
    expect(pubs.every((p) => /^\d{4}$/.test(p.year))).toBe(true);
    expect(pubs[0]).toMatchObject({ journal: 'Journal of Materials Chemistry A', year: '2026', type: 'Review', doi: '10.1039/d5ta08656f' });
  });

  it('returns [] for an empty page', () => {
    expect(parsePublications(fx('publications-empty.html'))).toEqual([]);
  });
});

describe('parseProfilePage', () => {
  it('parses identity + IDs + sections from 625115', () => {
    const p = parseProfilePage(fx('profile-625115.html'));
    expect(p.name?.toLowerCase()).toContain('karthikeyan');
    expect(p.academic_ids?.orcid).toMatch(/\d{4}-\d{4}/);
    expect((p.awards ?? []).length).toBeGreaterThanOrEqual(5);
    expect((p.projects ?? []).length).toBeGreaterThanOrEqual(5);
    expect((p.patents ?? []).length).toBeGreaterThanOrEqual(3);
    expect((p.qualifications ?? []).length).toBeGreaterThanOrEqual(3);
    expect((p.awards ?? []).some((a) => /^\d{4}$/.test(a.year))).toBe(true);
  });

  it('parses identity from 625235 (different template)', () => {
    const p = parseProfilePage(fx('profile-625235.html'));
    expect(p.name?.toLowerCase()).toContain('sarika');
    expect((p.awards ?? []).length).toBeGreaterThanOrEqual(5);
  });

  it('reads each part of an entry, and leaves out sex and home address', () => {
    const p = parseProfilePage(fx('profile-625235.html'));
    expect(p.designation).toBe('Scientist F');
    expect(p.division).toBe('Functional Materials and Composites Division (FMCD)');
    expect(p.citations).toEqual({ total: 1708, h_index: 25, crossref: 1488 });
    expect(p.publication_total).toBe(222);
    expect(p.awards[0]).toEqual({ year: '2024', title: 'Women Achievement Award-2024', awarding_body: 'Dainik Bhaskar, Bhopal' });
    expect(p.theses).toEqual([expect.objectContaining({ year: '2025', scholar: 'Naved Siraj', institution: 'AcSIR-AMPRI' })]);
    expect(p.committees).toContainEqual({ year: '2022', name: 'IP COMMITTEE', role: 'CONVENOR' });
    expect(p.professional_bodies[0]).toEqual({ year: '2024', name: 'Scientific Reports, Nature', role: 'Editor' });
    expect(p.projects[0]).toMatchObject({ funding_agency: 'DST TDP', status: 'Ongoing', role: 'CO-PI', budget: '9919600', duration: '2025 - 2028' });
    expect(p.patents[0]).toMatchObject({ status: 'Granted', filing_date: '2019-08-20' });
    expect(p.patents[0].title).toMatch(/Preparation Thereof$/);
    expect(JSON.stringify(p)).not.toMatch(/Female|462026/);
    const k = parseProfilePage(fx('profile-625115.html'));
    expect(k.patents[0].number).toBe('WO2015065164, KR1020150051909, EP3067394');
    expect(k.projects.at(-1)).toMatchObject({ budget: '800000', duration: '2024 - Continue' });
  });

  it('finds whose page it is', () => {
    expect(pageVidwanId(fx('profile-625115.html'))).toBe('625115');
    expect(pageVidwanId('<html><body>hello</body></html>')).toBe('');
  });

  it('reads the page of the Vidwan site, which has a different build', () => {
    const html = fx('vidwan-page.html');
    const p = parseProfilePage(html);
    expect(pageVidwanId(html)).toBe('284418');
    expect(p).toMatchObject({
      name: 'Dr Archana Singh', designation: 'Scientist F', division: 'Innovative Materials and Processes Division (IMPD)',
      academic_ids: { orcid: '0000-0002-0203-084X', scopus: '57224176318' }, expertise: ['Multidisciplinary Chemistry'],
      citations: { total: 3420, h_index: 36, crossref: 5267 }, publication_total: 156,
      awards: [{ year: '2013', title: 'INSPIRE Faculty Award', awarding_body: 'Ministry of Science and Technology, India' }],
      qualifications: [{ year: '2013', degree: 'Doctor of Philosophy', institution: 'Monash University' }, { year: '2003', institution: '' }],
      theses: [{ title: 'Water Oxidation Catalysis', year: '2013', institution: 'Monash University' }],
      publications: [{ title: 'Phase transition of carbides', journal: 'Open Physics', year: '2009', type: 'Journal Article', doi: '10.2478/s11534-008-0117-y', citations: 5, authors: ['Singh, A.', 'Aynyas, M.', 'Sanyal, S.P.'] }],
    });
    expect(p.experience[0]).toEqual({ period: 'May 2023 – Present', role: 'Scientist F', division: 'Innovative Materials and Processes Division (IMPD)', institution: 'CSIR-Advanced Materials and Processes Research Institute (CSIR-AMPRI)' });
    expect(p.unread).toEqual(['patents']);
    expect(JSON.stringify(p)).not.toMatch(/Female/);
  });

  it('missing-name page yields empty name (caller treats as parse_empty)', () => {
    const p = parseProfilePage('<html><body><div>nothing</div></body></html>');
    expect(p.name ?? '').toBe('');
  });
});

describe('assembleProfile', () => {
  it('merges page + publications + citations into IrinsProfile', () => {
    const p = assembleProfile(
      fx('profile-625115.html'),
      [fx('publications-625115-page0.html')],
      fx('citations-625115.json'),
    );
    expect(p.name?.toLowerCase()).toContain('karthikeyan');
    expect(p.publications.length).toBe(10);
    expect(p.citations.h_index).toBe(64);
    expect(p._meta.status).toBe('ok');
    expect(p._meta.parse_version).toBe(2);
  });

  it('flags parse_empty when name missing', () => {
    const p = assembleProfile('<html></html>', [], '{}');
    expect(p._meta.status).toBe('parse_empty');
  });
});
