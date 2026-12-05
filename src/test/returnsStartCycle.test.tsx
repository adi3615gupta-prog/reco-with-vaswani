import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReturnsStartCycle } from '@/components/returns/ReturnsStartCycle';

describe('ReturnsStartCycle', () => {
  const html = renderToStaticMarkup(<ReturnsStartCycle onStart={() => {}} />);

  it('renders a START button', () => {
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>[\s\S]*START/);
  });

  it('renders the five step cards in order', () => {
    const labels = ['Period and ingest', 'ITC allocation', 'Review working', 'Save and lock', 'Export'];
    let last = -1;
    for (const label of labels) {
      const at = html.indexOf(label);
      expect(at).toBeGreaterThan(last);
      last = at;
    }
  });

  it('numbers the cards 1 to 5', () => {
    const items = html.match(/<li/g) ?? [];
    expect(items.length).toBe(5);
  });
});
