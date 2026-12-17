import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import { degrees, PDFDocument, PDFName } from 'pdf-lib';
import {
  createPdfSample,
  inspectPdf,
  MAX_PDF_BYTES,
  MAX_SPLIT_PAGES,
  PdfError,
  splitPdfToZip,
} from '../dist/index.js';

async function fixture(customize, pageSpecs = [[200, 540], [300, 540], [400, 620]]) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (const [width, height] of pageSpecs) doc.addPage([width, height]);
  doc.setTitle('Guide');
  doc.setAuthor('Someone');
  doc.setSubject('Test');
  doc.setKeywords(['one', 'two']);
  doc.setCreator('Editor');
  doc.setProducer('Printer');
  customize?.(doc);
  return doc.save();
}

const loadPdf = data => PDFDocument.load(data, { updateMetadata: false });

test('splits a 3-page PDF into a deterministic uncompressed fixed-date ZIP preserving sizes, rotations, and input bytes', async () => {
  const data = await fixture(doc => {
    doc.getPage(0).setRotation(degrees(-90));
    doc.getPage(1).setRotation(degrees(180));
    doc.getPage(2).setRotation(degrees(450));
  });
  const original = data.slice();

  const result = await splitPdfToZip(data, 'sample-guide.pdf');
  const repeated = await splitPdfToZip(data, 'sample-guide.pdf');

  assert.equal(result.fileName, 'sample-guide.pages.zip');
  assert.equal(result.pageCount, 3);
  assert.equal(result.originalBytes, original.byteLength);
  assert.equal(result.outputBytes, result.data.byteLength);
  assert.deepEqual(result.data, repeated.data);
  assert.deepEqual(data, original);

  // Verify uncompressed storage (method 0) and fixed DOS timestamp 2000-01-01 00:00:00.
  const header = new DataView(result.data.buffer, result.data.byteOffset, result.data.byteLength);
  assert.equal(header.getUint16(8, true), 0);
  assert.equal(header.getUint16(10, true), 0);
  assert.equal(header.getUint16(12, true), ((2000 - 1980) << 9) | (1 << 5) | 1);

  const entries = unzipSync(result.data);
  assert.deepEqual(Object.keys(entries), [
    'sample-guide-p01.pdf',
    'sample-guide-p02.pdf',
    'sample-guide-p03.pdf',
  ]);

  const expectedSizes = [[200, 540], [300, 540], [400, 620]];
  const expectedRotations = [270, 180, 90];
  const entryNames = Object.keys(entries);
  for (let i = 0; i < entryNames.length; i++) {
    const entryName = entryNames[i];
    const pageBytes = entries[entryName];
    const inspected = await inspectPdf(pageBytes, entryName);
    assert.equal(inspected.pageCount, 1);
    assert.deepEqual(inspected.pageRotations, [expectedRotations[i]]);
    const doc = await loadPdf(pageBytes);
    assert.deepEqual([doc.getPage(0).getWidth(), doc.getPage(0).getHeight()], expectedSizes[i]);
  }
});

test('split honors stripMetadata true vs false on every split page', async () => {
  const data = await fixture();
  const fields = doc => [
    doc.getTitle(),
    doc.getAuthor(),
    doc.getSubject(),
    doc.getKeywords(),
    doc.getCreator(),
    doc.getProducer(),
  ];
  const expected = fields(await loadPdf(data));

  for (const options of [undefined, { stripMetadata: false }]) {
    const result = await splitPdfToZip(data, 'guide.pdf', options);
    const entries = unzipSync(result.data);
    for (const pageBytes of Object.values(entries)) {
      assert.deepEqual(fields(await loadPdf(pageBytes)), expected);
    }
  }

  const stripped = await splitPdfToZip(data, 'guide.pdf', { stripMetadata: true });
  const strippedEntries = unzipSync(stripped.data);
  for (const pageBytes of Object.values(strippedEntries)) {
    assert.deepEqual(fields(await loadPdf(pageBytes)), Array(6).fill(undefined));
  }
});

test('sanitizes Korean, Windows-unsafe, device, fallback, and overlong filenames within 255 UTF-8 bytes', async () => {
  const sample = await createPdfSample('appendix'); // 2 pages

  const cases = [
    ['../비공개/한글 보고서.PDF', '한글 보고서'],
    ['한글'.normalize('NFD') + '.pdf', '한글'],
    ['C:\\private\\CON.pdf', '_CON'],
    ['\\\\server\\share\\NUL.pdf', '_NUL'],
    ['C:\\dir\\COM¹.pdf', '_COM¹'],
    ['LPT2 .pdf.  ', '_LPT2'],
    ['/var/tmp/a<b>c:d"e|f?g*\u0000\u001f\u007f.pdf', 'a_b_c_d_e_f_g____'],
    ['../..', 'document'],
    ['.pdf', 'document'],
    ['   . . .pdf', 'document'],
    ['', 'document'],
    [undefined, 'document'],
  ];

  for (const [inputName, expectedStem] of cases) {
    const result = await splitPdfToZip(sample.data, inputName);
    assert.equal(result.fileName, `${expectedStem}.pages.zip`, String(inputName));
    const entries = unzipSync(result.data);
    assert.deepEqual(Object.keys(entries), [
      `${expectedStem}-p01.pdf`,
      `${expectedStem}-p02.pdf`,
    ]);
  }

  const longKorean = '한'.repeat(100) + '📷.pdf';
  const longResult = await splitPdfToZip(sample.data, longKorean);
  assert.ok(longResult.fileName.endsWith('.pages.zip'));
  assert.ok(Buffer.byteLength(longResult.fileName, 'utf8') <= 255);
  const longEntries = Object.keys(unzipSync(longResult.data));
  assert.equal(longEntries.length, 2);
  for (const entry of longEntries) {
    assert.ok(Buffer.byteLength(entry, 'utf8') <= 255);
    assert.match(entry, /^한+-p0[12]\.pdf$/u);
  }
});

