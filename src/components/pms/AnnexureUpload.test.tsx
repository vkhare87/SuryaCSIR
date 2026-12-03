import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AnnexureUpload } from './AnnexureUpload';
import { MAX_ANNEXURE_BYTES } from '../../lib/pms/constants';

describe('AnnexureUpload size cap (PMS 2026, D3)', () => {
  it('refuses a file over 10 MB without uploading it', () => {
    const onUpload = vi.fn(async () => {});
    const { container } = render(<AnnexureUpload annexures={[]} onUpload={onUpload} onDelete={vi.fn()} />);
    const big = new File(['x'], 'big.pdf', { type: 'application/pdf' });
    Object.defineProperty(big, 'size', { value: MAX_ANNEXURE_BYTES + 1 });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [big] } });
    expect(screen.getByRole('alert')).toHaveTextContent('Files must be 10 MB or smaller.');
    expect(onUpload).not.toHaveBeenCalled();
  });
});
