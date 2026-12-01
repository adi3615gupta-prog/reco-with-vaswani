import { describe, it, expect } from 'vitest';
import { parseSuggestions } from '@/lib/localAi';

const requested = [
  { name: 'Input IGST @18%', group: 'INPUT GST' },
  { name: 'OUTPUT CGST @9%', group: 'OUTPUT GST' },
  { name: 'TDS 194C', group: 'TDS' },
];

describe('parseSuggestions', () => {
  it('keeps valid items and maps names back to the Tally spelling', () => {
    const raw = JSON.stringify({
      items: [
        { name: 'input igst @18%', is_gst: true, category: 'IGST', type: 'Input' },
        { name: 'OUTPUT CGST @9%', is_gst: true, category: 'CGST', type: 'Output' },
        { name: 'TDS 194C', is_gst: false, category: 'CGST', type: 'Input' },
      ],
    });
    const out = parseSuggestions(raw, requested);
    expect(out).toHaveLength(3);
    expect(out[0]).toEqual({ name: 'Input IGST @18%', isGst: true, category: 'IGST', type: 'Input' });
    expect(out[2].isGst).toBe(false);
  });

  it('matches ledger names even when the model collapses double spaces', () => {
    const spaced = [{ name: 'Input  IGST @18%', group: 'INPUT GST' }];
    const raw = JSON.stringify({
      items: [{ name: 'Input IGST @18%', is_gst: true, category: 'IGST', type: 'Input' }],
    });
    const out = parseSuggestions(raw, spaced);
    expect(out).toEqual([{ name: 'Input  IGST @18%', isGst: true, category: 'IGST', type: 'Input' }]);
  });

  it('drops ledgers the model invented and values outside the allowed lists', () => {
    const raw = JSON.stringify({
      items: [
        { name: 'Made Up Ledger', is_gst: true, category: 'IGST', type: 'Input' },
        { name: 'OUTPUT CGST @9%', is_gst: true, category: 'VAT', type: 'Output' },
        { name: 'OUTPUT CGST @9%', is_gst: true, category: 'CGST', type: 'Sales' },
      ],
    });
    expect(parseSuggestions(raw, requested)).toEqual([]);
  });

  it('returns nothing for text that is not JSON', () => {
    expect(parseSuggestions('sorry, I cannot help', requested)).toEqual([]);
    expect(parseSuggestions('{"other":1}', requested)).toEqual([]);
  });
});
