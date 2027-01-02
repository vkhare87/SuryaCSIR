import clsx from 'clsx';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { ROLE_LABELS } from '../../constants/access';
import { ROLE_ROUTES } from '../../constants/roleRoutes';
import type { Role } from '../../types';

const CHOICES: { role: Role; label: string }[] = [
  { role: 'HRAdmin', label: ROLE_LABELS.HRAdmin },
  { role: 'SystemAdmin', label: ROLE_LABELS.SystemAdmin },
  { role: 'MasterAdmin', label: 'Everything' },
];

/** Lets a MasterAdmin use the shorter menu and home page of HR Admin or IT Admin. */
export function WorkAs() {
  const { roles, activeRole, setActiveRole } = useAuth();
  const navigate = useNavigate();
  if (!roles.includes('MasterAdmin')) return null;

  return (
    <div role="group" aria-labelledby="work-as" className="flex flex-wrap items-center gap-2">
      <h2 id="work-as" className="text-sm font-semibold text-text-muted mr-1">Work as</h2>
      {CHOICES.map(({ role, label }) => (
        <button
          key={role}
          type="button"
          aria-pressed={role === activeRole}
          onClick={() => {
            void setActiveRole(role);
            navigate(ROLE_ROUTES[role]);
          }}
          className={clsx(
            'min-h-10 px-4 rounded-lg border text-sm font-semibold transition-colors',
            role === activeRole
              ? 'bg-terracotta border-terracotta text-ivory'
              : 'bg-surface border-border text-text hover:bg-surface-hover',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
