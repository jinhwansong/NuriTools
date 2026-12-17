import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export interface PdfThumbSession {
  renderPage: (pageIndex: number, targetWidth?: number) => Promise<string | null>;
  destroy: () => void;
}

const DEFAULT_THUMB_WIDTH = 104;
const MAX_ASPECT_RATIO = 1.6;
const MAX_DPR = 1.5;

async function canvasToUrl(canvas: HTMLCanvasElement): Promise<string | null> {
  const toBlob = (type: string, quality?: number) =>
    new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));
  const blob = (await toBlob('image/webp', 0.82)) ?? (await toBlob('image/png'));
  return blob ? URL.createObjectURL(blob) : null;
}

/**
 * Lazily loads PDF.js and opens a thumbnail-rendering session for a single PDF File.
 * All rendering is serialized onto a single temporary canvas to cap RAM usage, and
 * calling `destroy()` revokes every created Blob URL and releases the PDF document.
 */
export async function openPdfThumbSession(file: File, signal?: AbortSignal): Promise<PdfThumbSession | null> {
  let destroyed = false;
  let doc: PDFDocumentProxy | null = null;
  let loadingTask: PDFDocumentLoadingTask | null = null;
  let activeRender: RenderTask | null = null;
  const urls = new Map<number, string>();
  const pending = new Map<number, Promise<string | null>>();
  let chain: Promise<void> = Promise.resolve();

  if (signal?.aborted) return null;
  const pdfjs = await import('pdfjs-dist');
  if (signal?.aborted) return null;
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (signal?.aborted) return null;

  loadingTask = pdfjs.getDocument({
    data: bytes,
    useWorkerFetch: false,
    useWasm: false,
    useSystemFonts: true,
    disableAutoFetch: true,
    disableRange: true,
    disableStream: true,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });

  const onAbort = () => {
    destroy();
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    doc = await loadingTask.promise;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  if (destroyed || signal?.aborted) {
    destroy();
    return null;
  }

  function renderPage(pageIndex: number, targetWidth = DEFAULT_THUMB_WIDTH): Promise<string | null> {
    if (destroyed || !doc) return Promise.resolve(null);
    const cached = urls.get(pageIndex);
    if (cached) return Promise.resolve(cached);
    const inflight = pending.get(pageIndex);
    if (inflight) return inflight;

    const job = new Promise<string | null>(resolve => {
      chain = chain
        .then(async () => {
          if (destroyed || !doc) {
            resolve(null);
            return;
          }
          const page = await doc.getPage(pageIndex + 1);
          const canvas = document.createElement('canvas');
          try {
            const base = page.getViewport({ scale: 1 });
            if (!(base.width > 0 && base.height > 0)) {
              resolve(null);
              return;
            }
            const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
            const scale = Math.min(
              targetWidth / base.width,
              (targetWidth * MAX_ASPECT_RATIO) / base.height,
            ) * dpr;
            const viewport = page.getViewport({ scale });
            canvas.width = Math.max(1, Math.round(viewport.width));
            canvas.height = Math.max(1, Math.round(viewport.height));

            const task = page.render({ canvas, viewport });
            activeRender = task;
            await task.promise;
            if (activeRender === task) activeRender = null;
            if (destroyed) {
              resolve(null);
              return;
            }

            const url = await canvasToUrl(canvas);
            if (destroyed) {
              if (url) URL.revokeObjectURL(url);
              resolve(null);
              return;
            }
            if (url) urls.set(pageIndex, url);
            resolve(url);
          } catch {
            resolve(null);
          } finally {
            canvas.width = 0;
            canvas.height = 0;
            page.cleanup();
          }
        })
        .catch(() => {
          resolve(null);
        });
    }).finally(() => {
      pending.delete(pageIndex);
    });

    pending.set(pageIndex, job);
    return job;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    try {
      activeRender?.cancel();
    } catch {
      // Ignore cancellation race
    }
    activeRender = null;
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
    pending.clear();
    if (doc) {
      void doc.cleanup(false).catch(() => {});
      doc = null;
    }
    if (loadingTask) {
      void loadingTask.destroy().catch(() => {});
      loadingTask = null;
    }
  }

  return { renderPage, destroy };
}
