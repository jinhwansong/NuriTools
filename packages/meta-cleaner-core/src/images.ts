import type { MetadataFieldFinding } from './types.js';

export const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
type Exif = {properties: string[]; orientation?: number};
type Block = {start: number; end: number; key: string; exif?: Exif};
type ImageType = 'jpeg' | 'png' | 'webp';

function requireValid(condition: boolean): asserts condition {
  if (!condition) throw new Error('손상되었거나 지원하지 않는 이미지 구조입니다.');
}

const crcTable = Uint32Array.from({length:256}, (_, i) => {
  let n = i;
  for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
  return n >>> 0;
});

export function crc32(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const b of data) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function fourCC(data: Uint8Array, i: number) {
  return String.fromCharCode(data[i], data[i+1], data[i+2], data[i+3]);
}

function hasExifSignature(data: Uint8Array, start: number, end: number) {
  return end - start >= 6 && fourCC(data, start) === 'Exif' && data[start+4] === 0 && data[start+5] === 0;
}

const ifd0Properties: Partial<Record<number, string>> = {
  0x010f: 'Make',
  0x0110: 'Model',
  0x0131: 'Software',
  0x0132: 'DateTime',
  0x8825: 'GPS',
};

function readExif(data: Uint8Array, start: number, end: number): Exif | undefined {
  const size = end - start;
  if (size < 8) return;
  const view = new DataView(data.buffer, data.byteOffset + start, size);
  const byteOrder = view.getUint16(0);
  if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return;
  const littleEndian = byteOrder === 0x4949;
  const short = (offset: number) => view.getUint16(offset, littleEndian);
  const long = (offset: number) => view.getUint32(offset, littleEndian);
  if (short(2) !== 42) return;

  function readIfd(offset: number) {
    if (offset < 8 || offset > size - 2) return;
    const entries = offset + 2;
    const next = entries + 12 * short(offset);
    if (next + 4 <= size) return {entries, next};
  }

  const rootOffset = long(4);
  const root = readIfd(rootOffset);
  if (!root) return;
  const rootEnd = root.next + 4;
  function readSecondaryIfd(offset: number) {
    const ifd = readIfd(offset);
    if (ifd && (ifd.next + 4 <= rootOffset || offset >= rootEnd)) return ifd;
  }

  const names = new Set<string>();
  let orientation: number | undefined;
  let exifOffset = 0;
  for (let entry = root.entries; entry < root.next; entry += 12) {
    const tag = short(entry);
    const property = ifd0Properties[tag];
    // Read private tag IDs without fetching their payloads.
    if (property) names.add(property);
    if (tag === 0x0112 && short(entry + 2) === 3 && long(entry + 4) === 1) {
      const value = short(entry + 8);
      if (value >= 2 && value <= 8) orientation ??= value;
    } else if (tag === 0x8769 && short(entry + 2) === 4 && long(entry + 4) === 1) {
      exifOffset = long(entry + 8);
    }
  }

  const exifIfd = readSecondaryIfd(exifOffset);
  if (exifIfd && !names.has('DateTime')) {
    for (let entry = exifIfd.entries; entry < exifIfd.next; entry += 12) {
      const tag = short(entry);
      if (tag === 0x9003 || tag === 0x9004) {
        names.add('DateTime');
        break;
      }
    }
  }
  if (orientation !== undefined) names.add('Orientation');
  if (readSecondaryIfd(long(root.next))) names.add('Thumbnail');
  return {properties: [...names], orientation};
}

function orientationApp1(orientation: number) {
  return Uint8Array.of(
    0xff, 0xe1, 0, 0x22, // The length field counts 34 bytes, excluding the marker.
    0x45, 0x78, 0x69, 0x66, 0, 0, // Exif signature.
    0x4d, 0x4d, 0, 42, 0, 0, 0, 8, // Big-endian TIFF, IFD0 at offset 8.
    0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, // One SHORT.
    0, 0, 0, 0, // No next IFD.
  );
}

