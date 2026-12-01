import { describe, it, expect } from 'vitest';
import {
  clearLabelMemory,
  forgetLabel,
  loadLabelMemory,
  memoryExamples,
  normalizeLedgerName,
  rememberLabel,
  splitByMemory,
} from '@/lib/aiMemory';

/** Minimal in-memory stand-in for localStorage. */
const fakeStore = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
};

describe('AI label memory', () => {
  it('remembers a confirmed label per company and ignores spacing and case', () => {
    const store = fakeStore();
    rememberLabel('DYP', { name: 'Output  IGST @18%', group: 'OUTPUT GST', category: 'IGST', type: 'Output' }, store);

    const memory = loadLabelMemory('DYP', store);
    expect(memory[normalizeLedgerName('output igst @18%')]).toMatchObject({ category: 'IGST', type: 'Output' });
    expect(loadLabelMemory('OTHER CO', store)).toEqual({});
  });

  it('forgets a label when the user unticks it', () => {
    const store = fakeStore();
    rememberLabel('DYP', { name: 'CGST @9%', group: 'GST', category: 'CGST', type: 'Input' }, store);
    forgetLabel('DYP', 'cgst @9%', store);
    expect(loadLabelMemory('DYP', store)).toEqual({});
  });

  it('clears everything for one company', () => {
    const store = fakeStore();
    rememberLabel('DYP', { name: 'CGST @9%', group: 'GST', category: 'CGST', type: 'Input' }, store);
    clearLabelMemory('DYP', store);
    expect(loadLabelMemory('DYP', store)).toEqual({});
  });

  it('survives corrupt stored data', () => {
    const store = fakeStore();
    store.setItem('tallyAiLedgerMemory_DYP', '{not json');
    expect(loadLabelMemory('DYP', store)).toEqual({});
  });

  it('splits ledgers into remembered and unknown', () => {
    const store = fakeStore();
    rememberLabel('DYP', { name: 'IGST @5%', group: 'GST', category: 'IGST', type: 'Input' }, store);
    const memory = loadLabelMemory('DYP', store);
    const { remembered, unknown } = splitByMemory(
      [
        { name: 'igst @5%', group: 'GST' },
        { name: 'TDS 194C', group: 'TDS' },
      ],
      memory
    );
    expect(remembered).toHaveLength(1);
    expect(remembered[0].label.type).toBe('Input');
    expect(unknown.map(u => u.name)).toEqual(['TDS 194C']);
  });

  it('moves a re-confirmed ledger to the most recent end', () => {
    const store = fakeStore();
    rememberLabel('DYP', { name: 'Ledger A', group: 'GST', category: 'CGST', type: 'Input' }, store);
    rememberLabel('DYP', { name: 'Ledger B', group: 'GST', category: 'CGST', type: 'Input' }, store);
    rememberLabel('DYP', { name: 'Ledger A', group: 'GST', category: 'CGST', type: 'Output' }, store);
    const examples = memoryExamples(loadLabelMemory('DYP', store), 1);
    expect(examples[0].name).toBe('Ledger A');
    expect(examples[0].type).toBe('Output');
  });

  it('caps examples sent to the model to the most recent ones', () => {
    const store = fakeStore();
    for (let i = 0; i < 25; i++) {
      rememberLabel('DYP', { name: `Ledger ${i}`, group: 'GST', category: 'CGST', type: 'Input' }, store);
    }
    const examples = memoryExamples(loadLabelMemory('DYP', store), 20);
    expect(examples).toHaveLength(20);
    expect(examples[examples.length - 1].name).toBe('Ledger 24');
  });
});
