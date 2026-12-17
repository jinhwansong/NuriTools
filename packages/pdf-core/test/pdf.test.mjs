import test from 'node:test';
import assert from 'node:assert/strict';
import { degrees, PDFDocument, PDFName } from 'pdf-lib';
import {
  createPdfSample, editPdfPages, inspectPdf, mergePdfs, parsePageRanges,
  MAX_PDF_BYTES, MAX_MERGE_FILES, MAX_MERGE_TOTAL_BYTES,
} from '../dist/index.js';

async function fixture(customize) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (const width of [200, 300, 400]) doc.addPage([width, 540]);
  doc.setTitle('Guide');
  doc.setAuthor('Someone');
  doc.setSubject('Test');
  doc.setKeywords(['one', 'two']);
  doc.setCreator('Editor');
  doc.setProducer('Printer');
  customize?.(doc);
  return doc.save();
}
const load = data => PDFDocument.load(data, { updateMetadata: false });
const asItem = ({ fileName, data }) => ({ name: fileName, data });

test('sample files and normalized rotations', async () => {
  const sample = await createPdfSample();
  assert.equal(sample.fileName, 'sample-guide.pdf');
  assert.deepEqual(await inspectPdf(sample.data, sample.fileName), {
    fileName: sample.fileName, originalBytes: sample.data.length, pageCount: 3, pageRotations: [0, 0, 0],
  });
  const appendix = await createPdfSample('appendix');
  assert.equal(appendix.fileName, 'sample-appendix.pdf');
  assert.equal((await inspectPdf(appendix.data)).pageCount, 2);
  const data = await fixture(doc => {
    doc.getPage(0).setRotation(degrees(-90));
    doc.getPage(1).setRotation(degrees(450));
  });
  assert.deepEqual((await inspectPdf(data)).pageRotations, [270, 90, 0]);
});

test('rejects wrong headers, truncated PDFs, invalid objects and oversized inputs', async () => {
  const data = await fixture();
  const fake = new TextEncoder().encode('%PDF-1.7\nno pages\nstartxref\n9\n%%EOF');
  const broken = await fixture(doc => doc.getPage(0).node.set(PDFName.of('Contents'), doc.context.nextRef()));
  const wrongOffset = Buffer.from(Buffer.from(data).toString('latin1').replace(/startxref\s+\d+/, 'startxref\n1'), 'latin1');
  for (const bytes of [new Uint8Array(), data.subarray(1), data.slice(0, -3), data.slice(0, 60), fake, broken, wrongOffset]) {
    await assert.rejects(inspectPdf(bytes), { message: '손상되었거나 지원하지 않는 PDF 파일입니다.' });
  }
  assert.equal(MAX_PDF_BYTES, 32 * 1024 * 1024);
  const huge = new Uint8Array(MAX_PDF_BYTES + 1);
  await assert.rejects(inspectPdf(huge), /32 MiB/);
  await assert.rejects(editPdfPages(huge, 'test.pdf', [{ pageIndex: 0 }]), /32 MiB/);
  await assert.rejects(mergePdfs([{ name: '1', data }, { name: '2', data: huge }]), /32 MiB/);
});

test('rejects encryption trailers and inline signatures on every path', async () => {
  const valid = asItem(await createPdfSample());
  const encrypted = await fixture(({ context }) => {
    context.trailerInfo.Encrypt = context.register(context.obj({ Filter: 'Standard' }));
  });
  const signed = await fixture(({ catalog, context }) => {
    catalog.set(PDFName.of('Perms'), context.obj({ DocMDP: { Type: 'Sig' } }));
  });
  for (const [data, message] of [[encrypted, /암호로 보호된 PDF/], [signed, /서명된 PDF/]]) {
    await assert.rejects(inspectPdf(data), message);
    await assert.rejects(editPdfPages(data, 'test.pdf', [{ pageIndex: 0 }]), message);
    await assert.rejects(mergePdfs([valid, { name: 'test.pdf', data }]), message);
  }
});

test('ranges are inclusive, ordered and unique by first occurrence', () => {
  assert.deepEqual(parsePageRanges(' 3 ', 3), [2]);
  assert.deepEqual(parsePageRanges('1-3, 5, 7 - 6, 1, 6-4', 7), [0, 1, 2, 4, 6, 5, 3]);
  assert.deepEqual(parsePageRanges('1, 3-4', 4), [0, 2, 3]);
  for (const expression of ['', ' ', '0', '1-0', '1-5', '5-1', '1,,2', ',1', '1,', '-1', '1-', '1--2', '2-1-3', '1.5', 'a', '1e1', '1 2']) {
    assert.throws(() => parsePageRanges(expression, 4), error => error instanceof RangeError && /쪽/.test(error.message));
  }
  assert.throws(() => parsePageRanges('1', 0), RangeError);
});

