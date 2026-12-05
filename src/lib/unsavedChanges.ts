// Shared store for "unsaved changes" across suites. A screen registers itself as a
// source; navigation calls requestLeave() first and waits for the user's decision.

export interface UnsavedSource {
  label: string;
  isDirty(): boolean;
  save(): Promise<boolean>;
  /** Called on "Don't save". Sources whose state outlives their screen must mark themselves clean here. */
  discard?(): void;
}

export type LeaveDecision = 'proceed' | 'stay';
export type UnsavedChoice = 'save' | 'discard' | 'stay';

const sources = new Map<string, UnsavedSource>();
const listeners = new Set<(labels: string[]) => void>();
let pending: Promise<LeaveDecision> | null = null;
let resolvePending: ((decision: LeaveDecision) => void) | null = null;

function dirtySources(): Array<[string, UnsavedSource]> {
  return [...sources.entries()].filter(([, s]) => s.isDirty());
}

export function registerUnsavedSource(id: string, source: UnsavedSource): () => void {
  sources.set(id, source);
  return () => {
    if (sources.get(id) === source) sources.delete(id);
  };
}

export function hasUnsavedChanges(): boolean {
  return dirtySources().length > 0;
}

export function requestLeave(): Promise<LeaveDecision> {
  if (!hasUnsavedChanges()) return Promise.resolve('proceed');
  if (pending) return pending;
  pending = new Promise<LeaveDecision>((resolve) => {
    resolvePending = resolve;
  });
  const labels = dirtySources().map(([, s]) => s.label);
  listeners.forEach((listener) => listener(labels));
  return pending;
}

export function subscribeUnsavedPrompt(listener: (labels: string[]) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function resolveUnsavedPrompt(choice: UnsavedChoice): Promise<void> {
  const resolve = resolvePending;
  if (!resolve) return;

  let decision: LeaveDecision = 'stay';
  if (choice === 'discard') {
    for (const [, source] of dirtySources()) source.discard?.();
    decision = 'proceed';
  } else if (choice === 'save') {
    let allSaved = true;
    for (const [, source] of dirtySources()) {
      const ok = await source.save();
      if (!ok) {
        allSaved = false;
        break;
      }
    }
    decision = allSaved ? 'proceed' : 'stay';
  }

  pending = null;
  resolvePending = null;
  listeners.forEach((listener) => listener([]));
  resolve(decision);
}

/** Runs a change (FY, month, client) right away, or after the user allows leaving unsaved work. */
export function guardedChange(change: () => void): void {
  if (!hasUnsavedChanges()) {
    change();
    return;
  }
  void requestLeave().then((decision) => {
    if (decision === 'proceed') change();
  });
}

/** Desktop only: the main process asks before the window closes or the app quits; we answer after the user decides. */
type AppCloseBridge = {
  onAppCloseRequest?: (callback: (data: { quit: boolean }) => void) => () => void;
  respondAppClose: (response: { proceed: boolean; quit: boolean }) => void;
};

export function subscribeAppCloseRequests(): () => void {
  const api = (window as unknown as { electronAPI?: AppCloseBridge }).electronAPI;
  if (!api?.onAppCloseRequest) return () => {};
  return api.onAppCloseRequest(async ({ quit }) => {
    const decision = hasUnsavedChanges() ? await requestLeave() : 'proceed';
    api.respondAppClose({ proceed: decision === 'proceed', quit });
  });
}

/** Test helper: clears sources, listeners and any open prompt. */
export function __resetUnsavedChangesForTests(): void {
  sources.clear();
  listeners.clear();
  pending = null;
  resolvePending = null;
}
