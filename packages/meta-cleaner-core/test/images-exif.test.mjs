import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cleanMetadata, createDemoSample, inspectMetadata} from '../dist/index.js';
import {crc32} from '../dist/images.js';
import {jpeg} from './jpeg-fixture.mjs';

const exifSignature = Buffer.from('Exif\0\0');
const canonicalOrientation = Buffer.from('ffe100224578696600004d4d002a00000008000101120003000000010006000000000000', 'hex');
const secrets = ['Private camera make', 'Private camera model', 'Private software', '2026:12:14 07:23:59', 'Private GPS datum'];
const cleanJpeg = Buffer.concat([jpeg.subarray(0, 20), jpeg.subarray(38)]);

function jpegSegment(marker, payload) {
  const header = Buffer.from([0xff, marker, 0, 0]);
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([header, payload]);
}

function jpegWithSegment(segment) {
  return Buffer.concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)]);
}

function jpegWithExif(tiff) {
  return jpegWithSegment(jpegSegment(0xe1, Buffer.concat([exifSignature, tiff])));
}

function makeTiff(littleEndian, {orientation = 6, dateTag = 0x0132} = {}) {
  const bytes = Buffer.alloc(768);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const short = (offset, value) => view.setUint16(offset, value, littleEndian);
  const long = (offset, value) => view.setUint32(offset, value, littleEndian);
  bytes.write(littleEndian ? 'II' : 'MM');
  short(2, 42);
  long(4, 8);

  const ascii = (tag, value) => [tag, 2, value.length + 1, value + '\0'];
  const root = [ascii(0x010f, secrets[0]), ascii(0x0110, secrets[1])];
  if (orientation !== null) root.push([0x0112, 3, 1, orientation]);
  root.push(ascii(0x0131, secrets[2]));
  if (dateTag === 0x0132) root.push(ascii(dateTag, secrets[3]));
  else root.push([0x8769, 4, 1, 128]);
  root.push([0x8825, 4, 1, 160]);

  let payloadOffset = 224;
  function writeIfd(offset, entries, next = 0) {
    short(offset, entries.length);
    let entry = offset + 2;
    for (const [tag, type, count, value] of entries) {
      short(entry, tag);
      short(entry + 2, type);
      long(entry + 4, count);
      if (type === 2) {
        long(entry + 8, payloadOffset);
        payloadOffset += bytes.write(value, payloadOffset);
      } else if (type === 3) {
        short(entry + 8, value);
      } else {
        long(entry + 8, value);
      }
      entry += 12;
    }
    long(entry, next);
  }

  writeIfd(8, root, 192);
  if (dateTag !== 0x0132) writeIfd(128, [ascii(dateTag, secrets[3])]);
  writeIfd(160, [ascii(0x0012, secrets[4])]);
  writeIfd(192, [[0x0201, 4, 1, payloadOffset], [0x0202, 4, 1, jpeg.length]]);
  jpeg.copy(bytes, payloadOffset);
  return bytes.subarray(0, payloadOffset + jpeg.length);
}

function assertPrivateValuesAbsent(report) {
  const serialized = JSON.stringify(report);
  for (const secret of secrets) assert.equal(serialized.includes(secret), false);
  for (const finding of report.findings) assert.equal(finding.valuePreview, '');
}

for (const [endian, littleEndian, dateTag] of [['II', true, 0x0132], ['MM', false, 0x9003]]) {
  test(`JPEG ${endian} reports only standard EXIF properties and preserves orientation losslessly`, async () => {
    const original = jpegWithExif(makeTiff(littleEndian, {dateTag}));
    const report = await inspectMetadata(original, 'portrait.jpg');
    const [exif, comment] = report.findings;
    assert.equal(exif.key, 'EXIF');
    assert.equal(exif.label, '촬영·위치 정보 (EXIF)');
    assert.equal(exif.category, 'location');
    assert.equal(exif.severity, 'high');
    assert.deepEqual([...exif.properties].sort(), ['DateTime', 'GPS', 'Make', 'Model', 'Orientation', 'Software', 'Thumbnail']);
    assert.equal(comment.label, '이미지 주석 (COM)');
    assertPrivateValuesAbsent(report);

    const result = await cleanMetadata(original, 'portrait.jpg', {preserveOrientation: true});
    const cleaned = Buffer.from(result.cleanedData);
    assert.equal(cleaned.readUInt16BE(4), 34);
    assert.deepEqual(cleaned.subarray(2, 38), canonicalOrientation);
    assert.deepEqual(cleaned, Buffer.concat([cleanJpeg.subarray(0, 2), canonicalOrientation, cleanJpeg.subarray(2)]));
    assert.deepEqual(cleaned.subarray(cleaned.indexOf(Buffer.from([0xff, 0xda]))), jpeg.subarray(jpeg.indexOf(Buffer.from([0xff, 0xda]))));
    assert.equal(result.orientationPreserved, true);
    assert.deepEqual([...result.reportBefore.findings[0].properties].sort(), ['DateTime', 'GPS', 'Make', 'Model', 'Orientation', 'Software', 'Thumbnail']);
    assert.deepEqual([...result.removedFields[0].properties].sort(), ['DateTime', 'GPS', 'Make', 'Model', 'Software', 'Thumbnail']);
    assert.equal(result.removedFields[0].properties.includes('Orientation'), false);
    assert.deepEqual(result.reportAfter.findings, []);
    assert.deepEqual((await inspectMetadata(cleaned)).findings, []);
    const repeated = await cleanMetadata(cleaned, 'portrait.clean.jpg', {preserveOrientation: true});
    assert.equal(repeated.orientationPreserved, undefined);
    assert.deepEqual(repeated.removedFields, []);
    assert.deepEqual(repeated.cleanedData, result.cleanedData);
  });
}

