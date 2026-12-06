import { describe, it, expect } from 'vitest';
import { caseFileGaps, type CaseFile } from './caseFile';

const base: CaseFile = {
  advt: { id: 'A1', title: 'Scientists', advt_no: '1/2026', drive_stage: 'Interviews', status: 'Open', selection_meeting_id: 'm1' },
  posts: [{ id: 'p1', post_code: 'SCI-1', designation: 'Scientist', no_of_positions: 1, sanctioned_post_id: 'sp1' }],
  sanctioned: [{ id: 'sp1', post_code: 'SCI-1', state: 'ADVERTISED', sanction_ref: 'S/1' }],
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
