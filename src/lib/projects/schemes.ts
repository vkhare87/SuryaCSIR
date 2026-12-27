// project_schemes rows (baseline + Wave 1/2 standard CSIR tracks).
// Additional HQ/institute codes live dynamically in project_schemes.
export const SCHEMES = [
  { code: 'ULIP', label: 'In-house (ULIP)' },
  { code: 'OLP',  label: 'Lab seed / own project (OLP)' },
  { code: 'HQ',   label: 'CSIR HQ scheme' },
  { code: 'EFP',  label: 'Externally funded project (EFP)' },
  { code: 'GAP',  label: 'Grant-in-Aid Project (GAP)' },
  { code: 'SSP',  label: 'Sponsored Project (SSP)' },
  { code: 'CLP',  label: 'Collaborative Project (CLP)' },
  { code: 'CNP',  label: 'Consultancy Project (CNP)' },
  { code: 'TSP',  label: 'Technical Services / Testing (TSP)' },
] as const;

export type SchemeCode = string;

export const schemeLabel = (code: string | null | undefined) =>
  SCHEMES.find(s => s.code === code)?.label ?? code ?? '';
