import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CollapsibleDescription from '../components/monthly-audit/CollapsibleDescription';

describe('CollapsibleDescription', () => {
  it('shows single-line text as-is, with no toggle', () => {
    render(<CollapsibleDescription text="Plain one-line note" />);
    expect(screen.getByText('Plain one-line note')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps the summary visible and folds the bullet lines', () => {
    render(<CollapsibleDescription text={'2 open · ₹35,000\n• 11-04-2026 · Purchase #PU2 · ₹30,000 · Possible duplicate'} />);
    const toggle = screen.getByRole('button', { name: /2 open/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Possible duplicate/)).toBeTruthy();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });
});
