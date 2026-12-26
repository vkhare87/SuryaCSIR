import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { Card, Badge } from './ui/Cards';
import { KpiTile } from './viz/KpiTile';
import { InsightsStrip } from './viz/InsightsStrip';
import { irinsUrl, unreadNote } from '../lib/irins/api';
import type { IrinsMembership, IrinsProfile } from '../lib/irins/types';
import { formatMetric } from '../lib/metrics/api';
import { formatDate } from '../utils/dateUtils';

const FIRST = 5;

/** One section. Shows the first few entries; the rest open on demand. Nothing at all when empty. */
function Section<T>({ title, items, first = FIRST, render }: { title: string; items: T[]; first?: number; render: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  return (
    <Card className="p-0 overflow-hidden">
      <h3 className="px-5 py-3 border-b border-border text-base font-[500] text-text font-serif">{title} <span className="font-mono text-sm text-text-muted">{items.length}</span></h3>
      <ul className="divide-y divide-border">
        {(all ? items : items.slice(0, first)).map((item, i) => <li key={i} className="px-5 py-3 text-sm">{render(item)}</li>)}
      </ul>
      {items.length > first && (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="w-full px-5 py-3 border-t border-border text-sm text-terracotta hover:bg-surface-hover">
          {all ? 'Show less' : `Show all ${items.length}`}
        </button>
      )}
    </Card>
  );
}

function Entry({ when, title, children }: { when: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:gap-4">
      <span className="font-mono tabular-nums text-xs text-text-muted sm:w-28 shrink-0 sm:pt-0.5">{when}</span>
      <div className="min-w-0 break-words">
        <p className="text-text">{title}</p>
        {children && <div className="text-xs text-text-muted mt-0.5">{children}</div>}
      </div>
    </div>
  );
}

const joined = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');
const membership = (m: IrinsMembership) => <Entry when={m.year} title={m.name}>{m.role}</Entry>;

export default function ScientistProfile({ profile, error, vidwanId, canSync }: {
  /** undefined while loading, null when no page was added yet */
  profile: IrinsProfile | null | undefined;
  error: string;
  vidwanId: string;
  canSync: boolean;
}) {
  const [search, setSearch] = useState('');
  const papers = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return (profile?.publications ?? []).filter(p => {
      const hay = `${p.title} ${p.journal} ${p.year} ${p.authors.join(' ')}`.toLowerCase();
      return words.every(w => hay.includes(w));
    });
  }, [profile, search]);

  const irinsLink = <a href={irinsUrl(vidwanId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-terracotta hover:underline">Open the IRINS page <ExternalLink size={12} /></a>;

  if (error) return <p className="text-sm text-badge-danger-fg">{error}</p>;
  if (profile === undefined) return <p className="text-sm text-text-muted">Loading the research profile…</p>;
  if (profile === null) {
    return (
      <Card className="space-y-2 text-sm text-text-muted">
        <p>The IRINS profile of this person is not in SURYA yet.</p>
        <p>{irinsLink}{canSync && <> · <Link to="/irins-sync" className="text-terracotta hover:underline">Add it on IRINS Sync</Link></>}</p>
      </Card>
    );
  }

  const ids = [
    { label: 'ORCID', value: profile.academic_ids.orcid, href: 'https://orcid.org/' },
    { label: 'Scopus', value: profile.academic_ids.scopus, href: 'https://www.scopus.com/authid/detail.uri?authorId=' },
    { label: 'Google Scholar', value: profile.academic_ids.google_scholar, href: 'https://scholar.google.com/citations?user=' },
    { label: 'Researcher ID', value: profile.academic_ids.researcher_id, href: 'https://www.webofscience.com/wos/author/record/' },
  ].filter(i => i.value);

  return (
    <div className="space-y-4">
      <InsightsStrip cols={5}>
        <KpiTile label="Papers" value={profile.publication_total ?? profile.publications.length} />
        <KpiTile label="Citations" value={profile.citations.total?.toLocaleString('en-IN') ?? '—'} />
        <KpiTile label="h-index" value={profile.citations.h_index ?? '—'} />
        <KpiTile label="Patents" value={profile.patents.length} />
        <KpiTile label="PhD guided" value={profile.theses.length} />
      </InsightsStrip>

      <Card className="space-y-3 text-sm">
        <h3 className="text-base font-[500] text-text font-serif">Research area</h3>
        {profile.expertise.length > 0 && <div className="flex flex-wrap gap-1.5">{profile.expertise.map(e => <Badge key={e} variant="neutral">{e}</Badge>)}</div>}
        {profile.summary && <p className="text-text">{profile.summary}</p>}
        {ids.length > 0 && (
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
            {ids.map(i => (
              <div key={i.label} className="flex gap-1.5">
                <dt className="text-text-muted">{i.label}</dt>
                <dd><a href={`${i.href}${encodeURIComponent(i.value)}`} target="_blank" rel="noreferrer" className="font-mono text-terracotta hover:underline">{i.value}</a></dd>
              </div>
            ))}
          </dl>
        )}
        <p className="text-xs text-text-muted">
          From IRINS on {formatDate(new Date(profile._meta.synced_at))}
          {profile._meta.papers_at && !profile._meta.papers_note && `, papers from OpenAlex on ${formatDate(new Date(profile._meta.papers_at))}`}. {irinsLink}
        </p>
        {canSync && !!profile.unread?.length && <p className="text-xs text-text-muted">{unreadNote(profile.unread)}</p>}
        {profile._meta.papers_note && canSync && <p className="text-xs text-text-muted">{profile._meta.papers_note}</p>}
      </Card>

      <Section title="Posts held" items={profile.experience} render={e => <Entry when={e.period} title={e.role}>{joined(e.division, e.institution)}</Entry>} />
      <Section title="Education" items={profile.qualifications} render={q => <Entry when={q.year} title={q.degree}>{q.institution}</Entry>} />

      {profile.publications.length > FIRST && (
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search papers by title, journal, author or year…" aria-label="Search papers"
          className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text focus:outline-none focus:ring-2 focus:ring-terracotta/40" />
      )}
      {(profile.publication_total ?? 0) > profile.publications.length && (
        <p className="text-xs text-text-muted">IRINS counts {profile.publication_total} papers. The list below has the {profile.publications.length} that SURYA could find.</p>
      )}
      {search && papers.length === 0 && <p className="text-sm text-text-muted">No paper matches "{search}".</p>}
      <Section title="Papers" items={papers} first={10} render={p => (
        <Entry when={p.year} title={p.doi
          ? <a href={`https://doi.org/${encodeURI(p.doi)}`} target="_blank" rel="noreferrer" className="hover:text-terracotta hover:underline">{p.title}</a>
          : p.title}>
          {joined(p.journal, p.type && p.type.replace(/-/g, ' '), p.citations ? `cited by ${p.citations}` : '')}
          {p.authors.length > 0 && <div>{p.authors.slice(0, 8).join(', ')}{p.authors.length > 8 ? ` and ${p.authors.length - 8} more` : ''}</div>}
        </Entry>
      )} />

      <Section title="Projects" items={profile.projects} render={p => (
        <Entry when={p.duration} title={p.title}>{joined(p.role, p.funding_agency, p.status, p.budget && formatMetric(Number(p.budget), 'inr'))}</Entry>
      )} />
      <Section title="Patents" items={profile.patents} render={p => (
        <Entry when={p.filing_date.slice(0, 4)} title={p.title}>{joined(p.status, p.number, p.inventors)}</Entry>
      )} />
      <Section title="PhD theses guided" items={profile.theses} render={t => <Entry when={t.year} title={t.title}>{joined(t.scholar, t.institution)}</Entry>} />
      <Section title="Awards" items={profile.awards} render={a => <Entry when={a.year} title={a.title}>{a.awarding_body}</Entry>} />
      <Section title="Professional bodies" items={profile.professional_bodies} render={membership} />
      <Section title="Committees" items={profile.committees} render={membership} />
    </div>
  );
}
