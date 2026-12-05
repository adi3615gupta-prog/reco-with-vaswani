import { describe, it, expect } from 'vitest';
import { verifyGstr3bUnlockPassword } from '../../../returnsUnlockAuth.js';

describe('verifyGstr3bUnlockPassword', () => {
  it('accepts the current password', () => {
    expect(verifyGstr3bUnlockPassword('Sourav@1234')).toBe(true);
  });
  it('rejects a wrong password', () => {
    expect(verifyGstr3bUnlockPassword('wrong')).toBe(false);
  });
  it('rejects a near-miss password', () => {
    expect(verifyGstr3bUnlockPassword('Sourav@1235')).toBe(false);
  });
  it('rejects missing or non-string input', () => {
    expect(verifyGstr3bUnlockPassword(undefined)).toBe(false);
    expect(verifyGstr3bUnlockPassword('')).toBe(false);
    expect(verifyGstr3bUnlockPassword(1234)).toBe(false);
  });
});
