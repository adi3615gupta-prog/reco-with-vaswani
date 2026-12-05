import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

// I3: the desktop Monthly Audit page must offer the same shared data file buttons as the website.
const pageSource = fs.readFileSync(path.resolve(__dirname, '../pages/MonthlyAuditSuite.tsx'), 'utf8');

describe('desktop Monthly Audit data file buttons (shared folder bundle)', () => {
    it('offers Export data file (JSON) in the More menu', () => {
        expect(pageSource).toContain('Export data file (JSON)');
        expect(pageSource).toContain("'/api/monthly-audits/export-bundle'");
    });

    it('offers Import data file (JSON) that posts the picked file to the import endpoint', () => {
        expect(pageSource).toContain('Import data file (JSON)');
        expect(pageSource).toContain("'/api/monthly-audits/import-bundle'");
        expect(pageSource).toContain('const pickDataFile');
    });
});
