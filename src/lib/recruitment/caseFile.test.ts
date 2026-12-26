import { describe, it, expect, vi } from 'vitest';
import { caseFileGaps, createVacancy, type CaseFile } from './caseFile';

const { inserted } = vi.hoisted(() => ({ inserted: {} as Record<string, Record<string, unknown>> }));
vi.mock('../../utils/supabaseClient', () => ({
  supabase: { from: (table: string) => ({ insert: async (row: Record<string, unknown>) => { inserted[table] = row; return { error: null }; } }) },
}));

describe('createVacancy', () => {
  it('gives the records uuid ids, because the live id columns are uuid, and keeps the number in advt_no', async () => {
    const id = await createVacancy({
      advtNo: ' PROJ-09/2026 ', title: 'T', category: 'Project', division: '', designation: 'Project Associate-I',
      positions: 2, qualifications: '', closingDate: '2027-02-01', description: '',
    });
    const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
    expect(id).toMatch(uuid);
    expect(inserted.vacancy_advertisements).toMatchObject({ id, advt_no: 'PROJ-09/2026' });
    expect(inserted.vacancy_posts).toMatchObject({ advertisement_id: id, post_code: 'PROJ-09/2026-1' });
    expect(inserted.vacancy_posts.id).toMatch(uuid);
  });
});

const base: CaseFile = {
  advt: { id: 'A1', title: 'Scientists', advt_no: '1/2026', drive_stage: 'Interviews', status: 'Open', selection_meeting_id: 'm1' },
  posts: [{ id: 'p1', post_code: 'SCI-1', designation: 'Scientist', no_of_positions: 1, sanctioned_post_id: 'sp1', cadre_sl_no: null, schedule: null }],
  sanctioned: [{ id: 'sp1', post_code: 'SCI-1', state: 'ADVERTISED', sanction_ref: 'S/1' }],
  cadre: [],
  events: [{ at: '2026-10-01', from_stage: null, to_stage: 'Advertised', document_id: 'd1', note: null }],
  applications: { Received: 3 },
  meeting: { id: 'm1', title: 'Interviews', meeting_date: '2026-12-10', committee_id: 'c1' },
  seats: [{ staff_id: 'S1', role: 'Chairperson' }],
  coi: [],
};

describe('caseFileGaps', () => {
  it('is empty for a complete dossier', () => {
    expect(caseFileGaps(base)).toEqual([]);
  });
  it('accepts a link to the cadre strength in place of a single post', () => {
    expect(caseFileGaps({ ...base, posts: [{ ...base.posts[0], sanctioned_post_id: null, cadre_sl_no: 2 }] })).toEqual([]);
  });
  it('names each missing part', () => {
    expect(caseFileGaps({
      ...base,
      posts: [{ ...base.posts[0], sanctioned_post_id: null }],
      events: [{ ...base.events[0], document_id: null }],
      meeting: null,
    })).toEqual([
      '1 post(s) not linked to a sanctioned post',
      'No order attached to any stage',
      'No selection committee meeting linked',
    ]);
    expect(caseFileGaps({ ...base, seats: [] })).toEqual(['The selection committee has no seats recorded']);
    expect(caseFileGaps({ ...base, posts: [] })).toEqual(['No posts listed on this advertisement']);
  });
});