function scanPng(data: Uint8Array, view: DataView, remove: Block[]) {
  let hasData = false, endedData = false;
  for (let i = 8; i + 12 <= data.length;) {
    const size = view.getUint32(i);
    const key = fourCC(data, i+4);
    const end = i + 12 + size;
    requireValid(end <= data.length && /^[A-Za-z]{4}$/.test(key));
    requireValid(crc32(data.subarray(i+4, end-4)) === view.getUint32(end-4));
    requireValid((i === 8) === (key === 'IHDR'));
    if (key === 'IHDR') {
      requireValid(size === 13 && view.getUint32(i+8) > 0 && view.getUint32(i+12) > 0);
    } else if (key === 'IDAT') {
      requireValid(!endedData);
      hasData ||= size > 0;
    } else if (key === 'IEND') {
      requireValid(hasData && size === 0 && end === data.length);
      return;
    } else {
      endedData ||= hasData;
      if (['tEXt','iTXt','zTXt','tIME','eXIf'].includes(key)) {
        requireValid(remove.length < 4096);
        const exif = key === 'eXIf' ? readExif(data,i+8,end-4) : undefined;
        remove.push({start:i,end,key,exif});
      } else {
        // Reject unrecognised private chunks and animated images.
        requireValid(['PLTE','tRNS','gAMA','cHRM','sRGB','iCCP','sBIT','bKGD','pHYs','hIST','sPLT','cICP','mDCV','cLLI'].includes(key));
      }
    }
    i = end;
  }
  requireValid(false);
}

function scanJpeg(data: Uint8Array, view: DataView, remove: Block[], extractStill: boolean) {
  let frame = false, scan = false;
  for (let i = 2; i < data.length;) {
    const start = i;
    requireValid(data[i] === 0xff);
    while (data[i] === 0xff) i++;
    const marker = data[i++];
    if (marker === 0xd9) {
      requireValid(scan);
      // Motion photos and multi-picture JPEGs can carry private data after EOI.
      // Only a still-only export may drop it. Never search for EOI inside EXIF.
      if (i < data.length) {
        requireValid(extractStill && remove.length < 4096);
        remove.push({start:i,end:data.length,key:'JPEG_TRAILER'});
      }
      return;
    }
    requireValid(i + 2 <= data.length);
    const size = view.getUint16(i);
    const end = i + size;
    requireValid(size >= 2 && end <= data.length);
    if ([0xc0,0xc1,0xc2].includes(marker)) {
      requireValid(!frame && size >= 11 && size === 8 + 3 * data[i+7]);
      requireValid(view.getUint16(i+3) > 0 && view.getUint16(i+5) > 0);
      frame = true;
    } else if (marker === 0xda) {
      requireValid(frame && size >= 8 && size === 6 + 2 * data[i+2]);
      scan = true;
      // Skip entropy-coded bytes, escaped FF and restart markers. Progressive
      // JPEGs can contain additional metadata between successive scans.
      i = end;
      while (i < data.length) {
        if (data[i] !== 0xff) { i++; continue; }
        const next = data[i+1];
        if (next !== 0 && !(next >= 0xd0 && next <= 0xd7)) break;
        i += 2;
      }
      requireValid(i > end);
      continue;
    } else if (marker === 0xfe || (marker >= 0xe0 && marker <= 0xef)) {
      const signature = size >= 6 ? fourCC(data,i+2) : '';
      const isExif = marker === 0xe1 && signature === 'Exif';
      const exif = isExif && hasExifSignature(data,i+2,end) ? readExif(data,i+8,end) : undefined;
      const canonicalExif = exif?.orientation === undefined ? undefined : orientationApp1(exif.orientation);
      // Preserve standard colour information and JFIF only without thumbnail data.
      const keep = (marker === 0xe2 && size >= 16 && signature === 'ICC_' && fourCC(data,i+6) === 'PROF' && fourCC(data,i+10) === 'ILE\0')
        || (marker === 0xee && size === 14 && signature === 'Adob' && data[i+6] === 101)
        || (marker === 0xe0 && size === 16 && signature === 'JFIF' && data[i+14] === 0 && data[i+15] === 0)
        || (canonicalExif && end-start === canonicalExif.length && canonicalExif.every((byte, offset) => byte === data[start+offset]));
      if (!keep) {
        requireValid(remove.length < 4096);
        const key = marker === 0xfe ? 'COM' : isExif ? 'EXIF' : 'APP' + (marker-0xe0);
        remove.push({start,end,key,exif});
      }
    } else {
      requireValid([0xdb,0xc4,0xdd].includes(marker));
    }
    i = end;
  }
  requireValid(false);
}

