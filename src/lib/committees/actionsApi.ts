import { supabase } from '../../utils/supabaseClient';

export interface ActionUpdateRow { id: string; author_user_id: string; note: string; created_at: string }

function sb() {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
}

export async function listActionUpdates(actionId: string): Promise<ActionUpdateRow[]> {
  const { data, error } = await sb().from('action_item_updates')
    .select('id, author_user_id, note, created_at').eq('action_id', actionId).order('created_at');
  if (error) throw error;
  return (data ?? []) as ActionUpdateRow[];
}

export async function addActionUpdate(actionId: string, note: string, markDone = false): Promise<void> {
  const { error } = await sb().rpc('action_item_update_add', { p_action_id: actionId, p_note: note, p_document_id: null, p_mark_done: markDone });
  if (error) throw error;
}

export async function verifyAction(actionId: string): Promise<void> {
  const { error } = await sb().rpc('action_item_verify', { p_action_id: actionId });
  if (error) throw error;
}
