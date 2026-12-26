import { useEffect, useState } from 'react';
import type { StaffMember } from '../../types';
import { supabase } from '../../utils/supabaseClient';

/**
 * A person's pay level at entry. Row security gives it to MasterAdmin only; '' when none is on record.
 * Takes the record, not the id, so that a data refresh after an edit reads the level again.
 */
export function useEntryLevel(member: StaffMember | null | undefined, enabled: boolean): string {
  const [found, setFound] = useState({ id: '', level: '' });
  useEffect(() => {
    if (!supabase || !member || !enabled) return;
    let live = true;
    void supabase.from('staff_entry_level').select('level').eq('staff_id', member.ID).maybeSingle().then(({ data, error }) => {
      if (error) console.error('[staff] entry level', error);
      if (live) setFound({ id: member.ID, level: data?.level ?? '' });
    });
    return () => { live = false; };
  }, [member, enabled]);
  if (!enabled || !member) return '';
  // member.Level has a value only on a database that does not have 20261226000008 yet.
  return (found.id === member.ID && found.level) || member.Level;
}
