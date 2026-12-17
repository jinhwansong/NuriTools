import { deflateSync, Inflate } from 'fflate';

export const MAX_ARCHIVE_BYTES = 96 * 1024 * 1024;
export const MAX_ARCHIVE_FILES = 50;
export const MAX_COMPRESSION_RATIO = 120;

type ErrorCode = 'invalid' | 'unsupported' | 'size' | 'count' | 'bomb';
type Issue = 'zipSlip' | 'doubleExt' | 'executable' | 'hiddenMacro' | 'unsafeName' | 'specialFile' | 'unsupported';
type CleanFile = { name: string; data: Uint8Array };

export type ArchiveEntry = {
  id: number;
  originalName: string;
  name: string;
  encodingFixed?: 'cp949' | 'nfd';
  risk: 'safe' | 'warn' | 'danger';
  issues: Issue[];
  directory: boolean;
  compressedSize: number;
  uncompressedSize: number;
};

export class ZipArchiveError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'ZipArchiveError';
    this.code = code;
  }
}

const eocdSignature = 0x06054b50;
const centralSignature = 0x02014b50;
const localSignature = 0x04034b50;
const utf8Flag = 0x0800;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const utf8Display = new TextDecoder('utf-8', { ignoreBOM: true });
const encoder = new TextEncoder();
const executable = /\.(exe|scr|bat|cmd|vbs|vbe|js|jse|ps1|msi|com|pif|lnk|apk|hta|reg|wsf)$/i;
const disguised = /\.(pdf|jpe?g|png|gif|webp|bmp|svg|hwp|hwpx|docx?|xlsx?|pptx?|txt|csv|zip|rtf)\.[^.]+$/i;
const macro = /\.(docm|xlsm|pptm)$/i;
const invalidName = /[<>:"|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u;
const deviceName = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;

const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  for (let bit = 0; bit < 8; bit++) byte = (byte >>> 1) ^ (byte & 1 ? 0xedb88320 : 0);
  return byte;
});

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

function invalid(message: string): never {
  throw new ZipArchiveError('invalid', message);
}

function excessiveRatio(uncompressed: number, compressed: number): boolean {
  return uncompressed > 10 * 1024 * 1024 && uncompressed > compressed * MAX_COMPRESSION_RATIO;
}

function decodeName(raw: Uint8Array, flags: number): Pick<ArchiveEntry, 'originalName' | 'name' | 'encodingFixed'> {
  let originalName: string;
  try {
    originalName = decoder.decode(raw);
  } catch {
    if (flags & utf8Flag) invalid('A filename marked UTF-8 contains invalid bytes.');
    originalName = utf8Display.decode(raw);
    const name = new TextDecoder('euc-kr').decode(raw);
    return { originalName, name: name.normalize('NFC'), encodingFixed: 'cp949' };
  }
  const name = originalName.normalize('NFC');
  return { originalName, name, encodingFixed: originalName === name ? undefined : 'nfd' };
}

function entryIssues(name: string, unixType: number, flags: number, method: number): Issue[] {
  const parts = name.split(/[/\\]/);
  // Windows normalizes spaces and dots in path components.
  const fileName = (parts.at(-1) ?? '').replace(/[. ]+$/, '');
  const issues: Issue[] = [];
  if (/^(?:[/\\]|[a-z]:)/i.test(name) || parts.some(part => part.replace(/ +$/, '') === '..')) {
    issues.push('zipSlip');
  }
  if (executable.test(fileName)) issues.push(disguised.test(fileName) ? 'doubleExt' : 'executable');
  if (macro.test(fileName)) issues.push('hiddenMacro');
  if (parts.some(part => invalidName.test(part) || deviceName.test(part.replace(/[. ]+$/, '')))) issues.push('unsafeName');
  if (unixType !== 0 && unixType !== 0x4000 && unixType !== 0x8000) issues.push('specialFile');
  if ((flags & 0x2061) || (method !== 0 && method !== 8)) issues.push('unsupported');
  return issues;
}

function requireBounds(offset: number, length: number, limit: number): void {
  if (offset < 0 || offset + length > limit) invalid('A ZIP record extends beyond its section.');
}

