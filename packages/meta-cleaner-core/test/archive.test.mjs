import assert from 'node:assert/strict';
import test from 'node:test';
import {unzipSync} from 'fflate';
import {archiveCopies} from '../dist/archive.js';

test('stores cleaned bytes unchanged with fixed timestamps and Korean names', () => {
  const copies = [
    {name: '한글 보고서.clean.hwpx', data: Uint8Array.of(0xff, 0, 3, 0x9a)},
    {name: '사진.clean.jpg', data: Uint8Array.of(0xff, 0xd8, 0xff, 0xd9)},
  ];
  const zip = archiveCopies(copies);
  assert.deepEqual(archiveCopies(copies), zip);
  const extracted = unzipSync(zip);
  assert.deepEqual(Object.keys(extracted), copies.map(copy => copy.name));
  for (const {name, data} of copies) assert.deepEqual(extracted[name], data);

  const header = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  assert.equal(header.getUint16(8, true), 0);
  assert.equal(header.getUint16(10, true), 0);
  assert.equal(header.getUint16(12, true), ((2000 - 1980) << 9) | (1 << 5) | 1);
});

test('disambiguates case, normalization and existing numeric suffixes', () => {
  const names = ['한글.clean.PDF', '한글 (2).clean.pdf', '한글'.normalize('NFD') + '.CLEAN.pdf', '한글.clean.pdf'];
  const extracted = unzipSync(archiveCopies(names.map((name, i) => ({name, data: Uint8Array.of(i)}))));
  assert.deepEqual(Object.keys(extracted), [
    '한글.clean.PDF', '한글 (2).clean.pdf', '한글 (3).CLEAN.pdf', '한글 (4).clean.pdf',
  ]);
  assert.deepEqual(Object.values(extracted).map(data => data[0]), [0, 1, 2, 3]);
});

test('writes flat names without Windows device names, path syntax or trailing dots', () => {
  const names = [
    '../비공개/보고서.clean.pdf',
    '\\\\server\\share\\NUL.clean.pdf',
    'C:\\private\\COM¹.clean.jpg',
    'LPT2 .clean.png.  ',
    '/var/tmp/a:b*?\u0000.clean.webp',
    '../a_b___.clean.webp',
    '../..',
    '.clean.pdf',
  ];
  const extracted = unzipSync(archiveCopies(names.map((name, i) => ({name, data: Uint8Array.of(i)}))));
  assert.deepEqual(Object.keys(extracted), [
    '보고서.clean.pdf', '_NUL.clean.pdf', '_COM¹.clean.jpg', '_LPT2 .clean.png',
    'a_b___.clean.webp', 'a_b___ (2).clean.webp', 'copy', 'copy.clean.pdf',
  ]);
  assert.deepEqual(Object.values(extracted).map(data => data[0]), [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('keeps long Unicode entry names within 255 UTF-8 bytes and retains the clean extension', () => {
  const clipped = '한'.repeat(100);
  const copies = [
    {name: clipped + '앞.clean.docx', data: Uint8Array.of(1)},
    {name: clipped + '뒤.clean.docx', data: Uint8Array.of(2)},
    {name: '사진📷.clean.jpg', data: Uint8Array.of(3)},
  ];
  const extracted = unzipSync(archiveCopies(copies));
  const [first, second, third] = Object.keys(extracted);
  assert.match(first, /^한+\.clean\.docx$/u);
  assert.match(second, /^한+ \(2\)\.clean\.docx$/u);
  assert.equal(third, copies[2].name);
  assert.ok(Buffer.byteLength(first, 'utf8') <= 255);
  assert.ok(Buffer.byteLength(second, 'utf8') <= 255);
  assert.deepEqual(Object.values(extracted).map(data => data[0]), [1, 2, 3]);
});

test('requires one to twenty copies and rejects more than 96 MiB in total', () => {
  assert.throws(() => archiveCopies([]), /20/);
  const small = {name: '사진.clean.jpg', data: Uint8Array.of(0)};
  assert.equal(Object.keys(unzipSync(archiveCopies(Array(20).fill(small)))).length, 20);
  assert.throws(() => archiveCopies(Array(21).fill(small)), /20/);

  const large = {name: '보고서.clean.pdf', data: new Uint8Array(5 * 1024 * 1024)};
  const oneOver = {name: '마지막.clean.jpg', data: new Uint8Array(1024 * 1024 + 1)};
  assert.throws(() => archiveCopies([...Array(19).fill(large), oneOver]), /96 MiB/);
});
