import { useEffect, useRef } from 'react';
import clsx from 'clsx';
import { ArrowLeft, Check } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card } from '../components/ui/Cards';
import { SuryaMark } from '../components/ui/SuryaMark';
import { ACCESS_MAP, FEATURE_LABELS, ROLE_LABELS } from '../constants/access';
import { FEATURE_GUIDE, FEATURE_SECTIONS, ROLE_GUIDE } from '../constants/guide';
import { usePageTitle } from '../hooks/usePageTitle';
import type { Role } from '../types';

type GuideRole = keyof typeof ROLE_GUIDE;

const ROLES = Object.keys(ROLE_GUIDE) as GuideRole[];
// The guide is public, so it does not list the admin pages.
const SECTIONS = FEATURE_SECTIONS.filter(s => s.id !== 'admin');

const roleName = (role: GuideRole) => (role === 'Guest' ? 'No role yet' : ROLE_LABELS[role]);

export default function RoleGuide() {
  const [params] = useSearchParams();
  const role = ROLES.find(r => r === params.get('role')) ?? 'Scientist';
  const { summary, jobs } = ROLE_GUIDE[role];
  const answer = useRef<HTMLDivElement>(null);
  const chosen = params.has('role');
  usePageTitle('Role guide');

  // On a phone the answer sits below the role buttons, out of sight.
  useEffect(() => {
    if (chosen) answer.current?.scrollIntoView?.({ block: 'nearest' });
  }, [chosen, role]);

  return (
    <main className="min-h-screen bg-background">
      <div className="max-w-5xl mx-auto px-4 py-8 sm:px-6 lg:py-12 space-y-8">
        <Link to="/login" className="inline-flex items-center gap-1.5 text-sm text-terracotta hover:underline">
          <ArrowLeft size={16} aria-hidden="true" /> Back to sign in
        </Link>

        <header className="flex items-start gap-4">
          <SuryaMark alt="" className="h-14 w-14 rounded-xl p-1" />
          <div>
            <h1 className="text-2xl sm:text-3xl font-[500] font-serif text-text">What can I do in SURYA?</h1>
            <p className="text-text-muted mt-1">
              Choose your role. Your administrator gives you the role. You can have more than one.
            </p>
          </div>
        </header>

        <div className="grid gap-6 lg:grid-cols-[14rem_1fr] lg:items-start">
          <nav aria-label="Roles" className="flex flex-wrap gap-2 lg:flex-col">
            {ROLES.map(r => (
              <Link
                key={r}
                to={{ search: `?role=${r}` }}
                aria-current={r === role ? 'page' : undefined}
                className={clsx(
                  'px-3 py-2 rounded-lg border text-sm font-medium transition-colors',
                  r === role
                    ? 'bg-terracotta border-terracotta text-ivory'
                    : 'bg-surface border-border text-text hover:bg-surface-hover',
                )}
              >
                {roleName(r)}
              </Link>
            ))}
          </nav>

          <div className="space-y-6 min-w-0">
            <div ref={answer}><Card className="p-6 space-y-4">
              <div>
                <h2 className="text-xl font-[500] font-serif text-text">{roleName(role)}</h2>
                <p className="text-text mt-1">{summary}</p>
              </div>
              {jobs && (
                <ul className="space-y-2">
                  {jobs.map(job => (
                    <li key={job} className="flex items-start gap-2 text-sm text-text">
                      <Check size={16} className="text-archive-green mt-0.5 shrink-0" aria-hidden="true" />
                      {job}
                    </li>
                  ))}
                </ul>
              )}
            </Card></div>

            {jobs && (
              <Card className="p-6 space-y-5">
                <h2 className="text-lg font-[500] font-serif text-text">Pages you can open</h2>
                {SECTIONS.map(section => {
                  const open = section.features.filter(f => (ACCESS_MAP[f.path] as Role[]).includes(role));
                  if (open.length === 0) return null;
                  return (
                    <section key={section.id} className="space-y-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">{section.label}</h3>
                      <dl className="divide-y divide-border">
                        {open.map(({ path }) => (
                          <div key={path} className="py-2 sm:flex sm:gap-4">
                            <dt className="text-sm font-medium text-text sm:w-48 sm:shrink-0">{FEATURE_LABELS[path]}</dt>
                            <dd className="text-sm text-text-muted">{FEATURE_GUIDE[path]}</dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                  );
                })}
              </Card>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