test('enforces split page bounds (2..100) and zero-pads 100-page splits to 3 digits', async () => {
  assert.equal(MAX_SPLIT_PAGES, 100);

  const onePage = await fixture(undefined, [[200, 300]]);
  await assert.rejects(
    splitPdfToZip(onePage, 'one.pdf'),
    error => error instanceof PdfError && error.code === 'splitCount',
  );

  const tooMany = await fixture(undefined, Array.from({ length: MAX_SPLIT_PAGES + 1 }, () => [200, 300]));
  await assert.rejects(
    splitPdfToZip(tooMany, 'many.pdf'),
    error => error instanceof PdfError && error.code === 'splitCount',
  );

  const maxPages = await fixture(undefined, Array.from({ length: MAX_SPLIT_PAGES }, () => [200, 300]));
  const result = await splitPdfToZip(maxPages, 'hundred.pdf');
  assert.equal(result.pageCount, 100);
  const names = Object.keys(unzipSync(result.data));
  assert.equal(names.length, 100);
  assert.equal(names[0], 'hundred-p001.pdf');
  assert.equal(names[9], 'hundred-p010.pdf');
  assert.equal(names[99], 'hundred-p100.pdf');
});

test('rejects encrypted, signed, oversized, and corrupt PDFs with matching PdfError codes', async () => {
  const valid = await fixture();
  const encrypted = await fixture(({ context }) => {
    context.trailerInfo.Encrypt = context.register(context.obj({ Filter: 'Standard' }));
  });
  const signed = await fixture(({ catalog, context }) => {
    catalog.set(PDFName.of('Perms'), context.obj({ DocMDP: { Type: 'Sig' } }));
  });
  const broken = await fixture(doc => doc.getPage(0).node.set(PDFName.of('Contents'), doc.context.nextRef()));
  const oversized = new Uint8Array(MAX_PDF_BYTES + 1);

  await assert.rejects(
    splitPdfToZip(encrypted, 'enc.pdf'),
    error => error instanceof PdfError && error.code === 'encrypted',
  );
  await assert.rejects(
    splitPdfToZip(signed, 'sig.pdf'),
    error => error instanceof PdfError && error.code === 'signed',
  );
  await assert.rejects(
    splitPdfToZip(oversized, 'huge.pdf'),
    error => error instanceof PdfError && error.code === 'oversized',
  );
  for (const corrupt of [new Uint8Array(), valid.subarray(1), valid.slice(0, -3), broken]) {
    await assert.rejects(
      splitPdfToZip(corrupt, 'bad.pdf'),
      error => error instanceof PdfError && error.code === 'invalid',
    );
  }
});

test('splitPdfToZip honors optional page plan (selection, order, and rotation) without leaking excluded pages', async () => {
  const data = await fixture(undefined, [[200, 500], [300, 500], [400, 500]]);
  const result = await splitPdfToZip(data, 'filtered.pdf', {
    stripMetadata: true,
    plan: [
      { pageIndex: 2, rotateDelta: 90 },
      { pageIndex: 0, rotateDelta: 180 },
    ],
  });
  assert.equal(result.pageCount, 2);
  const entries = unzipSync(result.data);
  assert.deepEqual(Object.keys(entries), ['filtered-p01.pdf', 'filtered-p02.pdf']);
  const first = await loadPdf(entries['filtered-p01.pdf']);
  const second = await loadPdf(entries['filtered-p02.pdf']);
  assert.equal(first.getPage(0).getWidth(), 400);
  assert.equal(first.getPage(0).getRotation().angle, 90);
  assert.equal(second.getPage(0).getWidth(), 200);
  assert.equal(second.getPage(0).getRotation().angle, 180);
  await assert.rejects(
    splitPdfToZip(data, 'filtered.pdf', { plan: [{ pageIndex: 0 }] }),
    error => error instanceof PdfError && error.code === 'splitCount',
  );
  await assert.rejects(
    splitPdfToZip(data, 'filtered.pdf', { plan: [{ pageIndex: 0 }, { pageIndex: 9 }] }),
    error => error instanceof PdfError && error.code === 'bounds',
  );
});
