import { useEffect, useState } from 'react';
import { fetchAll } from '../data/fetchAll';
import { friendlyError } from '../errors';
import { normalizePersonName } from '../../utils/analytics';
import { supabase } from '../../utils/supabaseClient';
import type { StaffMember } from '../../types';
import { addPapers, mergePapers } from './openalex';
import { assembleProfile, pageVidwanId } from './parser';
import type { IrinsProfile, IrinsRow, UnreadPart } from './types';

export interface SyncResult { name: string; ok: boolean; message: string }
export interface SyncLogEntry {
  id: number; started_at: string; status: 'running' | 'success' | 'partial' | 'failed';
  total_scientists: number; succeeded: number; failed: number;
}

export const hasVidwanId = (s: Pick<StaffMember, 'VidwanID'>) => /^\d+$/.test(s.VidwanID ?? '');
export const irinsUrl = (vidwanId: string) => `https://ampri.irins.org/profile/${vidwanId}`;

const db = () => {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
};

export async function loadIrins(): Promise<{ rows: IrinsRow[]; logs: SyncLogEntry[] }> {
  const [rows, logs] = await Promise.all([
    fetchAll(db().from('irins_profiles').select('*').order('vidwan_id')),
    db().from('irins_sync_log').select('id, started_at, status, total_scientists, succeeded, failed')
      .order('started_at', { ascending: false }).limit(5),
  ]);
  if (rows.error) throw rows.error;
  if (logs.error) throw logs.error;
  return { rows: rows.data as IrinsRow[], logs: logs.data as SyncLogEntry[] };
}

async function save(vidwanId: string, profile: IrinsProfile) {
  const { error } = await db().from('irins_profiles')
    .upsert({ vidwan_id: vidwanId, profile_data: profile, synced_at: profile._meta.synced_at });
  if (error) throw error;
}

async function log(startedAt: string, results: SyncResult[]) {
  const succeeded = results.filter(r => r.ok).length;
  const { error } = await db().from('irins_sync_log').insert({
    triggered_by: 'manual', started_at: startedAt, completed_at: new Date().toISOString(),
    status: succeeded === results.length ? 'success' : succeeded ? 'partial' : 'failed',
    total_scientists: results.length, succeeded, failed: results.length - succeeded,
    error_details: results.filter(r => !r.ok),
  });
  if (error) console.error('[irins] log failed', error);
}

/** Guards against a wrong Vidwan number in the staff list: the two names must share one word. */
export function sharesName(a: string, b: string): boolean {
  const words = (n: string) => normalizePersonName(n).split(' ').filter(w => w.length > 2);
  return words(a).some(w => words(b).includes(w));
}

/** Checks one saved page. Returns who it belongs to and the profile, or throws in plain words. */
export function readSavedPage(html: string, staff: StaffMember[]): { member: StaffMember; profile: IrinsProfile } {
  if (/^(From|MIME-Version|Snapshot-Content-Location):/im.test(html.slice(0, 500))) {
    throw new Error('This is a single-file page. Save it again as "Webpage, Complete".');
  }
  if (/<title>\s*Just a moment/i.test(html)) throw new Error('This is the robot check, not the profile. Open the page, wait until the profile shows, then save.');
  const vidwanId = pageVidwanId(html);
  const profile = assembleProfile(html);
  if (!vidwanId || profile._meta.status !== 'ok') throw new Error('This is not an IRINS or Vidwan profile page.');
  const member = staff.find(s => s.VidwanID === vidwanId);
  if (!member) throw new Error(`${profile.name}: no staff member has Vidwan number ${vidwanId}.`);
  if (!sharesName(profile.name, member.Name)) {
    throw new Error(`Vidwan number ${vidwanId} is ${profile.name} on IRINS, but ${member.Name} in SURYA. Correct the number in the staff record first.`);
  }
  return { member, profile };
}

