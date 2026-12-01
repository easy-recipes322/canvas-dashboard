import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateApiKey,
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  signRenderJobToken,
  verifyRenderJobToken,
  sanitizeUserFolderId,
  isValidEmail,
} from './utils/auth';

test('password hashing uses unique salts and verifies correctly', () => {
  const hash1 = hashPassword('super-secret-password');
  const hash2 = hashPassword('super-secret-password');

  assert.ok(hash1.startsWith('scrypt$'));
  assert.notEqual(hash1, hash2, 'Each hash must use a unique random salt');
  assert.equal(verifyPassword('super-secret-password', hash1), true);
  assert.equal(verifyPassword('super-secret-password', hash2), true);
  assert.equal(verifyPassword('wrong-password', hash1), false);
  assert.equal(verifyPassword('super-secret-password', 'invalid-hash-format'), false);
});

test('API keys are ck_-prefixed, long, and unique', () => {
  const k1 = generateApiKey();
  const k2 = generateApiKey();
  assert.ok(k1.startsWith('ck_'));
  assert.ok(k2.startsWith('ck_'));
  assert.ok(k1.length >= 40);
  assert.notEqual(k1, k2);
});

test('session JWT sign/verify rejects tampered tokens', () => {
  const token = signSessionToken({ id: 'user-1', email: 'a@example.com', role: 'admin' });
  const verified = verifySessionToken(token);
  assert.ok(verified);
  assert.equal(verified.sub, 'user-1');
  assert.equal(verified.email, 'a@example.com');
  assert.equal(verified.role, 'admin');

  // Tamper payload
  const parts = token.split('.');
  const tampered = `${parts[0]}.${Buffer.from(JSON.stringify({ sub: 'user-2', role: 'admin' })).toString('base64url')}.${parts[2]}`;
  assert.equal(verifySessionToken(tampered), null);
  assert.equal(verifySessionToken('not.a.jwt'), null);
});

test('render job token is strictly scoped to a specific jobId', () => {
  const token = signRenderJobToken('job-123', 'user-abc');
  const ok = verifyRenderJobToken(token, 'job-123');
  assert.ok(ok);
  assert.equal(ok.jobId, 'job-123');
  assert.equal(ok.userId, 'user-abc');

  // Wrong jobId must fail
  assert.equal(verifyRenderJobToken(token, 'job-999'), null);
});

test('sanitizeUserFolderId prevents traversal and validates emails', () => {
  assert.equal(sanitizeUserFolderId('../etc/passwd'), 'etcpasswd');
  assert.equal(sanitizeUserFolderId('550e8400-e29b-41d4-a716-446655440000'), '550e8400-e29b-41d4-a716-446655440000');
  assert.equal(isValidEmail('user@example.com'), true);
  assert.equal(isValidEmail('not-an-email'), false);
});