test('JPEG emits no EXIF for default, absent, or invalid orientation', async () => {
  for (const orientation of [1, null, 0, 9]) {
    const result = await cleanMetadata(jpegWithExif(makeTiff(true, {orientation})), 'portrait.jpg', {preserveOrientation: true});
    assert.deepEqual(Buffer.from(result.cleanedData), cleanJpeg);
    assert.equal(result.orientationPreserved, undefined);
    assert.equal(result.reportBefore.findings[0].properties.includes('Orientation'), false);
  }
});

test('JPEG strict default and explicit false strip ordinary EXIF completely', async () => {
  const original = jpegWithExif(makeTiff(false));
  for (const options of [undefined, {preserveOrientation: false}]) {
    const result = await cleanMetadata(original, 'portrait.jpg', options);
    assert.deepEqual(Buffer.from(result.cleanedData), cleanJpeg);
    assert.equal('orientationPreserved' in result, false);
    assert.equal(result.removedFields[0].properties.includes('Orientation'), true);
    assert.deepEqual(result.reportAfter.findings, []);
  }
});

test('JPEG preserves every non-default orientation and requires a single SHORT', async () => {
  for (let orientation = 2; orientation <= 8; orientation++) {
    const result = await cleanMetadata(jpegWithExif(makeTiff(true, {orientation})), 'portrait.jpg', {preserveOrientation: true});
    const expected = Buffer.from(canonicalOrientation);
    expected[29] = orientation;
    assert.deepEqual(Buffer.from(result.cleanedData).subarray(2, 38), expected);
    assert.equal(result.orientationPreserved, true);
    assert.equal(result.reportBefore.findings[0].properties.includes('Orientation'), true);
    assert.equal(result.removedFields[0].properties.includes('Orientation'), false);
  }
  const wrongType = Buffer.from(canonicalOrientation.subarray(10));
  wrongType.writeUInt16BE(4, 12);
  const wrongCount = Buffer.from(canonicalOrientation.subarray(10));
  wrongCount.writeUInt32BE(2, 14);
  for (const malformed of [wrongType, wrongCount]) {
    const result = await cleanMetadata(jpegWithExif(malformed), 'portrait.jpg', {preserveOrientation: true});
    assert.deepEqual(Buffer.from(result.cleanedData), cleanJpeg);
    assert.equal('orientationPreserved' in result, false);
    assert.equal(result.reportBefore.findings[0].properties, undefined);
  }
});

test('only the exact canonical segment is exempt from metadata removal', async () => {
  const payload = canonicalOrientation.subarray(4);
  const nonzeroPadding = Buffer.from(payload);
  nonzeroPadding[26] = 65;
  const noncanonicalSegments = [
    jpegSegment(0xe1, Buffer.concat([payload, Buffer.from('Extra private data')])),
    jpegSegment(0xe1, nonzeroPadding),
    Buffer.concat([Buffer.from([0xff]), canonicalOrientation]),
  ];
  for (const segment of noncanonicalSegments) {
    const result = await cleanMetadata(jpegWithSegment(segment), 'portrait.jpg', {preserveOrientation: true});
    assert.equal(result.orientationPreserved, true);
    assert.deepEqual(result.reportBefore.findings[0].properties, ['Orientation']);
    assert.deepEqual(result.removedFields.map(({key}) => key), ['EXIF', 'COM']);
    assert.equal(result.removedFields[0].properties, undefined);
    assert.deepEqual(Buffer.from(result.cleanedData).subarray(2, 38), canonicalOrientation);
    assert.deepEqual(result.reportAfter.findings, []);
  }
});

