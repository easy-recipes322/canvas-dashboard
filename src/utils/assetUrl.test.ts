import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAssetUrl } from './assetUrl';

test('resolveAssetUrl normalizes localhost, relative, and external URLs safely', () => {
  assert.equal(resolveAssetUrl('/uploads/abc.png'), '/uploads/abc.png');
  assert.equal(resolveAssetUrl('uploads/abc.png'), '/uploads/abc.png');
  assert.equal(resolveAssetUrl('http://localhost:3001/uploads/abc.png'), '/uploads/abc.png');
  assert.equal(resolveAssetUrl('http://localhost:3000/uploads/my-font.ttf'), '/uploads/my-font.ttf');
  assert.equal(resolveAssetUrl('http://127.0.0.1:3001/api/uploads/logo.svg'), '/uploads/logo.svg');
  assert.equal(resolveAssetUrl('api/uploads/photo.jpg'), '/uploads/photo.jpg');
  assert.equal(resolveAssetUrl('https://cdn.example.com/pic.webp'), 'https://cdn.example.com/pic.webp');
  assert.equal(resolveAssetUrl('data:image/png;base64,AAA='), 'data:image/png;base64,AAA=');
  assert.equal(resolveAssetUrl(''), '');
  assert.equal(resolveAssetUrl(null), '');
});
