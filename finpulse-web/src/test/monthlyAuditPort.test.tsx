import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const pageSource = fs.readFileSync(path.resolve(__dirname, '../pages/MonthlyAuditSuite.tsx'), 'utf8');

describe('website Monthly Audit page (ported from desktop)', () => {
  it('loads as a module with a default export', async () => {
    const mod = await import('@/pages/MonthlyAuditSuite');
    expect(typeof mod.default).toBe('function');
  }, 60000);

  it('offers the data file export and import in the More menu', () => {
    expect(pageSource).toContain('Export data file (JSON)');
    expect(pageSource).toContain('Import data file (JSON)');
    expect(pageSource).toContain("'/api/monthly-audits/export-bundle'");
    expect(pageSource).toContain("'/api/monthly-audits/import-bundle'");
  });

  it('keeps the desktop Tally and cash-scan features (no website-only stub left behind)', () => {
    expect(pageSource).toContain('TdsReceivablePanel');
    expect(pageSource).toContain('computeCheckStatus');
  });

  // M4: the website has no cloud copy, so the cloud-sync refusal must not show as an error toast.
  it('skips the cloud-sync error toast on the website build', () => {
    expect(pageSource).toMatch(/import \{ IS_WEB_BUILD \} from '@\/lib\/webBuild'/);
    expect(pageSource).toMatch(/if \(!IS_WEB_BUILD\) toast\.error\('Could not record the cloud sync state'/);
  });
});
