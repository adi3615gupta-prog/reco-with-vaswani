import { describe, it, expect } from 'vitest';
import { chooseNextStep } from '../lib/monthlyAuditNextStep';

describe('Monthly Audit next step (one main action by role and status)', () => {
    it('junior with a draft gets Submit for senior review, enabled', () => {
        const s = chooseNextStep('DRAFT', false);
        expect(s.label).toBe('Submit for senior review');
        expect(s.action).toBe('submit');
        expect(s.disabled).toBe(false);
    });

    it('junior after submitting waits and has no action', () => {
        const s = chooseNextStep('SUBMITTED_FOR_REVIEW', false);
        expect(s.label).toBe('Waiting for senior review');
        expect(s.action).toBe('none');
        expect(s.disabled).toBe(true);
        expect(s.askForChanges).toBe(false);
    });

    it('senior on a submitted audit gets Approve and sign off, plus Ask for changes', () => {
        const s = chooseNextStep('SUBMITTED_FOR_REVIEW', true);
        expect(s.label).toBe('Approve and sign off');
        expect(s.action).toBe('approve');
        expect(s.askForChanges).toBe(true);
    });

    it('senior on an approved audit gets Release, junior only waits', () => {
        const senior = chooseNextStep('APPROVED', true);
        expect(senior.action).toBe('release');
        expect(senior.disabled).toBe(false);

        const junior = chooseNextStep('APPROVED', false);
        expect(junior.label).toBe('Waiting for release');
        expect(junior.action).toBe('none');
    });

    it('a released audit has nothing to do for anyone', () => {
        for (const senior of [true, false]) {
            const s = chooseNextStep('RELEASED', senior);
            expect(s.action).toBe('none');
            expect(s.disabled).toBe(true);
        }
    });

    it('a junior whose changes were requested sees the re-submit label; a senior waits for the junior', () => {
        expect(chooseNextStep('REVISION_REQUESTED', false).label).toBe('Fix the changes and re-submit');
        expect(chooseNextStep('REVISION_REQUESTED', false).action).toBe('submit');
        const senior = chooseNextStep('DRAFT', true);
        expect(senior.label).toBe('Waiting for the junior to submit');
        expect(senior.action).toBe('none');
    });
});
