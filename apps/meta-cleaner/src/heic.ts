import {
  MAX_IMAGE_BYTES,
  cleanMetadata,
  type MetadataCleanOutput,
  type MetadataFieldFinding,
  type MetadataInspectionReport,
} from '@nuritools/meta-cleaner-core';

const HEIC_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'mif1',
  'msf1',
  'heim',
  'heis',
  'hevm',
  'hevs',
]);

export const MAX_HEIC_DIMENSION = 16384;
export const MAX_HEIC_PIXELS = 64_000_000;
const HEIC_JPEG_QUALITY = 0.92;

interface LibHeifDisplayData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

interface LibHeifImage {
  get_width(): number;
  get_height(): number;
  is_primary?(): boolean;
  display(
    imageData: LibHeifDisplayData,
    callback: (displayData: LibHeifDisplayData | null) => void,
  ): void;
  free?(): void;
}

interface LibHeifDecoder {
  decoder?: unknown;
  decode(buffer: Uint8Array): LibHeifImage[];
}

interface LibHeifModule {
  HeifDecoder: new () => LibHeifDecoder;
  heif_context_free?(ctx: unknown): void;
}

class HeicLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HeicLimitError';
  }
}

let libheifPromise: Promise<LibHeifModule> | null = null;

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readFourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3],
  );
}

/**
 * Strictly inspect ISO BMFF `ftyp` box major and compatible brands for HEIF/HEIC.
 * Never trusts filename extensions.
 */
export function isHeicContainer(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 16) return false;
  const boxSize = readUint32BE(bytes, 0);
  if (boxSize < 16) return false;
  if (
    bytes[4] !== 0x66 || // 'f'
    bytes[5] !== 0x74 || // 't'
    bytes[6] !== 0x79 || // 'y'
    bytes[7] !== 0x70    // 'p'
  ) {
    return false;
  }

  if (HEIC_BRANDS.has(readFourCC(bytes, 8))) return true;

  const limit = Math.min(boxSize, bytes.length, 256);
  for (let offset = 16; offset + 4 <= limit; offset += 4) {
    if (HEIC_BRANDS.has(readFourCC(bytes, offset))) return true;
  }
  return false;
}

function assertSafeDimensions(width: number, height: number): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width > MAX_HEIC_DIMENSION ||
    height > MAX_HEIC_DIMENSION ||
    width * height > MAX_HEIC_PIXELS
  ) {
    throw new HeicLimitError('HEIC image dimensions exceed safe processing limits.');
  }
}

async function resolveLibHeif(mod: unknown): Promise<LibHeifModule> {
  const candidates: unknown[] = [mod];
  if (mod && typeof mod === 'object' && 'default' in mod) {
    const def = (mod as { default?: unknown }).default;
    candidates.push(def);
    if (def && typeof def === 'object' && 'default' in def) {
      candidates.push((def as { default?: unknown }).default);
    }
  }

  for (const candidate of candidates) {
    if (
      candidate &&
      typeof candidate === 'object' &&
      typeof (candidate as LibHeifModule).HeifDecoder === 'function'
    ) {
      return candidate as LibHeifModule;
    }
    if (typeof candidate === 'function') {
      const initialized = await (candidate as () => unknown | Promise<unknown>)();
      if (
        initialized &&
        typeof initialized === 'object' &&
        typeof (initialized as LibHeifModule).HeifDecoder === 'function'
      ) {
        return initialized as LibHeifModule;
      }
    }
  }

  throw new Error('Could not initialize libheif WASM decoder.');
}

async function loadLibHeif(): Promise<LibHeifModule> {
  if (!libheifPromise) {
    libheifPromise = (async () => {
      // @ts-expect-error libheif-js/wasm-bundle.js does not publish TypeScript declarations
      const mod: unknown = await import('libheif-js/wasm-bundle.js');
      return resolveLibHeif(mod);
    })().catch((err) => {
      libheifPromise = null;
      throw err;
    });
  }
  return libheifPromise;
}

async function decodeNativeToJpeg(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') {
    return null;
  }

  try {
    const bitmap = await createImageBitmap(
      new Blob([new Uint8Array(bytes)], { type: 'image/heic' }),
    );
    try {
      assertSafeDimensions(bitmap.width, bitmap.height);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, bitmap.width, bitmap.height);
      ctx.drawImage(bitmap, 0, 0);
      const blob = await canvas.convertToBlob({
        type: 'image/jpeg',
        quality: HEIC_JPEG_QUALITY,
      });
      const jpegBytes = new Uint8Array(await blob.arrayBuffer());
      return jpegBytes.byteLength > 0 ? jpegBytes : null;
    } finally {
      bitmap.close();
    }
  } catch (err) {
    if (err instanceof HeicLimitError) throw err;
    return null;
  }
}

