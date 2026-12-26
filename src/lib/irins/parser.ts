import type {
  IrinsCitations, IrinsMembership, IrinsProfile, IrinsPublication, UnreadPart,
} from './types';
import { PARSE_VERSION } from './types';

const toDoc = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const text = (el: ParentNode | null | undefined, selector: string) => clean(el?.querySelector(selector)?.textContent);
const texts = (el: ParentNode, selector: string) => [...el.querySelectorAll(selector)].map(e => clean(e.textContent));
const toInt = (v: unknown): number | undefined => {
  const n = parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) ? n : undefined;
};

/** Reads the reply of IRINS getgooglecitation. */
export function parseCitations(json: string): IrinsCitations {
  try {
    const g = JSON.parse(json)?.google_data;
    return g ? { total: toInt(g.all), h_index: toInt(g.h_all), i10: toInt(g.hi10_all) } : {};
  } catch {
    return {};
  }
}

function readPublications(root: ParentNode): IrinsPublication[] {
  return [...root.querySelectorAll('h2')].flatMap(h2 => {
    const title = clean(h2.textContent);
    const block = h2.closest('.row, .funny-boxes');
    if (!title || !block) return [];
    const yearLabel = [...block.querySelectorAll('strong')].find(s => /^Year/i.test(clean(s.textContent)));
    const doi = clean(block.textContent).match(/10\.\d{4,}\/[^\s"'<>]+/)?.[0] ?? '';
    return [{
      title,
      authors: text(block, '.author').split(';').map(clean).filter(Boolean),
      journal: clean(yearLabel?.previousSibling?.textContent).replace(/,$/, ''),
      year: clean(yearLabel?.nextSibling?.textContent).match(/(?:19|20)\d{2}/)?.[0] ?? '',
      doi,
      type: text(block, '.label'),
    }];
  });
}

/** Reads one get_publication fragment. */
export const parsePublications = (html: string) => readPublications(toDoc(html));

/** Entries of a section. IRINS repeats ids and shows the first few in a second box, so read the full list only. */
function entries(doc: Document, list: string, preview: string, item: string): Element[] {
  const box = doc.getElementById(list) ?? doc.getElementById(preview);
  return box ? [...box.querySelectorAll(`[id="${item}"]`)] : [];
}

const memberships = (els: Element[]): IrinsMembership[] => els.map(e => ({
  year: text(e, '.profile-post-numb'), name: text(e, 'h3'), role: text(e, 'p'),
}));

/** The Vidwan number of the page, or '' when this is not an IRINS or Vidwan profile. */
export function pageVidwanId(html: string): string {
  const doc = toDoc(html);
  return doc.querySelector<HTMLInputElement>('input#expert_id')?.getAttribute('value')?.trim()
    || text(doc, '.custom_vidwan_pill').match(/\d+/)?.[0]
    || clean(doc.body.textContent).match(/Vidwan-ID\s*:\s*(\d+)/)?.[1]
    || '';
}

const VIDWAN_PANES: Record<string, UnreadPart> = {
  research_project: 'projects', patents_pane: 'patents', membership_pane: 'committees', professional_pane: 'professional_bodies',
};

/**
 * Reads a page of vidwan.inflibnet.ac.in: the same person as on IRINS, in a different build.
 * ponytail: projects, patents and memberships are only reported as unread, because no saved
 * page with them was at hand. Read them here when there is one.
 */
function parseVidwanPage(doc: Document): Omit<IrinsProfile, '_meta'> {
  const cards = (selector: string) => [...doc.querySelectorAll(selector)];
  const known = (s: string) => s === 'N/A' ? '' : s;
  const stat = (source: RegExp, label: RegExp) => {
    const card = cards('.custom_sidebar_card').find(c => source.test(text(c, '.custom_sidebar_header')));
    const box = [...card?.querySelectorAll('.custom_stat_box') ?? []].find(b => label.test(text(b, '.stat_title')));
    return toInt(text(box, '.stat_num'));
  };
  const experience = cards('.custom_exp_card').map(e => ({
    period: text(e, '.custom_exp_duration'), role: text(e, '.custom_exp_post'),
    division: known(text(e, '.custom_exp_dept').replace(/^\|\s*/, '')), institution: known(text(e, '.custom_exp_org span')),
  }));
  const current = experience.find(e => /Present/i.test(e.period));

  return {
    name: text(doc, '.custom_hero_name'),
    designation: current?.role ?? '',
    division: current?.division ?? '',
    summary: '',
    academic_ids: {
      orcid: text(doc, '.custom_id_badge[href*="orcid.org"]'),
      scopus: text(doc, '.custom_id_badge[href*="scopus.com"]'),
      researcher_id: '', google_scholar: '',
    },
    expertise: [...new Set(texts(doc, '.adv_exp_chip'))],
    citations: { total: stat(/Scopus/i, /Citations/i), h_index: stat(/Scopus/i, /h-index/i), crossref: stat(/CrossRef/i, /Citations/i) },
    experience,
    qualifications: cards('.custom_edu_card')
      .map(e => ({ year: text(e, '.custom_edu_year'), degree: text(e, '.custom_edu_degree'), institution: known(text(e, '.custom_edu_org')) })),
    awards: cards('.custom_award_card')
      .map(e => ({ year: text(e, '.custom_award_year'), title: text(e, '.custom_award_name'), awarding_body: known(text(e, '.custom_award_from')) })),
    theses: cards('.theses_card').map(e => {
      const value = (label: RegExp) => text([...e.querySelectorAll('.theses_row')].find(r => label.test(text(r, '.theses_label'))), '.theses_value');
      return { title: text(e, '.theses_title'), scholar: value(/Scholar|Student|Researcher/i), year: value(/Year/i), institution: value(/University|Institut/i) };
    }),
    professional_bodies: [], committees: [], projects: [], patents: [],
    publications: cards('.custom_pub_card').map(e => ({
      title: text(e, '.custom_pub_title'),
      authors: text(e, '.custom_pub_authors').replace(/^Authors:/, '').split(';').map(clean).filter(Boolean),
      journal: text(e, '.custom_pub_journal a'),
      year: text(e, '.journal_detail').match(/Year:\s*(\d{4})/)?.[1] ?? '',
      doi: text(e, '.custom_doi_link'),
      type: text(e, '.custom_pub_type'),
      citations: toInt(text(e, '.pub_citation strong')),
    })),
    publication_total: toInt(text(doc, '#pub_header_total_count')),
    unread: Object.entries(VIDWAN_PANES)
      .filter(([id]) => doc.querySelector(`#${id} *`) && !doc.querySelector(`#${id} .no_data_card`))
      .map(([, part]) => part),
  };
}

/**
 * Reads a profile page. Sex and home address are on the page too; SURYA leaves
 * them out on purpose, because every signed-in person can open this record.
 */
export function parseProfilePage(html: string): Omit<IrinsProfile, '_meta'> {
  const doc = toDoc(html);
  if (doc.querySelector('.custom_hero_name')) return parseVidwanPage(doc);

  const experience = entries(doc, 'exp-ul', 'list_panel_experience', 'edit-experience-view').map(e => {
    const [division = '', institution = ''] = texts(e, 'p');
    return { period: text(e, 'span'), role: text(e, 'h2'), division, institution };
  });
  const current = experience.find(e => /Present/i.test(e.period));

  const counter = (selector: string) => toInt(text(doc.querySelector(selector)?.closest('.Cell-citation'), '.counter'));
  const publicationBox = doc.getElementById('publication_div');

  return {
    name: text(doc, 'h1'),
    designation: current?.role ?? '',
    division: current?.division ?? '',
    summary: text(doc, '#e_s_expertise'),
    academic_ids: {
      orcid: text(doc, '#i_orcid_id'),
      scopus: text(doc, '#i_scopus_id'),
      researcher_id: text(doc, '#i_isi_id'),
      google_scholar: text(doc, '#i_google_sid'),
    },
    expertise: text(doc, '#e_expertise').split(/[,;]/).map(clean).filter(Boolean),
    citations: {
      total: counter('.Cell-citation .fa-quote-left'),
      h_index: counter('.Cell-citation img[src*="h_index"]'),
      crossref: counter('.Cell-citation img[src*="crossref"]'),
    },
    experience,
    qualifications: entries(doc, 'qua-ul', 'list_panel_qualification', 'qualification-view')
      .map(e => ({ year: text(e, 'span'), degree: text(e, 'h2'), institution: text(e, 'p') })),
    awards: entries(doc, 'list-awards', 'four_awards', 'award-view')
      .map(e => ({ year: text(e, 'span'), title: text(e, 'h3'), awarding_body: text(e, 'p') })),
    theses: entries(doc, 'list-theses', 'three-theses', 'theses-view').map(e => {
      const scholar = text(e, 'p strong');
      return {
        year: text(e, 'span'), title: text(e, 'h4'),
        scholar: scholar.replace(/,$/, ''),
        institution: clean(text(e, 'p').replace(scholar, '')),
      };
    }),
    professional_bodies: memberships(entries(doc, 'list-pb', 'three-pb', 'pb-view')),
    committees: memberships(entries(doc, 'list-mc', 'three-mc', 'mc-view')),
    projects: entries(doc, 'list-rp', 'three-rp', 'rp-view').map(e => {
      const li = texts(e, 'li');
      return {
        title: text(e, 'h2'),
        funding_agency: clean(text(e, 'h5').replace(/^Funding Agency\s*:/i, '')),
        status: li.find(t => /^(Ongoing|Completed|Current)$/i.test(t)) ?? '',
        role: li.find(t => /\bPI\b|Investigator/i.test(t)) ?? '',
        budget: li.find(t => /^[1-9]\d*$/.test(t)) ?? '',
        duration: li.find(t => /^(?:19|20)\d{2}\s*-/.test(t)) ?? '',
      };
    }),
    patents: entries(doc, 'list-pt', 'three-pt', 'pt-view').map(e => {
      const li = texts(e, 'li');
      const [first = '', second = ''] = texts(e, 'h2, h5');
      return {
        title: first, inventors: second,
        number: clean(li.find(t => /^Patent No/i.test(t))?.replace(/^Patent No\.?/i, '')),
        status: li.find(t => /^(Granted|Filed|Pending|Published)$/i.test(t)) ?? '',
        filing_date: li.find(t => /^Filed\s+\d/i.test(t))?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? '',
      };
    }),
    publications: publicationBox ? readPublications(publicationBox) : [],
    publication_total: toInt(texts(doc, 'h2').map(t => t.match(/^Publications \((\d+)\)/)?.[1]).find(Boolean)),
  };
}

export function assembleProfile(pageHtml: string, publicationPagesHtml: string[] = [], citationsJson = '{}'): IrinsProfile {
  const page = parseProfilePage(pageHtml);
  const google = parseCitations(citationsJson);
  return {
    ...page,
    citations: { ...page.citations, ...google },
    publications: publicationPagesHtml.length ? publicationPagesHtml.flatMap(parsePublications) : page.publications,
    _meta: { parse_version: PARSE_VERSION, status: page.name ? 'ok' : 'parse_empty', synced_at: new Date().toISOString() },
  };
}
