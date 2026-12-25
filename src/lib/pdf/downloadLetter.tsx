import { verifyUrl } from '../committees/minutesPdf';
import type { LetterProps } from './letterhead';

/** Builds the letterhead PDF (renderer and QR loaded on demand) and downloads it. */
export async function downloadLetter(props: Omit<LetterProps, 'qrDataUrl'>): Promise<void> {
  const [{ pdf }, { LetterPdf }, QR] = await Promise.all([
    import('@react-pdf/renderer'), import('./letterhead'), import('qrcode'),
  ]);
  const qrDataUrl = props.verifyCode ? await QR.toDataURL(verifyUrl(props.verifyCode), { margin: 0, width: 160 }) : undefined;
  const blob = await pdf(<LetterPdf {...props} qrDataUrl={qrDataUrl} />).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${props.recordNo.replace(/\W+/g, '_')}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}
