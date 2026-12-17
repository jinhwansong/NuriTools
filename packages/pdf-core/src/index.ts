import type { PDFDocument, PDFPage } from 'pdf-lib';
import { PdfError, type PageEdit, type PdfInspection, type PdfOptions, type PdfResult, type PdfSplitOptions, type Rotation } from './types.js';

export * from './types.js';

export const MAX_PDF_BYTES = 32 * 1024 * 1024;
export const MAX_MERGE_FILES = 20;
export const MAX_MERGE_TOTAL_BYTES = 96 * 1024 * 1024;
export const MAX_SPLIT_PAGES = 100;

const MAX_ENTRY_NAME_BYTES = 255;
const encoder = new TextEncoder();
const windowsDevice = /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])$/i;

function fitUtf8(value: string, byteLimit: number): string {
  const { read } = encoder.encodeInto(value, new Uint8Array(byteLimit));
  return value.slice(0, read);
}

function sanitizeSplitStem(fileName: string, digits: number): string {
  const basename = fileName.slice(Math.max(fileName.lastIndexOf('/'), fileName.lastIndexOf('\\')) + 1);
  const safe = basename
    .normalize('NFC')
    .replace(/[<>:"|?*\u0000-\u001f\u007f\uD800-\uDFFF]/gu, '_')
    .trimStart()
    .replace(/[ .]+$/u, '');
  let stem = safe.replace(/\.pdf$/i, '').trimStart().replace(/[ .]+$/u, '') || 'document';
  if (windowsDevice.test(stem.split('.', 1)[0].trimEnd())) stem = '_' + stem;
  const maxSuffixBytes = Math.max(`-p${'0'.repeat(digits)}.pdf`.length, '.pages.zip'.length);
  return fitUtf8(stem, MAX_ENTRY_NAME_BYTES - maxSuffixBytes).replace(/[ .]+$/u, '') || 'document';
}

export async function splitPdfToZip(bytes: Uint8Array, fileName = 'document.pdf', options?: PdfSplitOptions): Promise<PdfResult> {
  return checked(async () => {
    const doc = await load(bytes);
    const sourcePages = doc.getPageCount();
    const plan: readonly PageEdit[] = options?.plan ?? Array.from({ length: sourcePages }, (_, pageIndex) => ({ pageIndex, rotateDelta: 0 }));
    if (plan.length < 2 || plan.length > MAX_SPLIT_PAGES) throw new PdfError('splitCount');
    for (const { pageIndex, rotateDelta = 0 } of plan) {
      if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= sourcePages) throw new PdfError('bounds');
      if (![0, 90, 180, 270].includes(rotateDelta)) throw new PdfError('rotation');
    }
    const { degrees } = await import('pdf-lib');
    const pageCount = plan.length;
    const digits = Math.max(2, String(pageCount).length);
    const stem = sanitizeSplitStem(fileName, digits);
    const entries: Record<string, Uint8Array> = Object.create(null);
    let totalBytes = 0;
    for (let i = 0; i < pageCount; i++) {
      const target = await createCopy(doc, options);
      const [page] = await target.copyPages(doc, [plan[i].pageIndex]);
      const delta = plan[i].rotateDelta ?? 0;
      if (delta) page.setRotation(degrees((rotation(page) + delta) % 360));
      target.addPage(page);
      const pageBytes = await target.save({ addDefaultPage: false });
      totalBytes += pageBytes.byteLength;
      if (totalBytes > MAX_MERGE_TOTAL_BYTES) throw new PdfError('total');
      entries[`${stem}-p${String(i + 1).padStart(digits, '0')}.pdf`] = pageBytes;
    }
    const { zipSync } = await import('fflate');
    const data = zipSync(entries, { level: 0, mtime: new Date(2000, 0, 1) });
    return {
      fileName: stem + '.pages.zip',
      data,
      pageCount,
      originalBytes: bytes.byteLength,
      outputBytes: data.byteLength,
    };
  });
}

/** One-based inclusive ranges in either direction. Keep only the first occurrence of each page. */
export function parsePageRanges(expression: string, pageCount: number): number[] {
  if (!Number.isSafeInteger(pageCount) || pageCount < 1) throw new PdfError('bounds');
  const indices = new Set<number>();
  for (const token of expression.split(',')) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token.trim());
    if (!match) throw new PdfError('range');
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (Math.min(start, end) < 1 || Math.max(start, end) > pageCount) throw new PdfError('bounds');
    const step = start <= end ? 1 : -1;
    for (let i = start; i !== end + step; i += step) indices.add(i - 1);
  }
  return [...indices];
}

