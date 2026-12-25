import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { MfaEnrollmentCard } from '../components/auth/MfaEnrollmentCard';

// ponytail: /me is the person's own /staff/:id — StaffDetail shows the
// self-edit form and MfaEnrollmentCard when the row's user_id is the caller.
export default function MyProfile() {
  const { user } = useAuth();
  const { currentStaff, isLoading } = useData();
  const me = currentStaff && currentStaff.user_id === user?.id ? currentStaff : null;

  if (me) return <Navigate to={`/staff/${encodeURIComponent(me.ID)}`} replace />;
  if (isLoading) return <p className="text-sm text-text-muted">Loading…</p>;
  return (
    <div className="max-w-2xl mx-auto py-12 space-y-6">
      <div className="text-center">
        <p className="text-text">Your login is not linked to a staff record yet.</p>
        <p className="text-text-muted text-sm mt-1">Ask HR to link it. Then your research profile appears here.</p>
      </div>
      <MfaEnrollmentCard />
    </div>
  );
}