test('malformed TIFF headers and IFD0 offsets yield a generic EXIF finding', async () => {
  const badHeader = Buffer.from('5a5a002a00000008', 'hex');
  const badMagic = Buffer.from('4d4d002b00000008', 'hex');
  const badOffset = Buffer.from('4d4d002affffffff', 'hex');
  const shortTable = Buffer.from('49492a0008000000ffff', 'hex');
  const missingNextIfd = canonicalOrientation.subarray(10, -4);
  for (const tiff of [Buffer.alloc(0), badHeader, badMagic, badOffset, shortTable, missingNextIfd]) {
    const result = await cleanMetadata(jpegWithExif(tiff), 'portrait.jpg', {preserveOrientation: true});
    assert.equal('orientationPreserved' in result, false);
    assert.deepEqual(result.reportBefore.findings[0], {
      key: 'EXIF', label: '촬영·위치 정보 (EXIF)', category: 'other', severity: 'medium', valuePreview: '',
    });
    assert.deepEqual(Buffer.from(result.cleanedData), cleanJpeg);
  }
});

test('out-of-bounds TIFF subdirectories keep independently verified properties private', async () => {
  const tiff = makeTiff(false, {dateTag: 0x9004});
  const exifPointer = 10 + 4 * 12 + 8;
  const nextIfd = 10 + 6 * 12;
  const valid = await inspectMetadata(jpegWithExif(tiff));
  assert.ok(valid.findings[0].properties.includes('DateTime'));
  tiff.writeUInt32BE(0xffffffff, exifPointer);
  tiff.writeUInt32BE(tiff.length - 1, nextIfd);
  const report = await inspectMetadata(jpegWithExif(tiff));
  assert.deepEqual([...report.findings[0].properties].sort(), ['GPS', 'Make', 'Model', 'Orientation', 'Software']);
  assertPrivateValuesAbsent(report);
});

test('JPEG APP1 length errors remain fail-closed', async () => {
  const data = jpegWithExif(makeTiff(true));
  data.writeUInt16BE(0xffff, 4);
  await assert.rejects(inspectMetadata(data));
  await assert.rejects(cleanMetadata(data, 'portrait.jpg', {preserveOrientation: true}));
});

test('PNG eXIf and WebP EXIF share safe property inspection', async () => {
  const tiff = makeTiff(true);
  const png = createDemoSample('cropped-thumb-png').data;
  const pngChunk = Buffer.concat([Buffer.alloc(4), Buffer.from('eXIf'), tiff, Buffer.alloc(4)]);
  pngChunk.writeUInt32BE(tiff.length);
  pngChunk.writeUInt32BE(crc32(pngChunk.subarray(4, -4)), pngChunk.length - 4);
  const pngInput = Buffer.concat([png.subarray(0, 33), pngChunk, png.subarray(33)]);

  const simpleWebp = Buffer.from('UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoQABAAAgA0JaACdLoAA5gA/u8pR8TxdvIb/6MP/xpH/GkfDmAAAA==', 'base64');
  for (const payload of [tiff, Buffer.concat([exifSignature, tiff])]) {
    const webpHeader = Buffer.from('EXIF\0\0\0\0');
    webpHeader.writeUInt32LE(payload.length, 4);
    const webp = Buffer.concat([simpleWebp.subarray(0, 12), Buffer.from('VP8X\x0a\0\0\0\x08\0\0\0\x0f\0\0\x0f\0\0'),
      simpleWebp.subarray(12), webpHeader, payload, Buffer.alloc(payload.length % 2)]);
    webp.writeUInt32LE(webp.length - 8, 4);

    for (const [input, key] of [[pngInput, 'eXIf'], [webp, 'EXIF']]) {
      const result = await cleanMetadata(input, 'photo.bin', {preserveOrientation: true});
      const [exif] = result.reportBefore.findings;
      assert.equal(exif.key, key);
      assert.equal(exif.label, '촬영·위치 정보 (EXIF)');
      assert.equal(result.orientationPreserved, undefined);
      assert.deepEqual([...exif.properties].sort(), ['DateTime', 'GPS', 'Make', 'Model', 'Orientation', 'Software', 'Thumbnail']);
      assert.deepEqual([...result.removedFields[0].properties].sort(), ['DateTime', 'GPS', 'Make', 'Model', 'Orientation', 'Software', 'Thumbnail']);
      assertPrivateValuesAbsent(result.reportBefore);
      assert.deepEqual(result.reportAfter.findings, []);
      assert.equal(Buffer.from(result.cleanedData).includes(key), false);
    }
  }
});