function validateSize(bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array)) throw new PdfError('invalid');
  if (bytes.byteLength > MAX_PDF_BYTES) throw new PdfError('oversized');
}

function rotation(page: PDFPage): Rotation {
  const angle = page.getRotation().angle;
  if (!Number.isSafeInteger(angle) || angle % 90 !== 0) throw new PdfError('invalid');
  return ((angle % 360 + 360) % 360) as Rotation;
}

// pdf-lib can recover pages from a truncated file. Require a complete PDF envelope first.
async function load(bytes: Uint8Array) {
  validateSize(bytes);
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') throw new PdfError('invalid');
  const decoder = new TextDecoder();
  const trailer = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(decoder.decode(bytes.subarray(-1024)));
  const offset = Number(trailer?.[1]);
  if (!(offset > 0 && offset < bytes.length)) throw new PdfError('invalid');
  // The offset must point to either a cross-reference table or a stream object.
  if (!/^(?:xref\s|\d+\s+\d+\s+obj\b)/.test(decoder.decode(bytes.subarray(offset, offset + 64)))) {
    throw new PdfError('invalid');
  }

  const { PDFDocument, EncryptedPDFError, PDFName, PDFDict, PDFArray, PDFStream } = await import('pdf-lib');
  const doc = await PDFDocument.load(bytes, {
    ignoreEncryption: false, updateMetadata: false, throwOnInvalidObject: true,
  }).catch(error => {
    // The 1.17.1 ES5 build loses the Error subclass prototype.
    const encrypted = error instanceof Error && error.message === new EncryptedPDFError().message;
    throw new PdfError(encrypted ? 'encrypted' : 'invalid');
  });
  const ctx = doc.context;
  if (ctx.trailerInfo.Encrypt) throw new PdfError('encrypted');

  // Also check inline signature dictionaries. Indirect objects are already in the queue.
  const pending = ctx.enumerateIndirectObjects().map(([, obj]) => obj);
  const sig = PDFName.of('Sig');
  while (pending.length) {
    const obj = pending.pop();
    if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i++) pending.push(obj.get(i));
    }
    const dict = obj instanceof PDFStream ? obj.dict : obj;
    if (!(dict instanceof PDFDict)) continue;
    const type = ctx.lookup(dict.get(PDFName.of('Type')));
    if (type === sig || type === PDFName.of('DocTimeStamp') || dict.has(PDFName.of('ByteRange')) ||
        ctx.lookup(dict.get(PDFName.of('FT'))) === sig) throw new PdfError('signed');
    if (obj instanceof PDFStream) {
      const filter = ctx.lookup(dict.get(PDFName.of('Filter')));
      const crypt = PDFName.of('Crypt');
      if (filter === crypt || (filter instanceof PDFArray && filter.asArray().some(f => ctx.lookup(f) === crypt))) {
        throw new PdfError('encrypted');
      }
    }
    for (const value of dict.values()) pending.push(value);
  }
  if (!doc.getPageCount() || doc.catalog.Pages().Count().asNumber() !== doc.getPageCount()) {
    throw new PdfError('invalid');
  }
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    if (!(width > 0 && height > 0)) throw new PdfError('invalid');
    if (page.node.has(PDFName.of('Contents'))) {
      const contents = page.node.Contents();
      if (contents instanceof PDFArray) {
        for (const stream of contents.asArray()) ctx.lookup(stream, PDFStream);
      } else if (!(contents instanceof PDFStream)) throw new PdfError('invalid');
    }
    rotation(page);
  }
  return doc;
}

async function checked<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw error instanceof PdfError ? error : new PdfError('invalid');
  }
}

export async function inspectPdf(bytes: Uint8Array, fileName = 'document.pdf'): Promise<PdfInspection> {
  return checked(async () => {
    const doc = await load(bytes);
    return { fileName, pageCount: doc.getPageCount(), originalBytes: bytes.byteLength,
      pageRotations: doc.getPages().map(rotation) };
  });
}

