/** Meeting stages in the order of `meetings_stage_check`. POSTPONED / CANCELLED / ADJOURNED sit outside the line. */
export const MEETING_STAGES = [
  'PLANNED', 'NOTICE_ISSUED', 'AGENDA_CIRCULATED', 'HELD',
  'MINUTES_DRAFT', 'MINUTES_CIRCULATED', 'MINUTES_SIGNED', 'CONFIRMED',
] as const;

export const STAGE_LABELS: Record<(typeof MEETING_STAGES)[number], string> = {
  PLANNED: 'Planned', NOTICE_ISSUED: 'Notice', AGENDA_CIRCULATED: 'Agenda', HELD: 'Held',
  MINUTES_DRAFT: 'Draft', MINUTES_CIRCULATED: 'Circulated', MINUTES_SIGNED: 'Signed', CONFIRMED: 'Confirmed',
};

/** Position of a stage on the line, or -1 for an off-line stage. */
export function stageIndex(stage: string | null | undefined): number {
  return MEETING_STAGES.indexOf(stage as (typeof MEETING_STAGES)[number]);
}
