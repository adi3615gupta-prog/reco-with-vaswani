import { describe, it, expect } from 'vitest';
import { buildBundle, parseBundle, mergeRows, BUNDLE_VERSION, MONTHLY_AUDIT_TABLES } from '@/lib/webApi/bundle';

describe('bundle', () => {
  it('round-trips tables', () => {
    const b = buildBundle({ monthly_audits: [{ id: 'a1' }] });
    const back = parseBundle(JSON.parse(JSON.stringify(b)));
    expect(back.tables.monthly_audits).toEqual([{ id: 'a1' }]);
    expect(back.version).toBe(BUNDLE_VERSION);
  });
  it('rejects a newer version and writes nothing', () => {
    expect(() => parseBundle({ format: 'finpulse-monthly-audit', version: 2, tables: {} })).toThrow(/version/i);
  });
  it('rejects a wrong format', () => {
    expect(() => parseBundle({ format: 'other', version: 1, tables: {} })).toThrow(/format/i);
  });
  it('drops unknown tables', () => {
    const b = parseBundle({ format: 'finpulse-monthly-audit', version: 1, tables: { monthly_audits: [], evil: [] } });
    expect(Object.keys(b.tables)).toEqual(['monthly_audits']);
    expect(MONTHLY_AUDIT_TABLES).toContain('monthly_audits');
  });
  it('merge is idempotent by id', () => {
    const once = mergeRows([{ id: 'x', v: 1 }], [{ id: 'x', v: 2 }, { id: 'y' }]);
    const twice = mergeRows(once, [{ id: 'x', v: 2 }, { id: 'y' }]);
    expect(twice).toEqual(once);
    expect(once).toHaveLength(2);
  });
});
