import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SUPPORTED_FILE_FORMATS,
  STORAGE_WARNING_THRESHOLDS,
  buildGcsObjectKey,
  getExtensionFromFilename,
  resolveFileCategory,
} from './index.ts';

test('supported file formats cover required extensions', () => {
  const extensions = new Set(SUPPORTED_FILE_FORMATS.map((f) => f.extension));
  for (const required of [
    'jpg', 'jpeg', 'png', 'webp', 'gif',
    'mp4', 'mov', 'avi', 'mkv',
    'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv',
    'zip', 'rar',
  ]) {
    assert.ok(extensions.has(required), `Missing required extension: ${required}`);
  }
});

test('getExtensionFromFilename extracts normalized lowercase extensions', () => {
  assert.equal(getExtensionFromFilename('Report.2026.PDF'), 'pdf');
  assert.equal(getExtensionFromFilename('archive.zip'), 'zip');
  assert.equal(getExtensionFromFilename('.hiddenfile'), '');
  assert.equal(getExtensionFromFilename('noext'), '');
});

test('resolveFileCategory maps extensions to categories', () => {
  assert.equal(resolveFileCategory('jpg'), 'photo');
  assert.equal(resolveFileCategory('MP4'), 'video');
  assert.equal(resolveFileCategory('xlsx'), 'document');
  assert.equal(resolveFileCategory('rar'), 'archive');
  assert.equal(resolveFileCategory('unknown'), 'other');
});

test('buildGcsObjectKey enforces teamvault/shared/YYYY/MM/fileId layout', () => {
  const fixedDate = new Date('2026-04-09T12:00:00Z');
  assert.equal(
    buildGcsObjectKey('550e8400-e29b-41d4-a716-446655440000', fixedDate),
    'teamvault/shared/2026/04/550e8400-e29b-41d4-a716-446655440000',
  );
});

test('storage warning thresholds include 70, 85, 95, 100', () => {
  assert.deepEqual([...STORAGE_WARNING_THRESHOLDS], [70, 85, 95, 100]);
});
