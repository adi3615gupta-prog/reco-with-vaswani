// Server-side check for the GSTR-3B Working sheet unlock password.
// Stores only a SHA-256 digest. Override with env GSTR3B_UNLOCK_SHA256 (lowercase hex).
import crypto from 'crypto';

const DEFAULT_UNLOCK_SHA256 = '7d83fad733526090092159e9f3a560063776064aa1cb5da1a98dbeea4d29a026';

function expectedDigest() {
  const fromEnv = String(process.env.GSTR3B_UNLOCK_SHA256 || '').trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(fromEnv) ? fromEnv : DEFAULT_UNLOCK_SHA256;
}

export function verifyGstr3bUnlockPassword(candidate) {
  if (typeof candidate !== 'string' || candidate.length === 0) return false;
  const got = Buffer.from(crypto.createHash('sha256').update(candidate, 'utf8').digest('hex'), 'hex');
  const want = Buffer.from(expectedDigest(), 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
