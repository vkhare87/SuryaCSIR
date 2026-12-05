import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DoorOpen } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { fetchMyBookings, type Booking } from '../../../lib/desk/deskApi';

export function MyBookingsBlock() {
  const { user } = useAuth();
  const [rows, setRows] = useState<Booking[]>([]);

  useEffect(() => {
    if (user?.id) fetchMyBookings(user.id).then(setRows, () => setRows([]));
  }, [user?.id]);

  if (rows.length === 0) return null;
  return (
    <section aria-label="My bookings" className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
        <DoorOpen size={13} /> My bookings
      </h2>
      <ul className="space-y-1.5">
        {rows.map((b) => (
          <li key={b.id} className="flex items-baseline justify-between gap-2 text-xs">
            <Link to={b.link} className="text-text hover:underline truncate">{b.label}</Link>
            <span className="font-mono text-[11px] text-text-muted shrink-0">
              {new Date(b.starts_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}
              {b.status === 'PENDING' ? ' · pending' : ''}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
