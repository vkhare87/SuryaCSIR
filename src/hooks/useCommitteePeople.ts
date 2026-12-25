import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../utils/supabaseClient';
import { useData } from '../contexts/DataContext';
import { mapStaffRow } from '../utils/dataMapper';
import type { StaffMember } from '../types';

/**
 * The staff the caller may read, plus the people on the caller's committees.
 * Most roles read only their own staff row, so `staff` alone leaves the other
 * members nameless. The extra rows carry name, designation and division only.
 */
export function useCommitteePeople(): StaffMember[] {
  const { staff } = useData();
  const [people, setPeople] = useState<StaffMember[]>([]);

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    void supabase.rpc('committee_people').then(({ data, error }) => {
      if (error) console.error('Committee names did not load', error);
      if (!cancelled) setPeople((data ?? []).map(mapStaffRow));
    });
    return () => { cancelled = true; };
  }, []);

  return useMemo(() => {
    const known = new Set(staff.map((s) => s.ID));
    return [...staff, ...people.filter((p) => !known.has(p.ID))];
  }, [staff, people]);
}
