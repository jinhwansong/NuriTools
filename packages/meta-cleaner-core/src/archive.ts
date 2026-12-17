import {zipSync} from 'fflate';

const MAX_FILES = 20;
const MAX_BYTES = 96 * 1024 * 1024;
const MAX_NAME_BYTES = 255;
const encoder = new TextEncoder();
const windowsDevice = /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])$/i;

function fitName(value: string, byteLimit: number): string {
  const {read} = encoder.encodeInto(value, new Uint8Array(byteLimit));
  return value.slice(0, read);
}

export function archiveCopies(copies: readonly {name: string; data: Uint8Array}[]): Uint8Array {
  if (copies.length < 1 || copies.length > MAX_FILES) {
    throw new RangeError('ZIP으로 저장할 사본은 1개부터 20개까지 선택할 수 있습니다.');
  }

  let total = 0;
  for (const {data} of copies) {
    total += data.byteLength;
    if (total > MAX_BYTES) throw new RangeError('ZIP으로 저장할 사본은 합계 96 MiB까지 지원합니다.');
  }

  const entries: Record<string, Uint8Array> = Object.create(null);
  const used = new Set<string>();
  for (const {name, data} of copies) {
    const basename = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
    const safe = basename.normalize('NFC').replace(/[<>:"|?*\u0000-\u001f\u007f\uD800-\uDFFF]/gu, '_')
      .trimStart().replace(/[ .]+$/u, '');
    const ending = safe.match(/(?:\.clean(?:\.[^.]+)?|\.[^.]+)$/i)?.[0] ?? '';
    let stem = safe.slice(0, safe.length - ending.length) || 'copy';
    if (windowsDevice.test(stem.split('.', 1)[0].trimEnd())) stem = '_' + stem;

    // Leave room for the stem and collision suffix even for an unusually long extension.
    const extension = fitName(ending, MAX_NAME_BYTES - 32);
    const stemBudget = MAX_NAME_BYTES - encoder.encode(extension).length;
    for (let sequence = 1; ; sequence++) {
      const suffix = sequence === 1 ? '' : ' (' + sequence + ')';
      const entry = (fitName(stem, stemBudget - suffix.length) + suffix + extension).replace(/[ .]+$/u, '');
      const key = entry.toUpperCase().normalize('NFC');
      if (used.has(key)) continue;
      used.add(key);
      entries[entry] = data;
      break;
    }
  }

  return zipSync(entries, {level: 0, mtime: new Date(2000, 0, 1)});
}
