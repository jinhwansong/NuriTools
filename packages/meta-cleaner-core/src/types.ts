export type SupportedMediaFormat =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'hwpx'
  | 'unknown';

export type PrivacyRiskLevel = 'unknown' | 'safe' | 'low' | 'medium' | 'high';

export interface MetadataFieldFinding {
  key: string;
  label: string;
  /** Standard field names only. Never include the user's stored values. */
  properties?: string[];
  category: 'location' | 'device' | 'author' | 'timestamp' | 'thumbnail' | 'software' | 'other';
  severity: 'low' | 'medium' | 'high';
  valuePreview: string;
}

export interface MetadataInspectionReport {
  fileName: string;
  format: SupportedMediaFormat;
  originalBytes: number;
  supported: boolean;
  riskScore: number | null; // No score when only block types have been checked.
  riskLevel: PrivacyRiskLevel;
  findings: MetadataFieldFinding[];
  summaryKo: string;
  sha256Before?: string;
}

export interface MetadataCleanOutput {
  fileName: string;
  cleanedFileName: string;
  format: SupportedMediaFormat;
  originalBytes: number;
  cleanedBytes: number;
  removedBytes: number;
  removedFields: MetadataFieldFinding[];
  losslessGuaranteed: boolean;
  orientationPreserved?: boolean;
  cleanedData: Uint8Array;
  sha256Before?: string;
  sha256After?: string;
  reportBefore: MetadataInspectionReport;
  reportAfter: MetadataInspectionReport;
}

export interface DemoSamplePreset {
  id: 'gps-photo-jpeg' | 'cropped-thumb-png' | 'public-doc-pdf' | 'korean-report-hwpx';
  titleKo: string;
  descriptionKo: string;
  fileName: string;
}
