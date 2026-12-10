import assert from 'node:assert/strict';
import test from 'node:test';
import { formatBytes, formatRelativeTime } from './format.ts';

test('formatBytes formats human-readable units', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024), '1.00 KB');
  assert.equal(formatBytes(1024 * 1024 * 25), '25.0 MB');
  assert.equal(formatBytes(1024 * 1024 * 1024 * 1024), '1.00 TB');
});

test('formatRelativeTime returns just now for recent timestamps', () => {
  const nowIso = new Date().toISOString();
  assert.equal(formatRelativeTime(nowIso), 'just now');
});