test('merge preserves page order and sizes, byte counts and input bytes', async () => {
  const a = asItem(await createPdfSample());
  const b = asItem(await createPdfSample('appendix'));
  const originals = [a.data.slice(), b.data.slice()];
  const result = await mergePdfs([b, a]);
  assert.equal(result.fileName, 'sample-appendix.merged.pdf');
  assert.equal(result.pageCount, 5);
  assert.equal(result.originalBytes, a.data.length + b.data.length);
  assert.equal(result.outputBytes, result.data.length);
  const doc = await load(result.data);
  assert.deepEqual(doc.getPages().map(page => [page.getWidth(), page.getHeight()]),
    [[720, 540], [720, 540], [540, 720], [540, 720], [540, 720]]);
  assert.deepEqual([a.data, b.data], originals);
});

test('merge checks counts and total bytes before parsing', async () => {
  assert.equal(MAX_MERGE_FILES, 20);
  assert.equal(MAX_MERGE_TOTAL_BYTES, 96 * 1024 * 1024);
  const item = asItem(await createPdfSample());
  for (const count of [0, 1, 21]) await assert.rejects(mergePdfs(Array(count).fill(item)), /20개/);
  const full = { name: 'large.pdf', data: new Uint8Array(MAX_PDF_BYTES) };
  await assert.rejects(mergePdfs([full, full, full, item]), /96 MiB/);
});

test('edit removes, reorders and extracts without changing input', async () => {
  const data = await fixture();
  const original = data.slice();
  const result = await editPdfPages(data, 'guide.v2.PDF', [{ pageIndex: 2 }, { pageIndex: 0 }]);
  assert.equal(result.fileName, 'guide.v2.edited.pdf');
  assert.equal(result.pageCount, 2);
  assert.equal(result.originalBytes, original.length);
  assert.equal(result.outputBytes, result.data.length);
  assert.deepEqual((await load(result.data)).getPages().map(p => p.getWidth()), [400, 200]);
  const one = await editPdfPages(data, 'one.pdf', [{ pageIndex: 1 }]);
  assert.equal((await inspectPdf(one.data)).pageCount, 1);
  assert.equal((await load(one.data)).getPage(0).getWidth(), 300);
  assert.deepEqual(data, original);
});

test('edit adds clockwise rotations to existing angles and wraps at 360', async () => {
  const data = await fixture(doc => doc.getPage(2).setRotation(degrees(270)));
  const plan = [90, 180, 270, 90].map((rotateDelta, i) => ({ pageIndex: [0, 1, 0, 2][i], rotateDelta }));
  const result = await editPdfPages(data, 'rotate.pdf', plan);
  assert.deepEqual((await inspectPdf(result.data)).pageRotations, [90, 180, 270, 0]);
});

test('edit rejects empty plans, invalid indices and invalid rotations', async () => {
  const data = await fixture();
  await assert.rejects(editPdfPages(data, 'a.pdf', []), /한 쪽/);
  for (const pageIndex of [-1, 3, 0.5, NaN]) {
    await assert.rejects(editPdfPages(data, 'a.pdf', [{ pageIndex: 0 }, { pageIndex }]), /쪽 번호/);
  }
  await assert.rejects(editPdfPages(data, 'a.pdf', [{ pageIndex: 0, rotateDelta: 45 }]), /회전/);
});

test('merge and edit keep first basic Info fields unless stripping is requested', async () => {
  const data = await fixture();
  const second = asItem(await createPdfSample());
  const fields = doc => [doc.getTitle(), doc.getAuthor(), doc.getSubject(), doc.getKeywords(), doc.getCreator(), doc.getProducer()];
  const expected = fields(await load(data));
  for (const run of [
    options => mergePdfs([{ name: 'a.pdf', data }, second], options),
    options => editPdfPages(data, 'a.pdf', [{ pageIndex: 1 }], options),
  ]) {
    assert.deepEqual(fields(await load((await run()).data)), expected);
    assert.deepEqual(fields(await load((await run({ stripMetadata: true })).data)), Array(6).fill(undefined));
  }
});