export function inspectZipArchive(bytes: Uint8Array) {
  if (bytes.length > MAX_ARCHIVE_BYTES) throw new ZipArchiveError('size', 'The ZIP exceeds 96 MiB.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (offset: number) => view.getUint16(offset, true);
  const u32 = (offset: number) => view.getUint32(offset, true);
  let end = bytes.length - 22;
  const earliest = Math.max(0, end - 0xffff);
  while (end >= earliest && (u32(end) !== eocdSignature || end + 22 + u16(end + 20) !== bytes.length)) end--;
  if (end < earliest) invalid('The ZIP central directory was not found.');

  const entryCount = u16(end + 10);
  const centralSize = u32(end + 12);
  const centralStart = u32(end + 16);
  if (u16(end + 4) || u16(end + 6) || u16(end + 8) !== entryCount
    || entryCount === 0xffff || centralSize === 0xffffffff || centralStart === 0xffffffff) {
    throw new ZipArchiveError('unsupported', 'Multi-volume and ZIP64 archives are unsupported.');
  }
  if (centralStart + centralSize !== end) invalid('The ZIP central directory size is inconsistent.');

  const records: {
    entry: ArchiveEntry; flags: number; method: number; crc: number;
    rawName: Uint8Array; offset: number; dataStart: number;
  }[] = [];
  let cursor = centralStart;
  let fileCount = 0;
  let totalCompressed = 0;
  let totalUncompressed = 0;
  for (let id = 0; id < entryCount; id++) {
    requireBounds(cursor, 46, end);
    if (u32(cursor) !== centralSignature) invalid('A central directory entry is invalid.');
    if (u16(cursor + 34) !== 0) throw new ZipArchiveError('unsupported', 'Multi-volume archives are unsupported.');
    const flags = u16(cursor + 8);
    const method = u16(cursor + 10);
    const crc = u32(cursor + 16);
    const compressedSize = u32(cursor + 20);
    const uncompressedSize = u32(cursor + 24);
    const nameLength = u16(cursor + 28);
    const endOfRecord = cursor + 46 + nameLength + u16(cursor + 30) + u16(cursor + 32);
    requireBounds(cursor, endOfRecord - cursor, end);
    if (nameLength === 0) invalid('An entry has no filename.');

    totalCompressed += compressedSize;
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_ARCHIVE_BYTES || excessiveRatio(uncompressedSize, compressedSize)) {
      throw new ZipArchiveError('bomb', 'Declared expansion exceeds the ZIP limits.');
    }

    const rawName = bytes.subarray(cursor + 46, cursor + 46 + nameLength);
    const names = decodeName(rawName, flags);
    const attributes = u32(cursor + 38);
    const unixType = (u16(cursor + 4) >>> 8) === 3 ? (attributes >>> 16) & 0xf000 : 0;
    const directory = unixType === 0x4000 || (attributes & 0x10) !== 0 || /[/\\]$/.test(names.name);
    if (!directory && ++fileCount > MAX_ARCHIVE_FILES) throw new ZipArchiveError('count', 'The ZIP exceeds 50 files.');
    const issues = entryIssues(names.name, unixType, flags, method);
    const risk = issues.some(issue => issue !== 'hiddenMacro' && issue !== 'unsupported')
      ? 'danger' : issues.length ? 'warn' : 'safe';
    const entry: ArchiveEntry = { id, ...names, risk, issues, directory, compressedSize, uncompressedSize };
    records.push({ entry, flags, method, crc, rawName, offset: u32(cursor + 42), dataStart: 0 });
    cursor = endOfRecord;
  }
  if (cursor !== end) invalid('The ZIP directory entry count is inconsistent.');

  let previousEnd = 0;
  const byOffset = [...records].sort((a, b) => a.offset - b.offset);
  for (const record of byOffset) {
    const { offset, flags, method, crc, rawName, entry } = record;
    requireBounds(offset, 30, centralStart);
    if (offset < previousEnd || u32(offset) !== localSignature || u16(offset + 6) !== flags || u16(offset + 8) !== method) {
      invalid('A local ZIP record is invalid or overlaps another entry.');
    }
    const nameLength = u16(offset + 26);
    const dataStart = offset + 30 + nameLength + u16(offset + 28);
    requireBounds(offset, dataStart - offset + entry.compressedSize, centralStart);
    if (nameLength !== rawName.length || rawName.some((byte, index) => byte !== bytes[offset + 30 + index])) {
      invalid('A local ZIP filename differs from its central directory entry.');
    }
    if (!(flags & 8) && (u32(offset + 14) !== crc || u32(offset + 18) !== entry.compressedSize
      || u32(offset + 22) !== entry.uncompressedSize)) {
      invalid('A local ZIP record has inconsistent sizes or checksum.');
    }
    record.dataStart = dataStart;
    previousEnd = dataStart + entry.compressedSize;
  }

  function extractEntry(id: number): Uint8Array {
    const record = records[id];
    if (!record || record.entry.directory) invalid('Choose a file entry.');
    const { entry, method, crc, dataStart } = record;
    if (entry.risk !== 'safe') throw new ZipArchiveError('unsupported', 'This entry is flagged and cannot be extracted.');
    const compressed = bytes.subarray(dataStart, dataStart + entry.compressedSize);
    let output: Uint8Array;
    if (method === 0) {
      if (compressed.length !== entry.uncompressedSize) invalid('A stored entry has inconsistent sizes.');
      output = compressed.slice();
    } else {
      output = new Uint8Array(entry.uncompressedSize);
      let written = 0;
      const inflate = new Inflate(chunk => {
        if (written + chunk.length > output.length) throw new ZipArchiveError('bomb', 'An entry expanded beyond its declared size.');
        output.set(chunk, written);
        written += chunk.length;
      });
      if (!compressed.length) invalid('A compressed entry is missing its data.');
      try {
        // Limit the temporary output even when the declared size is forged.
        for (let start = 0; start < compressed.length; start += 4096) {
          const end = Math.min(start + 4096, compressed.length);
          inflate.push(compressed.subarray(start, end), end === compressed.length);
        }
      } catch (error) {
        if (error instanceof ZipArchiveError) throw error;
        invalid('An entry contains invalid compressed data.');
      }
      if (written !== output.length) invalid('An entry expanded to fewer bytes than declared.');
    }
    if (crc32(output) !== crc) invalid('An entry failed its checksum.');
    return output;
  }

  const entries = records.map(record => record.entry);
  return {
    entries, totalCompressed, totalUncompressed,
    fixedCount: entries.filter(entry => entry.encodingFixed).length,
    dangerCount: entries.filter(entry => entry.risk === 'danger').length,
    warnCount: entries.filter(entry => entry.risk === 'warn').length,
    extractEntry,
    rebuildCleanZip: () => createCleanZip(entries.filter(entry => !entry.directory && entry.risk === 'safe')
      .map(entry => ({ name: entry.name, data: extractEntry(entry.id) })), 6),
  };
}