// Start with an empty Info dictionary. Unless stripping, retain the first input's six basic fields.
async function createCopy(source: PDFDocument, options?: PdfOptions) {
  const { PDFDocument, PDFName, PDFDict, PDFString, PDFHexString } = await import('pdf-lib');
  const target = await PDFDocument.create({ updateMetadata: false });
  const info = source.context.lookup(source.context.trailerInfo.Info);
  if (!options?.stripMetadata && info instanceof PDFDict) {
    const fields = target.context.obj({});
    for (const key of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer']) {
      const name = PDFName.of(key);
      const value = source.context.lookup(info.get(name));
      if (value instanceof PDFString || value instanceof PDFHexString) fields.set(name, value.clone());
    }
    if (fields.keys().length) target.context.trailerInfo.Info = target.context.register(fields);
  }
  return target;
}

async function save(doc: PDFDocument, name: string, operation: 'edited' | 'merged', originalBytes: number): Promise<PdfResult> {
  const stem = name.split(/[\\/]/).pop()?.replace(/\.pdf$/i, '').trim() || 'document';
  const data = await doc.save({ addDefaultPage: false });
  return { fileName: stem + '.' + operation + '.pdf', data, pageCount: doc.getPageCount(),
    originalBytes, outputBytes: data.byteLength };
}

export async function mergePdfs(items: readonly { name: string; data: Uint8Array }[], options?: PdfOptions): Promise<PdfResult> {
  return checked(async () => {
    if (items.length < 2 || items.length > MAX_MERGE_FILES) throw new PdfError('count');
    let total = 0;
    for (const { data } of items) {
      validateSize(data);
      total += data.byteLength;
    }
    if (total > MAX_MERGE_TOTAL_BYTES) throw new PdfError('total');
    let target: PDFDocument | undefined;
    for (const { data } of items) {
      const doc = await load(data);
      target ??= await createCopy(doc, options);
      const pages = await target.copyPages(doc, doc.getPageIndices());
      for (const page of pages) target.addPage(page);
    }
    return save(target!, items[0].name, 'merged', total);
  });
}

export async function editPdfPages(bytes: Uint8Array, fileName: string, plan: readonly PageEdit[], options?: PdfOptions): Promise<PdfResult> {
  return checked(async () => {
    if (!plan.length) throw new PdfError('empty');
    const doc = await load(bytes);
    for (const { pageIndex, rotateDelta = 0 } of plan) {
      if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new PdfError('bounds');
      if (![0, 90, 180, 270].includes(rotateDelta)) throw new PdfError('rotation');
    }
    const { degrees } = await import('pdf-lib');
    const target = await createCopy(doc, options);
    const pages = await target.copyPages(doc, plan.map(edit => edit.pageIndex));
    pages.forEach((page, i) => {
      page.setRotation(degrees((rotation(page) + (plan[i].rotateDelta ?? 0)) % 360));
      target.addPage(page);
    });
    return save(target, fileName, 'edited', bytes.byteLength);
  });
}

export async function createPdfSample(variant: 'report' | 'appendix' = 'report'): Promise<{ fileName: string; data: Uint8Array }> {
  return checked(async () => {
    const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
    const doc = await PDFDocument.create({ updateMetadata: false });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const appendix = variant === 'appendix';
    const title = appendix ? 'Appendix' : 'Page guide';
    const tips = appendix
      ? ['Place this appendix after the guide.', 'Check the order of all five pages.']
      : ['Select the pages you want to keep.', 'Try rotating this page clockwise.', 'Move this page to the top of the list.'];
    doc.setTitle(title);
    doc.setAuthor('NuriTools');
    tips.forEach((tip, i) => {
      const page = doc.addPage(appendix ? [720, 540] : [540, 720]);
      const top = page.getHeight() - 64;
      const color = rgb(0.21, 0.31, 0.84);
      page.drawText('NuriPDF  /  ' + title, { x: 48, y: top, font, size: 18, color });
      page.drawText(String(i + 1), { x: 44, y: top - 160, font, size: 128, color });
      page.drawText(tip, { x: 48, y: top - 216, font, size: 20 });
      page.drawText('Page ' + (i + 1) + ' of ' + tips.length, { x: 48, y: 48, font, size: 14 });
    });
    return { fileName: appendix ? 'sample-appendix.pdf' : 'sample-guide.pdf', data: await doc.save() };
  });
}
