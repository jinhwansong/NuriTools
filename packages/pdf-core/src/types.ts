export type Rotation = 0 | 90 | 180 | 270;

export interface PdfInspection {
  fileName: string;
  pageCount: number;
  originalBytes: number;
  pageRotations: Rotation[];
}

export interface PdfResult {
  fileName: string;
  data: Uint8Array;
  pageCount: number;
  originalBytes: number;
  outputBytes: number;
}

export interface PageEdit {
  pageIndex: number;
  rotateDelta?: Rotation;
}

export interface PdfOptions {
  stripMetadata?: boolean;
}

export interface PdfSplitOptions extends PdfOptions {
  plan?: readonly PageEdit[];
}

const messages = {
  oversized: '파일당 32 MiB 이하의 PDF를 선택하세요.',
  count: 'PDF를 2개에서 20개까지 합칠 수 있습니다.',
  total: 'PDF의 합계가 96 MiB를 넘습니다. 파일 수를 줄여 주세요.',
  encrypted: '암호로 보호된 PDF는 지원하지 않습니다.',
  signed: '전자 서명된 PDF는 지원하지 않습니다.',
  invalid: '손상되었거나 지원하지 않는 PDF 파일입니다.',
  range: '쪽 번호나 범위를 입력하세요. 예를 들어 1-3, 5처럼 입력하세요.',
  bounds: '원본에 있는 쪽 번호만 입력하세요.',
  empty: '저장할 쪽을 한 쪽 이상 선택하세요.',
  rotation: '회전 각도는 0°, 90°, 180°, 270°만 가능합니다.',
  splitCount: '개별 PDF(ZIP)로 나누려면 2쪽 이상 100쪽 이하의 PDF를 선택하세요.',
};

export type PdfErrorCode = keyof typeof messages;

export class PdfError extends RangeError {
  constructor(readonly code: PdfErrorCode) {
    super(messages[code]);
  }
}
