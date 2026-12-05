import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReturnsStepperBar } from '@/components/returns/ReturnsStepperBar';
import { buildReturnSteps } from '@/lib/returnsStepper';

describe('ReturnsStepperBar', () => {
  const html = renderToStaticMarkup(
    <ReturnsStepperBar steps={buildReturnSteps('review')} onSelect={() => {}} />
  );

  it('renders all five step labels', () => {
    for (const label of ['Period and ingest', 'ITC allocation', 'Review working', 'Save and lock', 'Export']) {
      expect(html).toContain(label);
    }
  });

  it('marks exactly one step as the current step', () => {
    expect(html.match(/aria-current="step"/g)?.length).toBe(1);
  });

  it('renders finished and current steps as buttons and upcoming steps as plain text', () => {
    // done (setup, allocate) and current (review) are buttons; save and export are not
    expect(html.match(/<button/g)?.length).toBe(3);
  });
});
