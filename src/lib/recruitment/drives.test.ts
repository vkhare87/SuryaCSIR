import { describe, it, expect } from 'vitest';
import { allowedStages, drivesByStage } from './drives';
import type { VacancyAdvertisement } from '../../types';

function ad(over: Partial<VacancyAdvertisement>): VacancyAdvertisement {
  return { id: 'v', advtNo: 'V/1', title: 'T', description: '', designation: '', division: '',
           numberOfPositions: 1, qualifications: '', applicationDeadline: '',
           createdAt: '', status: 'Open', staffCategory: 'Permanent',
           driveStage: 'Application Started', ...over };
}

describe('drivesByStage', () => {
  it('counts each staff type on its own stages', () => {
    const ads = [
      ad({ driveStage: 'Written Test Due' }),
      ad({ driveStage: 'Offer Letter Issued' }),
      ad({ driveStage: 'Offer Letter Issued', staffCategory: 'Project' }),
      ad({ driveStage: 'Walk-in Interview', staffCategory: 'Project' }),
    ];
    expect(drivesByStage(ads, 'Project').map(r => r.count)).toEqual([0, 1, 1, 0]);
    expect(drivesByStage(ads, 'Permanent').map(r => r.count)).toEqual([0, 0, 0, 0, 1, 0, 1, 0]);
  });
});

describe('allowedStages', () => {
  it('offers the current stage and every later one, never an earlier one', () => {
    expect(allowedStages(ad({ driveStage: 'Walk-in Interview', staffCategory: 'Project' })))
      .toEqual(['Walk-in Interview', 'Offer Letter Issued', 'Closed']);
    expect(allowedStages(ad({ driveStage: 'Written Test Due' })))
      .toEqual(['Written Test Due', 'Document Verification Pending', 'Offer Letter Issued', 'Closed']);
    expect(allowedStages(ad({ driveStage: 'Closed' }))).toEqual(['Closed']);
  });
});
