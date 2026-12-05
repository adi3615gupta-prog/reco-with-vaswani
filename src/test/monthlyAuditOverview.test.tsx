import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import OverviewStep from '@/components/monthly-audit/OverviewStep';

const baseProps = {
  periodLabel: 'April 2026-27',
  statusLabel: '1. Draft (Junior)',
  startedChecks: 4,
  issueChecks: 2,
  openObservations: 3,
  openPendingPoints: 1,
};

describe('Monthly Audit overview dashboard', () => {
  it('shows the real counts passed in, not placeholders', () => {
    render(<OverviewStep {...baseProps} onGoTo={() => {}} />);

    expect(screen.getByText('4 / 15')).toBeTruthy();
    expect(screen.getByText('Checks with issues').parentElement?.textContent).toContain('2');
    expect(screen.getByText('Open observations').parentElement?.textContent).toContain('3');
    expect(screen.getByText('Pending points').parentElement?.textContent).toContain('1');
  });

  it('sends each card to its own step when clicked', () => {
    const onGoTo = vi.fn();
    render(<OverviewStep {...baseProps} onGoTo={onGoTo} />);

    fireEvent.click(screen.getByText('Open observations').closest('button') as HTMLButtonElement);
    expect(onGoTo).toHaveBeenLastCalledWith('observations');

    fireEvent.click(screen.getByText('Pending points').closest('button') as HTMLButtonElement);
    expect(onGoTo).toHaveBeenLastCalledWith('pending');

    fireEvent.click(screen.getByText('Checks started').closest('button') as HTMLButtonElement);
    expect(onGoTo).toHaveBeenLastCalledWith('verification');
  });
});

import { CHECK_DEFS, CHECK_GROUP_TITLES } from '@/components/monthly-audit/checkDefs';

describe('Monthly Audit check list definitions', () => {
  it('has the fifteen checks, each with a unique id and one of the three groups', () => {
    const ids = CHECK_DEFS.map(d => d.id);
    expect(ids).toHaveLength(15);
    expect(new Set(ids).size).toBe(15);
    for (const def of CHECK_DEFS) {
      expect(CHECK_GROUP_TITLES).toContain(def.group);
      expect(def.whatToDo.length).toBeGreaterThan(20);
    }
  });
});