export async function decodeHeicWithWasm(
  bytes: Uint8Array,
): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error('HEIC file is empty or exceeds the 32 MiB limit.');
  }
  if (!isHeicContainer(bytes)) {
    throw new Error('Input is not a valid HEIC/HEIF container.');
  }

  const libheif = await loadLibHeif();
  const decoder = new libheif.HeifDecoder();
  let images: LibHeifImage[] = [];

  try {
    images = decoder.decode(bytes);
    if (!Array.isArray(images) || images.length === 0) {
      throw new Error('No decodable image found in HEIC container.');
    }

    const image = images.find((img) => img.is_primary?.()) ?? images[0];
    const width = image.get_width();
    const height = image.get_height();
    assertSafeDimensions(width, height);

    const rgba = new Uint8ClampedArray(width * height * 4);
    const displayData = await new Promise<LibHeifDisplayData>((resolve, reject) => {
      try {
        image.display({ data: rgba, width, height }, (result) => {
          if (!result || !result.data) {
            reject(new Error('HEIC pixel decoding failed.'));
            return;
          }
          resolve(result);
        });
      } catch (err) {
        reject(err);
      }
    });

    return {
      width: displayData.width,
      height: displayData.height,
      data: displayData.data,
    };
  } finally {
    for (const img of images) {
      try {
        img.free?.();
      } catch {
        // Ignore cleanup errors after decoding attempt.
      }
    }
    if (decoder.decoder && typeof libheif.heif_context_free === 'function') {
      try {
        libheif.heif_context_free(decoder.decoder);
        decoder.decoder = null;
      } catch {
        // Ignore context cleanup errors.
      }
    }
  }
}

async function encodeRgbaToJpeg(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Uint8Array> {
  if (typeof OffscreenCanvas !== 'function') {
    throw new Error('OffscreenCanvas is unavailable for local JPEG encoding.');
  }

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for JPEG encoding.');
  }

  const imageData = ctx.createImageData(width, height);
  imageData.data.set(rgba);
  ctx.putImageData(imageData, 0, 0);

  const blob = await canvas.convertToBlob({
    type: 'image/jpeg',
    quality: HEIC_JPEG_QUALITY,
  });
  const jpegBytes = new Uint8Array(await blob.arrayBuffer());
  if (jpegBytes.byteLength === 0) {
    throw new Error('Failed to encode decoded HEIC pixels to JPEG.');
  }
  return jpegBytes;
}

export async function convertHeicToCleanJpeg(
  bytes: Uint8Array,
  fileName: string,
): Promise<MetadataCleanOutput> {
  if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error('HEIC file is empty or exceeds the 32 MiB limit.');
  }
  if (!isHeicContainer(bytes)) {
    throw new Error('Input is not a valid HEIC/HEIF container.');
  }

  // Stage 1: Native fast path (Safari / OS with built-in HEIF decoding)
  let jpegBytes = await decodeNativeToJpeg(bytes);

  // Stage 2: Universal WASM fallback (Chrome / Edge / WebView2)
  if (!jpegBytes) {
    const decoded = await decodeHeicWithWasm(bytes);
    jpegBytes = await encodeRgbaToJpeg(decoded.data, decoded.width, decoded.height);
  }

  const stem = fileName.replace(/\.[^.]*$/, '') || 'photo';
  const cleanBaseName = `${stem}.jpg`;
  const cleanedFileName = `${stem}.clean.jpg`;

  // Post-encode verification: guarantee zero removable metadata blocks remain
  const verified = await cleanMetadata(jpegBytes, cleanBaseName, {
    extractJpegStill: true,
    preserveOrientation: false,
  });
  if (verified.reportAfter.findings.length > 0) {
    throw new Error('Converted JPEG still contained removable metadata.');
  }

  const cleanedJpeg = verified.cleanedData;
  const heicFinding: MetadataFieldFinding = {
    key: 'HEIC_CONVERT',
    label: 'HEIC 사진 (메타데이터 제거 · JPG 변환)',
    category: 'other',
    severity: 'medium',
    valuePreview: '',
  };

  const reportBefore: MetadataInspectionReport = {
    fileName,
    format: 'jpeg',
    originalBytes: bytes.byteLength,
    supported: true,
    riskScore: null,
    riskLevel: 'unknown',
    findings: [heicFinding],
    summaryKo: 'HEIC 사진을 촬영·위치 정보 없는 JPG 사본으로 변환했습니다.',
  };

  return {
    fileName,
    cleanedFileName,
    format: 'jpeg',
    originalBytes: bytes.byteLength,
    cleanedBytes: cleanedJpeg.byteLength,
    removedBytes: bytes.byteLength - cleanedJpeg.byteLength,
    removedFields: [heicFinding],
    losslessGuaranteed: false,
    orientationPreserved: true,
    cleanedData: cleanedJpeg,
    reportBefore,
    reportAfter: verified.reportAfter,
  };
}
