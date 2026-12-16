import { describe, expect, it } from 'vitest';
import { verifyBearerToken } from './bearerAuth.ts';

const VALID_TOKEN = 'a'.repeat(32);

describe('bearerAuth', () => {
  it('fails closed with NOT_CONFIGURED when expected token is missing or blank', () => {
    expect(verifyBearerToken(`Bearer ${VALID_TOKEN}`, undefined)).toBe('NOT_CONFIGURED');
    expect(verifyBearerToken(`Bearer ${VALID_TOKEN}`, '   ')).toBe('NOT_CONFIGURED');
  });

  it('rejects missing, malformed, or wrong Authorization headers with UNAUTHORIZED', () => {
    expect(verifyBearerToken(undefined, VALID_TOKEN)).toBe('UNAUTHORIZED');
    expect(verifyBearerToken('', VALID_TOKEN)).toBe('UNAUTHORIZED');
    expect(verifyBearerToken(`Basic ${VALID_TOKEN}`, VALID_TOKEN)).toBe('UNAUTHORIZED');
    expect(verifyBearerToken('Bearer ', VALID_TOKEN)).toBe('UNAUTHORIZED');
    expect(verifyBearerToken(`Bearer ${'b'.repeat(32)}`, VALID_TOKEN)).toBe('UNAUTHORIZED');
    expect(verifyBearerToken('Bearer short', VALID_TOKEN)).toBe('UNAUTHORIZED');
  });

  it('authorizes matching Bearer token in constant time (case-insensitive scheme)', () => {
    expect(verifyBearerToken(`Bearer ${VALID_TOKEN}`, VALID_TOKEN)).toBe('AUTHORIZED');
    expect(verifyBearerToken(`bearer ${VALID_TOKEN}`, VALID_TOKEN)).toBe('AUTHORIZED');
  });
});
