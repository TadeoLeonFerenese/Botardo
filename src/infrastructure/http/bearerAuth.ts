import { createHash, timingSafeEqual } from 'node:crypto';

export type BearerAuthResult = 'AUTHORIZED' | 'UNAUTHORIZED' | 'NOT_CONFIGURED';

const BEARER_PREFIX_RE = /^bearer\s+(\S+)$/i;

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function verifyBearerToken(
  authorizationHeader: string | undefined,
  expectedToken: string | undefined,
): BearerAuthResult {
  const normalizedExpected = expectedToken?.trim();
  if (normalizedExpected === undefined || normalizedExpected.length === 0) {
    return 'NOT_CONFIGURED';
  }

  if (authorizationHeader === undefined) {
    return 'UNAUTHORIZED';
  }

  const match = BEARER_PREFIX_RE.exec(authorizationHeader.trim());
  const providedToken = match?.[1];
  if (providedToken === undefined || providedToken.length === 0) {
    return 'UNAUTHORIZED';
  }

  const expectedDigest = sha256Digest(normalizedExpected);
  const providedDigest = sha256Digest(providedToken);

  return timingSafeEqual(expectedDigest, providedDigest) ? 'AUTHORIZED' : 'UNAUTHORIZED';
}