function scanWebp(data: Uint8Array, view: DataView, remove: Block[]) {
  requireValid(view.getUint32(4,true) === data.length-8);
  let extended = false, image = false, flags = 0;
  for (let i = 12; i < data.length;) {
    requireValid(i+8 <= data.length);
    const key = fourCC(data,i);
    const size = view.getUint32(i+4,true);
    const end = i+8+size+(size & 1);
    requireValid(end <= data.length && size > 0 && (size % 2 === 0 || data[end-1] === 0));
    if (key === 'VP8X') {
      requireValid(i === 12 && size === 10 && !(data[i+8] & 0xc3));
      extended = true;
    } else if (key === 'VP8 ' || key === 'VP8L') {
      requireValid(!image && (key === 'VP8L' ? size > 5 && data[i+8] === 0x2f :
        size > 10 && data[i+11] === 0x9d && data[i+12] === 1 && data[i+13] === 0x2a));
      image = true;
    } else if (key === 'EXIF' || key === 'XMP ') {
      const bit = key === 'EXIF' ? 8 : 4;
      requireValid(extended && !(flags & bit));
      flags |= bit;
      const payload = i + 8;
      const payloadEnd = payload + size;
      const tiffStart = hasExifSignature(data,payload,payloadEnd) ? payload + 6 : payload;
      const exif = key === 'EXIF' ? readExif(data,tiffStart,payloadEnd) : undefined;
      remove.push({start:i,end,key:key.trim(),exif});
    } else {
      requireValid(extended && !image && (key === 'ICCP' || key === 'ALPH'));
    }
    i = end;
  }
  requireValid(image && (!extended || (data[20] & 12) === flags));
}

export function scanImage(data: Uint8Array, format: ImageType, extractJpegStill = false) {
  if (data.length > MAX_IMAGE_BYTES) throw new Error('32 MiB 이하의 사진을 선택하세요.');
  const blocks: Block[] = [];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  ({jpeg:scanJpeg,png:scanPng,webp:scanWebp})[format](data,view,blocks,extractJpegStill);
  return blocks;
}

const blockLabels: Partial<Record<string, string>> = {
  EXIF: '촬영·위치 정보 (EXIF)',
  eXIf: '촬영·위치 정보 (EXIF)',
  COM: '이미지 주석 (COM)',
  tEXt: '텍스트 메모 (tEXt)',
  iTXt: '텍스트 메모 (iTXt)',
  zTXt: '텍스트 메모 (zTXt)',
  tIME: '수정 시각 (tIME)',
  XMP: '편집·메타 정보 (XMP)',
  JPEG_TRAILER: '사진 뒤의 추가 데이터',
};

export function preservesBlockOrientation(block: Block, format: ImageType, preserveOrientation: boolean) {
  return format === 'jpeg' && preserveOrientation && block.exif?.orientation !== undefined;
}

export function describeBlock({key,exif}: Block, options?: {omitOrientation?: boolean}): MetadataFieldFinding {
  const rawProperties = exif?.properties;
  const properties = options?.omitOrientation ? rawProperties?.filter(name => name !== 'Orientation') : rawProperties;
  const hasGps = properties?.includes('GPS');
  const category = hasGps ? 'location'
    : properties?.includes('Make') || properties?.includes('Model') ? 'device'
    : properties?.includes('DateTime') || key === 'tIME' ? 'timestamp'
    : 'other';
  return {
    key, label:blockLabels[key] ?? (/^APP(?:[0-9]|1[0-5])$/.test(key) ? '부가 정보 (' + key + ')' : key),
    ...(properties?.length ? {properties} : {}),
    category, severity:hasGps ? 'high' : 'medium', valuePreview:'',
  };
}

export function stripBlocks(data: Uint8Array, blocks: Block[], format: ImageType, preserveOrientation = false) {
  const edits = blocks.map(block => ({
    ...block,
    replacement: preservesBlockOrientation(block, format, preserveOrientation)
      ? orientationApp1(block.exif!.orientation!) : undefined,
  }));
  const removed = edits.reduce((total,{start,end,replacement}) => total + end - start - (replacement?.length ?? 0),0);
  const result = new Uint8Array(data.length - removed);
  let read = 0, write = 0;
  for (const {start,end,replacement} of edits) {
    result.set(data.subarray(read,start),write);
    write += start-read;
    if (replacement) {
      result.set(replacement,write);
      write += replacement.length;
    }
    read = end;
  }
  result.set(data.subarray(read),write);
  if (format === 'webp' && blocks.length) {
    new DataView(result.buffer).setUint32(4,result.length-8,true);
    result[20] &= ~12;
  }
  return result;
}
