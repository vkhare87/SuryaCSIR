import { createElement } from 'react';
import type { AparReportBundle } from '../../types/apar';

export async function downloadAparPdf(bundle: AparReportBundle): Promise<void> {
  const [{ pdf }, { AparPdfDocument }] = await Promise.all([
    import('@react-pdf/renderer'),
    import('../../components/apar/AparPdfDocument'),
  ]);
  const blob = await pdf(createElement(AparPdfDocument, { bundle }) as never).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `APAR_${bundle.report.cadre_group}_${bundle.report.staff_id}_${bundle.report.period_from?.slice(0, 4) ?? 'FY'}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}
