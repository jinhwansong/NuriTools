export * from './types.js';
import type {
  DemoSamplePreset,
  MetadataCleanOutput,
  MetadataFieldFinding,
  MetadataInspectionReport,
} from './types.js';

import { scanImage, stripBlocks, describeBlock, preservesBlockOrientation } from './images.js';
export { MAX_IMAGE_BYTES } from './images.js';

export const DEMO_SAMPLE_PRESETS: DemoSamplePreset[] = [{
  id: 'cropped-thumb-png',
  titleKo: '작성자와 편집 도구가 기록된 PNG',
  descriptionKo: '가상의 작성자와 프로그램 이름이 들어 있는 16 × 16 픽셀 예시입니다.',
  fileName: 'sample-capture-meta.png',
}];

export function detectFormat(bytes: Uint8Array, fileName = ''): MetadataInspectionReport['format'] {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 && bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10
  )
    return 'png';
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
    return 'webp';
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)
    return 'pdf';
  const lower = fileName.toLowerCase();
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    if (lower.endsWith('.hwpx')) return 'hwpx';
    if (lower.endsWith('.docx')) return 'docx';
    if (lower.endsWith('.xlsx')) return 'xlsx';
    if (lower.endsWith('.pptx')) return 'pptx';
  }
  return 'unknown';
}

type CleanOptions = {extractJpegStill?: boolean; preserveOrientation?: boolean};

async function inspect(bytes: Uint8Array, fileName: string, options: CleanOptions = {}) {
  const format = detectFormat(bytes,fileName);
  if (bytes.length>32*1024*1024 || format==='unknown') throw new Error('지원하지 않는 파일입니다.');
  const process = async (): Promise<{
    findings: MetadataFieldFinding[];
    removedFields?: MetadataFieldFinding[];
    orientationPreserved?: boolean;
    save: () => Promise<Uint8Array>;
  }> => {
    if (format==='pdf') return (await import('./documents.js')).pdfDocument(bytes);
    if (format==='jpeg' || format==='png' || format==='webp') {
      const blocks=scanImage(bytes,format,options.extractJpegStill);
      const preserve=options.preserveOrientation === true;
      const orientationPreserved=blocks.some(block => preservesBlockOrientation(block, format, preserve));
      const findings=blocks.map(block => describeBlock(block));
      const removedFields=orientationPreserved
        ? blocks.map(block => describeBlock(block, {omitOrientation: preservesBlockOrientation(block, format, preserve)}))
        : findings;
      return {
        findings,
        removedFields,
        ...(orientationPreserved ? {orientationPreserved: true} : {}),
        save:async()=>stripBlocks(bytes,blocks,format,preserve),
      };
    }
    return (await import('./documents.js')).officeDocument(bytes,format);
  };
  const {findings,removedFields = findings,orientationPreserved,save}=await process();
  const report: MetadataInspectionReport = {
    fileName, format, originalBytes:bytes.length, supported:true,
    findings, riskScore:null, riskLevel:'unknown',
    summaryKo:findings.length ? '제거 대상 블록 ' + findings.length + '개' : '검사 범위에서 제거할 블록을 찾지 못했습니다.',
  };
  return {save,report,removedFields,orientationPreserved,format} as const;
}

export async function inspectMetadata(bytes: Uint8Array, fileName = 'file.bin'): Promise<MetadataInspectionReport> {
  return (await inspect(bytes,fileName)).report;
}

export async function cleanMetadata(bytes: Uint8Array, fileName = 'file.bin', options: CleanOptions = {}): Promise<MetadataCleanOutput> {
  const {save, report, removedFields, orientationPreserved, format} = await inspect(bytes,fileName,options);
  const cleanedData = report.findings.length ? await save() : new Uint8Array(bytes);
  const cleanedFileName = fileName.replace(/\.[^.]*$/, '') + '.clean.' + (format === 'jpeg' ? 'jpg' : format);
  const reportAfter = (await inspect(cleanedData,cleanedFileName)).report;
  if (reportAfter.findings.length) throw new Error('사본에서 제거 대상이 다시 발견되었습니다.');
  return {
    fileName, cleanedFileName, format, originalBytes:bytes.length, cleanedBytes:cleanedData.length,
    removedBytes:bytes.length-cleanedData.length, removedFields,
    losslessGuaranteed:false, ...(orientationPreserved ? {orientationPreserved: true} : {}),
    cleanedData, reportBefore:report, reportAfter,
  };
}

export function createDemoSample(id: DemoSamplePreset['id']) {
  const preset = DEMO_SAMPLE_PRESETS.find(item => item.id === id);
  if (!preset) throw new Error('요청한 예시가 아직 구현되지 않았습니다.');
  const data = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAEHRFWHRBdXRob3IATnVyaSBEZW1vt9RXqwAAABZ0RVh0U29mdHdhcmUAU2FtcGxlIEVkaXRvcktDdkYAAAAJcEhZcwAAAAEAAAABAE8lxNYAAAAbSURBVHicY2Soq2cgBbCQpJqBYVTDqIYhpAEAZoQBO4MnihcAAAAASUVORK5CYII='), c => c.charCodeAt(0));
  return {fileName:preset.fileName, data};
}

export async function createDocumentSample() {
  const {PDFDocument} = await import('pdf-lib');
  const pdf=await PDFDocument.create({updateMetadata:false});
  pdf.setAuthor('Nuri Sample');
  pdf.setTitle('Example report');
  pdf.addPage([480,640]).drawText('Sample report',{x:52,y:520,size:28});
  return {fileName:'sample-report.pdf',data:await pdf.save({useObjectStreams:false})};
}
