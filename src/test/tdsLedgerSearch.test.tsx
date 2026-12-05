import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TdsReceivablePanel from '../components/monthly-audit/TdsReceivablePanel';

const baseProps = {
  onScanLedgers: vi.fn(),
  isScanningLedgers: false,
  isLoadingLedger: false,
  onUpload: vi.fn(),
  isUploading: false,
  isTallyOnline: true,
  locked: false,
};

describe('TDS ledger search', () => {
  it('filters the ledger list as the user types and picks the match', () => {
    const onSelectLedger = vi.fn();
    const ledgerOptions = ['TDS Receivable', 'TDS Recoverable FY25', 'Rent', 'Sales'];
    render(<TdsReceivablePanel {...baseProps} recon={undefined} ledgerOptions={ledgerOptions} onSelectLedger={onSelectLedger} />);

    const search = screen.getByRole('combobox');
    fireEvent.focus(search);
    expect(screen.getAllByRole('option')).toHaveLength(4);

    fireEvent.change(search, { target: { value: 'recov' } });
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0].textContent).toBe('TDS Recoverable FY25');

    fireEvent.mouseDown(options[0]);
    expect(onSelectLedger).toHaveBeenCalledWith('TDS Recoverable FY25');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('shows a message when nothing matches', () => {
    render(<TdsReceivablePanel {...baseProps} recon={undefined} ledgerOptions={['Rent']} onSelectLedger={vi.fn()} />);
    const search = screen.getByRole('combobox');
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText(/No ledger matches/)).toBeTruthy();
  });
});
