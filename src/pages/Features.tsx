import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card } from '../components/ui/Cards';
import { ALL_ROLES, FEATURE_LABELS, ROLE_LABELS, VERIFIED, type AccessPath } from '../constants/access';
import { FEATURE_GUIDE, FEATURE_SECTIONS } from '../constants/guide';
import { useAuth } from '../contexts/AuthContext';
import { useFeatureControls } from '../contexts/FeatureControlContext';
import { featureAccessible } from '../lib/access/featureControls';
import type { Role } from '../types';

const NO_GRANTS = new Set<string>();
const byDefault = (path: AccessPath, role: Role) => featureAccessible(path, role, [], NO_GRANTS);

export default function Features() {
  const { role } = useAuth();
  const { canAccess } = useFeatureControls();
  // People who wait for a role do not see which admin tools exist.
  const sections = FEATURE_SECTIONS.filter(s => s.id !== 'admin' || (role != null && VERIFIED.includes(role)));

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-[500] font-serif text-text">What SURYA can do</h1>
        <p className="text-sm text-text-muted mt-1 max-w-2xl">
          Every feature in simple words. Choose Open to go to a feature. If you cannot open one, the card shows who can.
        </p>
      </header>

      {sections.map(section => (
        <section key={section.id} aria-labelledby={`features-${section.id}`} className="space-y-3">
          <h2 id={`features-${section.id}`} className="text-lg font-[500] font-serif text-text">{section.label}</h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {section.features.map(({ path, icon: Icon }) => (
              <li key={path}>
                <Card className="h-full p-4 flex flex-col gap-2">
                  <h3 className="text-sm font-semibold text-text flex items-center gap-2">
                    <Icon size={16} className="text-terracotta shrink-0" aria-hidden="true" /> {FEATURE_LABELS[path]}
                  </h3>
                  <p className="text-sm text-text-muted flex-1">{FEATURE_GUIDE[path]}</p>
                  {canAccess(path) ? (
                    <Link
                      to={path}
                      aria-label={`Open ${FEATURE_LABELS[path]}`}
                      className="self-start inline-flex items-center gap-1 text-sm font-medium text-terracotta hover:underline"
                    >
                      Open <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  ) : role && byDefault(path, role) ? (
                    <p className="text-xs text-text-muted">Switched off by the administrator.</p>
                  ) : (
                    <p className="text-xs text-text-muted">
                      Who can open it: {ALL_ROLES.filter(r => byDefault(path, r)).map(r => ROLE_LABELS[r]).join(', ')}
                    </p>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
