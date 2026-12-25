/**
 * Neutralizes spreadsheet formula injection (DDE / CSV injection) by prefixing
 * string cells starting with =, +, -, @, tab, or carriage return with a single
 * quote so Excel and LibreOffice treat them as literal text.
 */
export function sanitizeCsvCell(value: unknown): string {
  const s = value == null ? '' : String(value);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}
