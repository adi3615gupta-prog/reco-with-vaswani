import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  registerUnsavedSource,
  hasUnsavedChanges,
  requestLeave,
  subscribeUnsavedPrompt,
  resolveUnsavedPrompt,
  guardedChange,
  subscribeAppCloseRequests,
  __resetUnsavedChangesForTests,
} from '@/lib/unsavedChanges';

function source(label: string, dirty: boolean, saveResult = true) {
  return {
    label,
    isDirty: () => dirty,
    save: vi.fn(async () => saveResult),
  };
}

describe('unsavedChanges store', () => {
  beforeEach(() => {
    __resetUnsavedChangesForTests();
  });

  it('proceeds without a prompt when nothing is dirty', async () => {
    registerUnsavedSource('a', source('A', false));
    const listener = vi.fn();
    subscribeUnsavedPrompt(listener);
    await expect(requestLeave()).resolves.toBe('proceed');
    expect(listener).not.toHaveBeenCalled();
  });

  it('discard lets the user leave without saving and calls discard', async () => {
    const s = { ...source('A', true), discard: vi.fn() };
    registerUnsavedSource('a', s);
    const pending = requestLeave();
    await resolveUnsavedPrompt('discard');
    await expect(pending).resolves.toBe('proceed');
    expect(s.save).not.toHaveBeenCalled();
    expect(s.discard).toHaveBeenCalledTimes(1);
  });

  it('stay keeps the user on the screen', async () => {
    registerUnsavedSource('a', source('A', true));
    const pending = requestLeave();
    await resolveUnsavedPrompt('stay');
    await expect(pending).resolves.toBe('stay');
  });

  it('save then leave proceeds when the save succeeds', async () => {
    const s = source('A', true, true);
    registerUnsavedSource('a', s);
    const pending = requestLeave();
    await resolveUnsavedPrompt('save');
    await expect(pending).resolves.toBe('proceed');
    expect(s.save).toHaveBeenCalledTimes(1);
  });

  it('a failed save keeps the user on the screen', async () => {
    registerUnsavedSource('a', source('A', true, false));
    const pending = requestLeave();
    await resolveUnsavedPrompt('save');
    await expect(pending).resolves.toBe('stay');
  });

  it('save and switch saves every dirty source', async () => {
    const a = source('A', true);
    const b = source('B', true);
    const clean = source('C', false);
    registerUnsavedSource('a', a);
    registerUnsavedSource('b', b);
    registerUnsavedSource('c', clean);
    const pending = requestLeave();
    await resolveUnsavedPrompt('save');
    await expect(pending).resolves.toBe('proceed');
    expect(a.save).toHaveBeenCalledTimes(1);
    expect(b.save).toHaveBeenCalledTimes(1);
    expect(clean.save).not.toHaveBeenCalled();
  });

  it('a second request while the prompt is open shares the same decision', async () => {
    registerUnsavedSource('a', source('A', true));
    const listener = vi.fn();
    subscribeUnsavedPrompt(listener);
    const first = requestLeave();
    const second = requestLeave();
    expect(listener).toHaveBeenCalledTimes(1);
    await resolveUnsavedPrompt('stay');
    await expect(first).resolves.toBe('stay');
    await expect(second).resolves.toBe('stay');
  });

  it('hasUnsavedChanges ignores clean sources and reports dirty ones', () => {
    registerUnsavedSource('a', source('A', false));
    expect(hasUnsavedChanges()).toBe(false);
    registerUnsavedSource('b', source('B', true));
    expect(hasUnsavedChanges()).toBe(true);
  });

  it('guardedChange applies at once when nothing is dirty', () => {
    const change = vi.fn();
    guardedChange(change);
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('guardedChange waits for the prompt and skips the change on Stay', async () => {
    registerUnsavedSource('a', source('A', true));
    const change = vi.fn();
    guardedChange(change);
    expect(change).not.toHaveBeenCalled();
    await resolveUnsavedPrompt('stay');
    expect(change).not.toHaveBeenCalled();
  });

  it('guardedChange applies the change after Save and switch', async () => {
    registerUnsavedSource('a', source('A', true, true));
    const change = vi.fn();
    guardedChange(change);
    await resolveUnsavedPrompt('save');
    await vi.waitFor(() => expect(change).toHaveBeenCalledTimes(1));
  });

  it('answers the desktop close request with proceed=true when nothing is dirty', async () => {
    let onRequest: (data: { quit: boolean }) => Promise<void> = async () => {};
    const respondAppClose = vi.fn();
    const bridgeWindow = window as unknown as { electronAPI?: unknown };
    bridgeWindow.electronAPI = {
      onAppCloseRequest: (cb: typeof onRequest) => { onRequest = cb; return () => {}; },
      respondAppClose,
    };
    subscribeAppCloseRequests();
    await onRequest({ quit: true });
    expect(respondAppClose).toHaveBeenCalledWith({ proceed: true, quit: true });
    delete bridgeWindow.electronAPI;
  });
});