export function cleanFileName(name: string): string {
  let flat = (name.trim().split(/[/\\]/).at(-1) || 'file').normalize('NFC');
  flat = Array.from(flat, char => invalidName.test(char) ? '_' : char).join('').replace(/[. ]+$/, '') || 'file';
  return deviceName.test(flat) ? `_${flat}` : flat;
}

type ZipFile = { name: Uint8Array; data: Uint8Array; flags: number };

function writeZip(files: ZipFile[], level: 0 | 6): Uint8Array {
  let localSize = 0;
  let centralSize = 0;
  const records = files.map(({ name, data, flags }) => {
    let compressed = level === 0 ? data : deflateSync(data, { level });
    if (compressed.length >= data.length || excessiveRatio(data.length, compressed.length)) compressed = data;
    if (name.length > 0xffff) throw new ZipArchiveError('size', 'A ZIP filename is too long.');
    const record = { name, flags, data, compressed, offset: localSize, method: compressed === data ? 0 : 8, crc: crc32(data) };
    localSize += 30 + name.length + compressed.length;
    centralSize += 46 + name.length;
    return record;
  });

  const size = localSize + centralSize + 22;
  if (size > MAX_ARCHIVE_BYTES) throw new ZipArchiveError('size', 'The generated ZIP exceeds 96 MiB.');
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  const u16 = (offset: number, value: number) => view.setUint16(offset, value, true);
  const u32 = (offset: number, value: number) => view.setUint32(offset, value, true);
  let central = localSize;
  for (const { name, flags, data, compressed, offset, method, crc } of records) {
    u32(offset, localSignature);
    u32(central, centralSignature);
    u16(central + 4, 20);
    // Local and central headers share this block beginning at "version needed".
    for (const start of [offset + 4, central + 6]) {
      u16(start, 20);
      u16(start + 2, flags);
      u16(start + 4, method);
      u16(start + 8, 0x2821); // DOS date 2000-01-01, midnight
      u32(start + 10, crc);
      u32(start + 14, compressed.length);
      u32(start + 18, data.length);
      u16(start + 22, name.length);
    }
    u32(central + 42, offset);
    bytes.set(name, offset + 30);
    bytes.set(compressed, offset + 30 + name.length);
    bytes.set(name, central + 46);
    central += 46 + name.length;
  }
  u32(central, eocdSignature);
  u16(central + 8, files.length);
  u16(central + 10, files.length);
  u32(central + 12, centralSize);
  u32(central + 16, localSize);
  return bytes;
}

export function createCleanZip(files: CleanFile[], level: 0 | 6 = 6): Uint8Array {
  if (files.length > MAX_ARCHIVE_FILES) throw new ZipArchiveError('count', 'Choose up to 50 files.');
  if (files.reduce((total, file) => total + file.data.length, 0) > MAX_ARCHIVE_BYTES) {
    throw new ZipArchiveError('size', 'The files exceed 96 MiB.');
  }
  const used = new Set<string>();
  return writeZip(files.map(({ name, data }) => {
    const clean = cleanFileName(name);
    const dot = clean.lastIndexOf('.');
    const stem = dot > 0 ? clean.slice(0, dot) : clean;
    const ext = dot > 0 ? clean.slice(dot) : '';
    let unique = clean;
    for (let suffix = 2; used.has(unique.toLowerCase()); suffix++) unique = `${stem} (${suffix})${ext}`;
    used.add(unique.toLowerCase());
    return { name: encoder.encode(unique), data, flags: utf8Flag };
  }), level);
}

export function createDemoRiskyZip(): Uint8Array {
  return writeZip([
    { name: encoder.encode('한글 메모.txt'.normalize('NFD')), data: encoder.encode('한글 메모 예시'), flags: utf8Flag },
    // CP949 bytes for "안내.txt".
    { name: Uint8Array.of(0xbe, 0xc8, 0xb3, 0xbb, 0x2e, 0x74, 0x78, 0x74), data: encoder.encode('파일명 복원 예시'), flags: 0 },
    { name: encoder.encode('청구서.pdf.exe'), data: encoder.encode('Inert sample text'), flags: utf8Flag },
  ], 0);
}
