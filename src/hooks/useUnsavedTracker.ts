import { useEffect, useRef } from 'react';
import { registerUnsavedSource } from '@/lib/unsavedChanges';

/**
 * Tracks a screen's unsaved edits for the save-on-switch prompt.
 *
 * snapshot() serializes what the user would lose. The baseline is the snapshot at the
 * last load or save; the screen is dirty when the snapshot differs from it. Until a
 * baseline is captured the screen is never dirty.
 *
 * - markSaved(): call after a successful save (or when the screen is loaded directly).
 * - captureAfterCommit(): call right after starting a load that sets state asynchronously;
 *   the baseline is taken after the next render commits.
 * - save(): the screen's own save function; must return Promise<boolean> and call markSaved on success.
 */
export function useUnsavedTracker(
  id: string,
  label: string,
  snapshot: () => string,
  save: () => Promise<boolean>,
) {
  const baselineRef = useRef<string | null>(null);
  const captureNextRef = useRef(false);
  const snapshotRef = useRef(snapshot);
  const saveRef = useRef(save);
  snapshotRef.current = snapshot;
  saveRef.current = save;

  useEffect(() => {
    if (!captureNextRef.current) return;
    captureNextRef.current = false;
    baselineRef.current = snapshotRef.current();
  });

  useEffect(() => registerUnsavedSource(id, {
    label,
    isDirty: () => baselineRef.current !== null && snapshotRef.current() !== baselineRef.current,
    save: () => saveRef.current(),
    discard: () => { baselineRef.current = snapshotRef.current(); },
  }), [id, label]);

  return {
    markSaved: () => { baselineRef.current = snapshotRef.current(); },
    captureAfterCommit: () => {
      captureNextRef.current = true;
      // Fallback when the load changed no state (so no commit): take the baseline shortly after
      setTimeout(() => {
        if (!captureNextRef.current) return;
        captureNextRef.current = false;
        baselineRef.current = snapshotRef.current();
      }, 0);
    },
  };
}
