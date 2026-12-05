// Step order for the GSTR-3B working sheet. UI-only: not saved to working data.
export const RETURN_STEP_IDS = ['setup', 'allocate', 'review', 'save', 'export'] as const;

export type ReturnStepId = (typeof RETURN_STEP_IDS)[number];
export type ReturnStepStatus = 'done' | 'current' | 'todo';

export interface ReturnStepView {
  id: ReturnStepId;
  label: string;
  hint: string;
  status: ReturnStepStatus;
}

const STEP_META: Record<ReturnStepId, { label: string; hint: string }> = {
  setup: { label: 'Period and ingest', hint: 'FY, month, GSTR-1 and GSTR-2B' },
  allocate: { label: 'ITC allocation', hint: 'Allocate GSTR-2B bills' },
  review: { label: 'Review working', hint: 'Tables, set-off, cash' },
  save: { label: 'Save and lock', hint: 'Save, revisions, lock' },
  export: { label: 'Export', hint: 'Excel, PDF, JSON' },
};

export function buildReturnSteps(current: ReturnStepId): ReturnStepView[] {
  const currentIndex = RETURN_STEP_IDS.indexOf(current);
  return RETURN_STEP_IDS.map((id, index) => ({
    id,
    ...STEP_META[id],
    status: index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'todo',
  }));
}

export function nextReturnStep(current: ReturnStepId): ReturnStepId {
  const index = RETURN_STEP_IDS.indexOf(current);
  return RETURN_STEP_IDS[Math.min(index + 1, RETURN_STEP_IDS.length - 1)];
}

export function previousReturnStep(current: ReturnStepId): ReturnStepId {
  const index = RETURN_STEP_IDS.indexOf(current);
  return RETURN_STEP_IDS[Math.max(index - 1, 0)];
}