async function withPapers(vidwanId: string, profile: IrinsProfile): Promise<string> {
  let next = profile;
  let problem = '';
  try { next = await addPapers(profile); } catch (e) { problem = friendlyError(e); }
  await save(vidwanId, next);
  return `${next.publications.length} papers. ${problem || next._meta.papers_note || ''}`.trim();
}

const PART_LABEL: Record<UnreadPart, string> = {
  projects: 'projects', patents: 'patents', committees: 'committees', professional_bodies: 'professional bodies',
};
/** What a Vidwan page has but SURYA could not read, and what to do. '' when all was read. */
export const unreadNote = (parts: UnreadPart[] = []) => parts.length
  ? `Not read from the Vidwan page: ${parts.map(p => PART_LABEL[p]).join(', ')}. To get them, click "View older version" on that page, save the page that opens, and add it here.`
  : '';

/** Reads saved IRINS pages, adds papers, and stores each profile. A failed file changes nothing. */
export async function importPages(files: File[], staff: StaffMember[], rows: IrinsRow[], onStep: (done: number) => void): Promise<SyncResult[]> {
  const startedAt = new Date().toISOString();
  const results: SyncResult[] = [];
  for (const file of files) {
    let name = file.name;
    try {
      const { member, profile } = readSavedPage(await file.text(), staff);
      name = member.Name;
      const old = rows.find(r => r.vidwan_id === member.VidwanID)?.profile_data;
      if (old) {
        profile.publications = mergePapers(profile.publications, old.publications);
        // A part this page could not give keeps what an earlier page gave.
        Object.assign(profile, Object.fromEntries((profile.unread ?? []).map(part => [part, old[part]])));
        profile.unread = profile.unread?.filter(part => old[part].length === 0);
      }
      results.push({ name, ok: true, message: `Profile saved, ${await withPapers(member.VidwanID, profile)} ${unreadNote(profile.unread)}`.trim() });
    } catch (e) { results.push({ name, ok: false, message: friendlyError(e) }); }
    onStep(results.length);
  }
  await log(startedAt, results);
  return results;
}

/** Asks OpenAlex for new papers of every stored profile. Needs no saved page. */
export async function refreshPapers(staff: StaffMember[], rows: IrinsRow[], onStep: (done: number) => void): Promise<SyncResult[]> {
  const startedAt = new Date().toISOString();
  const results: SyncResult[] = [];
  for (const row of rows) {
    const name = staff.find(s => s.VidwanID === row.vidwan_id)?.Name ?? row.profile_data.name;
    try {
      const next = await addPapers(row.profile_data);
      await save(row.vidwan_id, next);
      results.push({ name, ok: true, message: `${next.publications.length - row.profile_data.publications.length} new papers. ${next._meta.papers_note ?? ''}`.trim() });
    } catch (e) { results.push({ name, ok: false, message: friendlyError(e) }); }
    onStep(results.length);
  }
  await log(startedAt, results);
  return results;
}

/** One stored profile. `undefined` while loading, `null` when there is none. */
export function useIrinsProfile(vidwanId: string | undefined): { profile: IrinsProfile | null | undefined; error: string } {
  const [state, setState] = useState<{ id?: string; profile: IrinsProfile | null; error: string }>({ profile: null, error: '' });
  const id = vidwanId && hasVidwanId({ VidwanID: vidwanId }) ? vidwanId : undefined;
  useEffect(() => {
    if (!id) return;
    let live = true;
    void (async () => {
      try {
        const { data, error } = await db().from('irins_profiles').select('profile_data').eq('vidwan_id', id).maybeSingle();
        if (error) throw error;
        if (live) setState({ id, profile: (data?.profile_data as IrinsProfile | undefined) ?? null, error: '' });
      } catch (e) { if (live) setState({ id, profile: null, error: friendlyError(e) }); }
    })();
    return () => { live = false; };
  }, [id]);
  if (!id) return { profile: null, error: '' };
  return state.id === id ? state : { profile: undefined, error: '' };
}
