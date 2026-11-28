import { describe, it, expect } from 'vitest';
// @ts-ignore: JS module
import { getNoticeAlertStatus } from '../../notices/db.js';

describe('deadline label', () => {
    it('shows a plain label, never NaN, when the due date is missing or invalid', () => {
        expect(getNoticeAlertStatus(null).label).toBe('No Deadline');
        expect(getNoticeAlertStatus('not-a-date').label).toBe('No valid deadline');
        expect(getNoticeAlertStatus('not-a-date').label).not.toContain('NaN');
    });
});

describe('deadline label: date formats', () => {
    it('reads dd/mm/yyyy (portal style) and yyyy-mm-dd', () => {
        expect(getNoticeAlertStatus('13/01/2023').label).toMatch(/^Overdue by \d+d$/);
        expect(getNoticeAlertStatus('2023-01-10').label).toMatch(/^Overdue by \d+d$/);
    });
});
