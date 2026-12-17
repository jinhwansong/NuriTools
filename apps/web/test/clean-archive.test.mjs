import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, unzipSync, zipSync } from 'fflate';
import {
  createCleanZip, createDemoRiskyZip, inspectZipArchive, MAX_ARCHIVE_BYTES, MAX_ARCHIVE_FILES,
} from '../src/tools/clean-archive.ts';

const text = new TextDecoder();
const zipWith = (name, data = 'file') => zipSync({ [name]: strToU8(data) }, { level: 0 });
const viewOf = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const centralAt = (bytes, view) => view.getUint32(bytes.length - 6, true);

test('normalizes decomposed Korean filenames while preserving file data', () => {
  const raw = '한글 문서.txt'.normalize('NFD');
  const zip = inspectZipArchive(zipWith(raw, '본문'));
  assert.equal(zip.entries[0].originalName, raw);
  assert.equal(zip.entries[0].name, '한글 문서.txt');
  assert.equal(zip.entries[0].encodingFixed, 'nfd');
  assert.equal(zip.fixedCount, 1);
  assert.equal(text.decode(zip.extractEntry(0)), '본문');
});

test('recovers Korean CP949 bytes only when the UTF-8 flag is clear', () => {
  const bytes = createDemoRiskyZip();
  const archive = inspectZipArchive(bytes);
  const entry = archive.entries.find(entry => entry.encodingFixed === 'cp949');
  assert.equal(entry.name, '안내.txt');
  assert.notEqual(entry.originalName, entry.name);
  assert.equal(text.decode(archive.extractEntry(entry.id)), '파일명 복원 예시');

  const view = viewOf(bytes);
  const first = centralAt(bytes, view);
  const second = first + 46 + view.getUint16(first + 28, true);
  view.setUint16(second + 8, 0x800, true);
  assert.throws(() => inspectZipArchive(bytes), { code: 'invalid' });
});

test('blocks disguised executables and single-extension executables', () => {
  for (const [name, issue] of [['청구서.pdf.exe', 'doubleExt'], ['사진.jpg.SCR', 'doubleExt'],
    ['안내.hwp.bat', 'doubleExt'], ['installer.exe', 'executable']]) {
    const archive = inspectZipArchive(zipWith(name));
    assert.equal(archive.entries[0].risk, 'danger');
    assert.ok(archive.entries[0].issues.includes(issue));
    assert.throws(() => archive.extractEntry(0), { code: 'unsupported' });
  }
});

test('blocks parent traversal, root paths and drive prefixes', () => {
  for (const name of ['../escape.txt', '/absolute.txt', 'C:drive.txt', 'folder\\..\\file.txt', '\\root.txt']) {
    const archive = inspectZipArchive(zipWith(name));
    assert.equal(archive.entries[0].risk, 'danger', name);
    assert.ok(archive.entries[0].issues.includes('zipSlip'), name);
  }
});

test('flags macro-enabled Office documents and omits them from the rebuilt ZIP', () => {
  const archive = inspectZipArchive(zipSync({ 'sheet.xlsm': strToU8('macro'), 'notes.txt': strToU8('safe') }));
  assert.equal(archive.warnCount, 1);
  assert.equal(archive.entries[0].risk, 'warn');
  assert.deepEqual(archive.entries[0].issues, ['hiddenMacro']);
  assert.deepEqual(Object.keys(unzipSync(archive.rebuildCleanZip())), ['notes.txt']);
});

test('rejects excessive declared compression ratios and total expansion before extraction', () => {
  for (const size of [11 * 1024 * 1024, MAX_ARCHIVE_BYTES + 1]) {
    const bytes = zipWith('sized.txt', 'tiny');
    const view = viewOf(bytes);
    view.setUint32(centralAt(bytes, view) + 24, size, true);
    assert.throws(() => inspectZipArchive(bytes), { code: 'bomb' });
  }
});

test('rejects central and local declarations that disagree', () => {
  const bytes = zipWith('same.txt');
  bytes[30] = 'g'.charCodeAt(0);
  assert.throws(() => inspectZipArchive(bytes), { code: 'invalid' });
});

test('stops decompression when actual output exceeds the declared size', () => {
  const bytes = zipSync({ 'notes.txt': strToU8('note '.repeat(2000)) }, { level: 6 });
  const view = viewOf(bytes);
  view.setUint32(22, 16, true);
  view.setUint32(centralAt(bytes, view) + 24, 16, true);
  assert.throws(() => inspectZipArchive(bytes).extractEntry(0), { code: 'bomb' });
});

test('checks the integrity of extracted file data', () => {
  const bytes = zipWith('file.txt');
  bytes[30 + 'file.txt'.length] ^= 1;
  assert.throws(() => inspectZipArchive(bytes).extractEntry(0), { code: 'invalid' });
});

test('creates deterministic flat ZIPs with unique NFC names and selectable compression', () => {
  const files = [
    { name: 'folder/한글.txt'.normalize('NFD'), data: strToU8('first '.repeat(100)) },
    { name: '\\folder\\한글.TXT', data: strToU8('second') },
    { name: 'CON.txt', data: strToU8('third') },
  ];
  const stored = createCleanZip(files, 0);
  const compressed = createCleanZip(files, 6);
  assert.deepEqual(compressed, createCleanZip(files));
  assert.ok(compressed.length < stored.length);
  assert.deepEqual(Object.keys(unzipSync(compressed)), ['한글.txt', '한글 (2).TXT', '_CON.txt']);
  assert.deepEqual(unzipSync(compressed)['한글.txt'], files[0].data);
  const archive = inspectZipArchive(compressed);
  assert.equal(archive.dangerCount, 0);
  assert.equal(archive.fixedCount, 0);
  assert.deepEqual(archive.extractEntry(0), files[0].data);
  assert.equal(viewOf(compressed).getUint16(12, true), 0x2821);
});

test('honors the file count limit when creating or reading ZIPs', () => {
  const files = Array.from({ length: MAX_ARCHIVE_FILES + 1 }, (_, index) => ({
    name: index + '.txt', data: new Uint8Array(),
  }));
  assert.throws(() => createCleanZip(files), { code: 'count' });
  const record = Object.fromEntries(files.map(({ name, data }) => [name, data]));
  assert.throws(() => inspectZipArchive(zipSync(record)), { code: 'count' });
});

test('demo ZIP roundtrips both repaired files and excludes the inert disguised example', () => {
  const archive = inspectZipArchive(createDemoRiskyZip());
  assert.equal(archive.entries.length, 3);
  assert.equal(archive.fixedCount, 2);
  assert.equal(archive.dangerCount, 1);
  assert.equal(archive.warnCount, 0);
  const clean = inspectZipArchive(archive.rebuildCleanZip());
  assert.deepEqual(clean.entries.map(entry => entry.name), ['한글 메모.txt', '안내.txt']);
  assert.equal(clean.fixedCount, 0);
  assert.equal(clean.warnCount + clean.dangerCount, 0);
  assert.deepEqual(clean.extractEntry(0), archive.extractEntry(0));
  assert.deepEqual(clean.extractEntry(1), archive.extractEntry(1));
});
