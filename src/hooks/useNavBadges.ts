import { useMemo } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { useHome } from '../contexts/HomeContext';
import { usePMS } from '../contexts/PMSContext';

/**
 * Computes lightweight urgency badge counts for sidebar navigation items
 * exclusively from already-loaded contexts (zero extra network requests).
 */
export function useNavBadges(): Record<string, number> {
  const { user } = useAuth();
  const { tickets } = useData();
  const { todo, todoReady } = useHome();
  const { notifications } = usePMS();

  return useMemo(() => {
    const counts: Record<string, number> = {};
    const userId = user?.id ?? '';

    if (todoReady && todo.length > 0) counts['/work'] = todo.length;

    const unreadPms = notifications.filter(n => !n.read).length;
    if (unreadPms > 0) counts['/pms'] = unreadPms;

    if (userId && tickets.length > 0) {
      const openMine = tickets.filter(
        t => (t.assigned_to === userId || t.submitted_by === userId)
          && (t.status === 'Open' || t.status === 'InProgress'),
      ).length;
      if (openMine > 0) counts['/helpdesk'] = openMine;
    }

    return counts;
  }, [user, todo, todoReady, notifications, tickets]);
}
