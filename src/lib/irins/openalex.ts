import type { IrinsProfile, IrinsPublication } from './types';

const API = 'https://api.openalex.org/works';
const PER_PAGE = 100;
const AMPRI = 'https://openalex.org/I115635661';
const ORCID = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;

interface Work {
  title: string | null;
  doi: string | null;
  publication_year: number | null;
  type: string | null;
  cited_by_count: number | null;
  primary_location: { source: { display_name: string | null } | null } | null;
  authorships: { author: { display_name: string | null; orcid?: string | null }; institutions?: { id: string }[] }[] | null;
}

const toPublication = (w: Work): IrinsPublication => ({
  title: (w.title ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
  authors: (w.authorships ?? []).map(a => a.author.display_name ?? '').filter(Boolean),
  journal: w.primary_location?.source?.display_name ?? '',
  year: w.publication_year ? String(w.publication_year) : '',
  doi: (w.doi ?? '').replace(/^https?:\/\/(dx\.)?doi\.org\//, ''),
  type: w.type ?? '',
  citations: w.cited_by_count ?? undefined,
});

/** Joins two lists of papers. The same DOI or the same title is one paper; `fresh` wins. */
export function mergePapers(fresh: IrinsPublication[], old: IrinsPublication[]): IrinsPublication[] {
  const title = (p: IrinsPublication) => p.title.toLowerCase().replace(/[^a-z0-9]/g, '');
  const seen = new Set<string>();
  return [...fresh, ...old].filter(p => {
    const keys = [title(p), p.doi.toLowerCase()].filter(Boolean);
    const isNew = keys.length > 0 && !keys.some(k => seen.has(k));
    keys.forEach(k => seen.add(k));
    return isNew;
  }).sort((a, b) => b.year.localeCompare(a.year));
}

/**
 * Adds the person's papers from OpenAlex, found by ORCID iD.
 * OpenAlex sometimes mixes two people with one name. When it has many more
 * papers than IRINS states, only the papers this person wrote at AMPRI are kept,
 * and the note says so.
 */
export async function addPapers(profile: IrinsProfile, fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<IrinsProfile> {
  const done = (papers: IrinsPublication[], note?: string): IrinsProfile => ({
    ...profile,
    publications: mergePapers(papers, profile.publications),
    _meta: { ...profile._meta, papers_at: new Date().toISOString(), papers_note: note },
  });
  const orcid = profile.academic_ids.orcid;
  if (!ORCID.test(orcid)) return done([], 'No ORCID number on the IRINS page, so the full paper list could not be found.');

  const works: Work[] = [];
  let count = 1;
  for (let page = 1; works.length < count; page++) {
    const res = await fetchImpl(`${API}?${new URLSearchParams({
      filter: `authorships.author.orcid:${orcid}`, per_page: String(PER_PAGE), page: String(page),
      select: 'title,doi,publication_year,type,cited_by_count,primary_location,authorships',
    })}`).catch(() => { throw new Error('OpenAlex could not be reached. Check the internet connection.'); });
    if (res.status === 429) throw new Error('OpenAlex allows no more questions today. Try again tomorrow.');
    if (!res.ok) throw new Error(`OpenAlex did not answer (${res.status}). Try again later.`);
    const body = await res.json() as { meta: { count: number }; results: Work[] };
    count = body.meta.count;
    if (body.results.length === 0) break;
    works.push(...body.results);
  }
  const papers = (list: Work[]) => list.map(toPublication).filter(p => p.title);
  const stated = profile.publication_total ?? profile.publications.length;
  if (count <= stated * 1.5 + 10) return done(papers(works));
  const atAmpri = papers(works.filter(w => w.authorships?.some(a =>
    a.author.orcid?.endsWith(orcid) && a.institutions?.some(i => i.id === AMPRI))));
  return done(atAmpri, `OpenAlex has ${count} papers under this ORCID number, but IRINS states ${stated}. It may mix two people, so only the ${atAmpri.length} written at AMPRI were added.`);
}
