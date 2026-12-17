import {
  createPdfSample, editPdfPages, inspectPdf, mergePdfs, splitPdfToZip, PdfError,
  MAX_MERGE_FILES, MAX_MERGE_TOTAL_BYTES, MAX_PDF_BYTES,
  type PageEdit, type PdfErrorCode, type PdfInspection, type PdfResult,
} from '@nuritools/pdf-core';

export type PdfInput = { file: File; info: PdfInspection };
export type PdfRequest =
  | { action: 'inspect'; files?: File[]; merge: boolean; existingCount: number; existingBytes: number }
  | { action: 'edit'; file: File; plan: PageEdit[]; stripMetadata: boolean }
  | { action: 'merge'; files: File[]; stripMetadata: boolean }
  | { action: 'split'; file: File; plan?: PageEdit[]; stripMetadata: boolean };
export type PdfReply =
  | { inputs: PdfInput[] }
  | { action?: 'split'; result: PdfResult }
  | { error: PdfErrorCode | 'unreadable' | 'single' | 'offline' | 'failed' };

function isOfflineImportError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk|NetworkError/i.test(msg)) {
    return true;
  }
  return typeof navigator !== 'undefined' && navigator.onLine === false && /fetch|import|module|load/i.test(msg);
}

async function sample(variant: 'report' | 'appendix') {
  const { data, fileName } = await createPdfSample(variant);
  return new File([new Uint8Array(data)], fileName, { type: 'application/pdf' });
}

async function read(file: File) {
  if (file.size > MAX_PDF_BYTES) throw new PdfError('oversized');
  return new Uint8Array(await file.arrayBuffer());
}

async function processRequest(request: PdfRequest): Promise<PdfReply> {
  if (request.action === 'edit') {
    const { file, plan, stripMetadata } = request;
    return { result: await editPdfPages(await read(file), file.name, plan, { stripMetadata }) };
  }
  if (request.action === 'merge') {
    const items = [];
    for (const file of request.files) items.push({ name: file.name, data: await read(file) });
    return { result: await mergePdfs(items, { stripMetadata: request.stripMetadata }) };
  }
  if (request.action === 'split') {
    const { file, plan, stripMetadata } = request;
    return { action: 'split', result: await splitPdfToZip(await read(file), file.name, { stripMetadata, plan }) };
  }
  const files = request.files ?? (request.merge
    ? [await sample('report'), await sample('appendix')] : [await sample('report')]);
  if (!request.merge && files.length !== 1) return { error: 'single' };
  if (files.length + request.existingCount > MAX_MERGE_FILES) return { error: 'count' };
  if (files.some(file => file.size > MAX_PDF_BYTES)) return { error: 'oversized' };
  if (files.reduce((sum, file) => sum + file.size, request.existingBytes) > MAX_MERGE_TOTAL_BYTES) {
    return { error: 'total' };
  }
  const inputs = [];
  for (const file of files) inputs.push({ file, info: await inspectPdf(await read(file), file.name) });
  return { inputs };
}

self.onmessage = async ({ data }: MessageEvent<PdfRequest>) => {
  try {
    const reply = await processRequest(data);
    self.postMessage(reply, { transfer: 'result' in reply ? [reply.result.data.buffer] : [] });
  } catch (error) {
    const code = error instanceof PdfError ? error.code
      : isOfflineImportError(error) ? 'offline'
      : error instanceof DOMException ? 'unreadable'
      : 'failed';
    self.postMessage({ error: code } satisfies PdfReply);
  }
};
