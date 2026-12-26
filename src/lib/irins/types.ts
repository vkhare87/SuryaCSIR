export interface IrinsCitations {
  total?: number;
  h_index?: number;
  crossref?: number;
  i10?: number;
}

export interface IrinsExperience { period: string; role: string; division: string; institution: string }
export interface IrinsQualification { year: string; degree: string; institution: string }
export interface IrinsAward { year: string; title: string; awarding_body: string }
export interface IrinsThesis { title: string; scholar: string; year: string; institution: string }
/** A membership of a professional body or a committee. */
export interface IrinsMembership { year: string; name: string; role: string }
export interface IrinsPatent { title: string; inventors: string; number: string; status: string; filing_date: string }
export interface IrinsPublication { title: string; authors: string[]; journal: string; year: string; doi: string; type: string; citations?: number }
export interface IrinsProject { title: string; funding_agency: string; status: string; role: string; budget: string; duration: string }

export type UnreadPart = 'projects' | 'patents' | 'committees' | 'professional_bodies';

export interface IrinsProfile {
  name: string;
  designation: string;
  division: string;
  summary: string;
  academic_ids: { orcid: string; scopus: string; researcher_id: string; google_scholar: string };
  expertise: string[];
  citations: IrinsCitations;
  experience: IrinsExperience[];
  qualifications: IrinsQualification[];
  awards: IrinsAward[];
  theses: IrinsThesis[];
  professional_bodies: IrinsMembership[];
  committees: IrinsMembership[];
  projects: IrinsProject[];
  patents: IrinsPatent[];
  publications: IrinsPublication[];
  /** The number of papers IRINS states; the list above may be shorter or longer. */
  publication_total?: number;
  /** Parts that the saved page has, but that SURYA cannot read. */
  unread?: UnreadPart[];
  _meta: {
    parse_version: number;
    status: 'ok' | 'parse_empty';
    synced_at: string;
    /** Last time OpenAlex was asked for papers, and why they were not used if so. */
    papers_at?: string;
    papers_note?: string;
  };
}

/** A row of irins_profiles. */
export interface IrinsRow { vidwan_id: string; profile_data: IrinsProfile; synced_at: string }

export const PARSE_VERSION = 2;
