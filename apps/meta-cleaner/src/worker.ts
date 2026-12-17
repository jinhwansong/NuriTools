import { MAX_IMAGE_BYTES, cleanMetadata, createDemoSample, createDocumentSample, detectFormat } from '@nuritools/meta-cleaner-core';
import { convertHeicToCleanJpeg, isHeicContainer } from './heic';

const MAX_ARCHIVE_BYTES = 96 * 1024 * 1024;
type Job = {file?:File; document:boolean} | {copies:{name:string;data:Uint8Array}[]};

function isOfflineImportError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk|NetworkError/i.test(msg)) {
    return true;
  }
  return typeof navigator !== 'undefined' && navigator.onLine === false && /fetch|import|module|load/i.test(msg);
}

self.onmessage = async ({data}:MessageEvent<Job>) => {
  if ('copies' in data) {
    const totalBytes = data.copies.reduce((sum, item) => sum + item.data.byteLength, 0);
    if (totalBytes > MAX_ARCHIVE_BYTES) {
      self.postMessage({error:'archiveLimit'});
      return;
    }
    try {
      const {archiveCopies} = await import('@nuritools/meta-cleaner-core/archive');
      const archive=archiveCopies(data.copies);
      self.postMessage({archive},{transfer:[archive.buffer]});
    } catch (err) {
      self.postMessage({error: isOfflineImportError(err) ? 'offlineChunk' : 'archive'});
    }
    return;
  }
  if (data.file && data.file.size>MAX_IMAGE_BYTES) {
    self.postMessage({error:'limit'});
    return;
  }
  let error = data.file ? 'unreadable' : 'failed';
  try {
    const sample=data.file ? {fileName:data.file.name,data:new Uint8Array(await data.file.arrayBuffer())}
      : data.document ? await createDocumentSample() : createDemoSample('cropped-thumb-png');
    const format=detectFormat(sample.data,sample.fileName);
    if (format==='unknown') {
      const lower=sample.fileName.toLowerCase();
      if (!data.document && isHeicContainer(sample.data)) {
        error='invalidHeic';
        const result=await convertHeicToCleanJpeg(sample.data,sample.fileName);
        self.postMessage({result},{transfer:[result.cleanedData.buffer]});
        return;
      }
      if (!data.document && /\.(heic|heif)$/.test(lower)) {
        self.postMessage({error:'invalidHeic'});
        return;
      }
      if (data.document && /\.(hwp|doc|xls|ppt)$/.test(lower)) {
        self.postMessage({error:'legacyDoc'});
        return;
      }
    }
    const photo = ['jpeg','png','webp'].includes(format);
    if (data.document === photo) {
      self.postMessage({error: data.document ? 'unsupported' : 'notPhoto'});
      return;
    }
    error = format==='jpeg' ? 'invalidJpeg' : 'unsupported';
    const result=await cleanMetadata(sample.data,sample.fileName,{
      extractJpegStill:!data.document,
      preserveOrientation:!data.document,
    });
    self.postMessage({result},{transfer:[result.cleanedData.buffer]});
  } catch (err) {
    self.postMessage({error: isOfflineImportError(err) ? 'offlineChunk' : error});
  }
};
