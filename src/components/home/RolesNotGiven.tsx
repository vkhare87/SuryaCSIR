import { Link } from 'react-router-dom';
import { useHome } from '../../contexts/HomeContext';
import { ROLE_LABELS } from '../../constants/access';
import { Card } from '../ui/Cards';

/** The office roles whose work comes to MasterAdmin, because nobody covers them. */
export function RolesNotGiven() {
  const { roleCover } = useHome();
  if (!roleCover) return null;
  const open = roleCover.filter((r) => !r.covered);

  return (
    <Card className="p-5">
      <h2 className="font-serif text-lg font-[500] text-text">Roles not given</h2>
      {open.length === 0 ? (
        <p className="mt-2 text-sm text-text-muted">Every office role has a person.</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-text-muted">The work of these roles comes to you.</p>
          <ul className="mt-2 divide-y divide-border">
            {open.map(({ role, holders }) => (
              <li key={role} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm text-text">
                <span>{holders === 0 ? `Nobody is ${ROLE_LABELS[role]}` : `${ROLE_LABELS[role]} has not signed in yet`}</span>
                <Link to="/admin/access-requests?tab=users" className="inline-flex min-h-10 items-center font-semibold text-brand-blue hover:underline">
                  Give role<span className="sr-only">: {ROLE_LABELS[role]}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
