import { describe, it, expect } from 'vitest';
import { noteSign, applyNoteSign } from '@/lib/debitNoteSign';

describe('noteSign (CDNR portal adjustments)', () => {
  it('flip ON: sheet Credit is minus (treated as Debit), sheet Debit is plus (treated as Credit)', () => {
    expect(noteSign('Credit', true)).toBe(-1);
    expect(noteSign('Debit', true)).toBe(1);
  });

  it('flip OFF: sheet Debit is minus, sheet Credit is plus', () => {
    expect(noteSign('Debit', false)).toBe(-1);
    expect(noteSign('Credit', false)).toBe(1);
  });

  it('is case and space tolerant', () => {
    expect(noteSign('  CREDIT ', true)).toBe(-1);
    expect(noteSign('debit', true)).toBe(1);
  });
});

describe('applyNoteSign', () => {
  it('applies the sign to taxable, tax and invoice value', () => {
    const rec = { taxableValue: 6864.4, igst: 0, cgst: 617.8, sgst: 617.8, invoiceValue: 8100 };
    expect(applyNoteSign(rec, -1)).toEqual({ taxableValue: -6864.4, igst: 0, cgst: -617.8, sgst: -617.8, invoiceValue: -8100 });
    expect(applyNoteSign(rec, 1).cgst).toBe(617.8);
  });
});
