import { supabase } from '../../utils/supabaseClient';
import type { VacancyApplication } from '../../types';

// 7.3 EH2: one dossier per recruitment drive — posts and their sanctioned posts, stage log with orders,
// applications, and the selection meeting's committee seats and COI declarations. Each part is what the
// caller's RLS lets them read (COI declarations are visible to the member and the chair only).

export interface CaseFile {
  advt: { id: string; title: string; advt_no: string | null; drive_stage: string; status: string; selection_meeting_id: string | null };
  posts: { id: string; post_code: string | null; designation: string | null; no_of_positions: number | null; sanctioned_post_id: string | null; cadre_sl_no: number | null; schedule: string | null }[];
  sanctioned: { id: string; post_code: string; state: string; sanction_ref: string | null }[];
  cadre: { sl_no: number; post: string; sanctioned: number; filled: number; vacant: number; remarks: string | null }[];
  events: { at: string; from_stage: string | null; to_stage: string; document_id: string | null; note: string | null }[];
  applications: Record<string, number>;
  meeting: { id: string; title: string; meeting_date: string; committee_id: string } | null;
  seats: { staff_id: string; role: string }[];
  coi: { member_user_id: string; format: string; chair_decision: string | null }[];
}

function sb() {
  if (!supabase) throw new Error('Supabase client is not configured');
  return supabase;
}

async function rows<T>(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as T[];
}

export async function fetchCaseFile(advtId: string): Promise<CaseFile> {
  const [advt] = await rows<CaseFile['advt']>(sb().from('vacancy_advertisements')
    .select('id, title, advt_no, drive_stage, status, selection_meeting_id').eq('id', advtId));
  if (!advt) throw new Error('Advertisement not found');
  const [posts, events, apps] = await Promise.all([
    rows<CaseFile['posts'][number]>(sb().from('vacancy_posts')
      .select('id, post_code, designation, no_of_positions, sanctioned_post_id, cadre_sl_no, schedule').eq('advertisement_id', advtId)),
    rows<CaseFile['events'][number]>(sb().from('recruitment_events')
      .select('at, from_stage, to_stage, document_id, note').eq('advt_id', advtId).order('at')),
    rows<{ status: string }>(sb().from('vacancy_applications').select('status').eq('advertisement_id', advtId)),
  ]);
  const spIds = posts.map((p) => p.sanctioned_post_id).filter((x): x is string => !!x);
  const cadreIds = posts.map((p) => p.cadre_sl_no).filter((x): x is number => x !== null);
  const mid = advt.selection_meeting_id;
  const [sanctioned, cadre, meetings, coi] = await Promise.all([
    spIds.length ? rows<CaseFile['sanctioned'][number]>(sb().from('sanctioned_posts')
      .select('id, post_code, state, sanction_ref').in('id', spIds)) : Promise.resolve([]),
    cadreIds.length ? rows<CaseFile['cadre'][number]>(sb().from('cadre_strength')
      .select('sl_no, post, sanctioned, filled, vacant, remarks').in('sl_no', cadreIds)) : Promise.resolve([]),
    mid ? rows<NonNullable<CaseFile['meeting']>>(sb().from('meetings')
      .select('id, title, meeting_date, committee_id').eq('id', mid)) : Promise.resolve([]),
    mid ? rows<CaseFile['coi'][number]>(sb().from('coi_declarations')
      .select('member_user_id, format, chair_decision').eq('meeting_id', mid)) : Promise.resolve([]),
  ]);
  const meeting = meetings[0] ?? null;
  const seats = meeting ? await rows<CaseFile['seats'][number]>(sb().from('committee_members')
    .select('staff_id, role').eq('committee_id', meeting.committee_id)) : [];
  const applications: Record<string, number> = {};
  for (const a of apps) applications[a.status] = (applications[a.status] ?? 0) + 1;
  return { advt, posts, sanctioned, cadre, events, applications, meeting, seats, coi };
}

/** What the dossier is still missing, in plain words. Empty = complete. */
export function caseFileGaps(cf: CaseFile): string[] {
  const gaps: string[] = [];
  if (cf.posts.length === 0) gaps.push('No posts listed on this advertisement');
  const unlinked = cf.posts.filter((p) => !p.sanctioned_post_id && !p.cadre_sl_no).length;
  if (unlinked > 0) gaps.push(`${unlinked} post(s) not linked to a sanctioned post`);
  if (!cf.events.some((e) => e.document_id)) gaps.push('No order attached to any stage');
  if (!cf.meeting) gaps.push('No selection committee meeting linked');
  else if (cf.seats.length === 0) gaps.push('The selection committee has no seats recorded');
  return gaps;
}

/** HR links the drive to its selection committee meeting (vacancy_advertisements update policy: HR / admin). */
export async function linkSelectionMeeting(advtId: string, meetingId: string | null): Promise<void> {
  const { error } = await sb().from('vacancy_advertisements').update({ selection_meeting_id: meetingId }).eq('id', advtId);
  if (error) throw error;
}

export interface NewVacancy {
  advtNo: string; title: string; category: 'Permanent' | 'Project'; division: string;
  designation: string; positions: number; qualifications: string; closingDate: string; description: string;
}

/** Opens a drive: the advertisement and its first post. The advertisement number is unique in the database. */
export async function createVacancy(v: NewVacancy): Promise<string> {
  const id = crypto.randomUUID();
  const advtNo = v.advtNo.trim();
  const { error } = await sb().from('vacancy_advertisements').insert({
    id, advt_no: advtNo, title: v.title.trim(), staff_category: v.category, division_code: v.division || null,
    status: 'Open', closing_date: v.closingDate, description: v.description.trim(), issue_date: new Date().toLocaleDateString('en-CA'),
  });
  if (error) throw error;
  const { error: postError } = await sb().from('vacancy_posts').insert({
    id: crypto.randomUUID(), post_code: `${advtNo}-1`, advertisement_id: id, designation: v.designation.trim(), no_of_positions: v.positions,
    qualifications: v.qualifications.trim(), status: 'Open',
  });
  if (postError) {
    await sb().from('vacancy_advertisements').delete().eq('id', id);
    throw postError;
  }
  return id;
}

export interface NewCandidate { name: string; email: string; phone: string; qualifications: string }
export async function addCandidate(advtId: string, c: NewCandidate): Promise<void> {
  const { error } = await sb().from('vacancy_applications').insert({
    advertisement_id: advtId, candidate_name: c.name.trim(), email: c.email.trim() || null,
    phone: c.phone.trim() || null, qualifications: c.qualifications.trim() || null,
  });
  if (error) throw error;
}
export async function setCandidateStatus(id: string, status: VacancyApplication['status']): Promise<void> {
  const { error } = await sb().from('vacancy_applications').update({ status }).eq('id', id);
  if (error) throw error;
}
