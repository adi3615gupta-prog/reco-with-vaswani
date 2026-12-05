import { describe, it, expect } from 'vitest';
import { buildReturnSteps, nextReturnStep, previousReturnStep } from '@/lib/returnsStepper';

describe('buildReturnSteps', () => {
  it('returns five steps in order (ITC allocation sits between ingest and review)', () => {
    const steps = buildReturnSteps('setup');
    expect(steps.map(s => s.id)).toEqual(['setup', 'allocate', 'review', 'save', 'export']);
  });

  it('marks steps before the current one as done, the current as current, the rest as todo', () => {
    const steps = buildReturnSteps('save');
    expect(steps.map(s => s.status)).toEqual(['done', 'done', 'done', 'current', 'todo']);
  });

  it('gives every step a label and a hint', () => {
    for (const step of buildReturnSteps('setup')) {
      expect(step.label.length).toBeGreaterThan(0);
      expect(step.hint.length).toBeGreaterThan(0);
    }
  });
});

describe('nextReturnStep / previousReturnStep', () => {
  it('moves forward and backward one step', () => {
    expect(nextReturnStep('setup')).toBe('allocate');
    expect(previousReturnStep('review')).toBe('allocate');
  });

  it('stays on the last step when moving forward', () => {
    expect(nextReturnStep('export')).toBe('export');
  });

  it('stays on the first step when moving back', () => {
    expect(previousReturnStep('setup')).toBe('setup');
  });
});
