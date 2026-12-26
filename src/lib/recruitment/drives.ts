import { supabase } from '../../utils/supabaseClient';
import type { VacancyAdvertisement } from '../../types';
import { friendlyError } from '../errors';

export type DriveStage = VacancyAdvertisement['driveStage'];

/** The stages of each staff type, in order. Server copy: recruitment_stages (20261226000002). */
export const STAGES: Record<VacancyAdvertisement['staffCategory'], DriveStage[]> = {
  Project: ['Application', 'Walk-in Interview', 'Offer Letter Issued', 'Closed'],
  Permanent: ['Application Started', 'Application Closed', 'Screening', 'Trade Test Due', 'Written Test Due',
    'Document Verification Pending', 'Offer Letter Issued', 'Closed'],
};

export function drivesByStage(ads: VacancyAdvertisement[], category: VacancyAdvertisement['staffCategory']) {
  return STAGES[category].map(stage => ({
    stage,
    count: ads.filter(a => a.driveStage === stage && a.staffCategory === category).length,
  }));
}

/** Stages a drive may move to: its current one and any later one, so a drive can pass over a test it does not have. */
export function allowedStages(ad: Pick<VacancyAdvertisement, 'staffCategory' | 'driveStage'>): DriveStage[] {
  const stages = STAGES[ad.staffCategory];
  return stages.slice(stages.indexOf(ad.driveStage));
}

/** Moves a drive forward. The server refuses any other move and logs each one. */
export async function setDriveStage(id: string, stage: DriveStage): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!supabase) return { ok: false, error: 'Database not provisioned' };
  const { error } = await supabase.rpc('recruitment_advance', { p_advt_id: id, p_stage: stage });
  return error ? { ok: false, error: friendlyError(error) } : { ok: true };
}
