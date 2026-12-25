/** RFC 4180 CSV: quotes any cell holding a comma, quote or newline.
 * Text cells whose first non-space character is = + - @ | (or that start with tab/CR) get a leading '
 * so a spreadsheet does not run them as formulas. */
export function rowsToCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const escape = (v: string | number | null | undefined) => {
    let s = String(v ?? '');
    if (typeof v === 'string' && /^\s*[=+\-@|]|^[\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
}

/** Saves a CSV string as a file in the browser. */
export function downloadCsv(fileName: string, csv: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
