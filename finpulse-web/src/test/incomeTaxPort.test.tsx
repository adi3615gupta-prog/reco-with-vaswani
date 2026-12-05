import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const source = fs.readFileSync(path.resolve(__dirname, '../pages/IncomeTaxDashboard.tsx'), 'utf8');

describe('website Income Tax page (desktop port with browser calculation path)', () => {
  it('keeps the browser calculation branch that calls compareRegimes without a server', () => {
    expect(source).toContain("import { compareRegimes } from '@/lib/incomeTaxEngine';");
    expect(source).toContain('if (IS_WEB_BUILD) {');
    expect(source).toContain('const comparison = compareRegimes(taxpayer, incomes, deds);');
    expect(source).toContain("title: 'Calculation Complete'");
  });

  it('hides the desktop-only AIS and 26AS imports on the website', () => {
    expect(source).toContain('{!IS_WEB_BUILD && (<>');
  });

  it('keeps the desktop Excel export unchanged (desktop still calls mergeCells here; see ledger)', () => {
    expect(source).toContain("ws.mergeCells('A1:B1');");
  });
});
