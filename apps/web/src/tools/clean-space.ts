export type ScannedFile = {
  id: number;
  name: string;
  path: string;
  size: number;
  sha256: string;
  isImage: boolean;
  width?: number;
  height?: number;
  dhash?: string;
};

export type DuplicateGroup = {
  key: string;
  keepId: number;
  items: ScannedFile[];
  reclaimableBytes: number;
};

export type SimilarGroup = DuplicateGroup & { maxDistance: number };

export function computeDHashHex(luma9x8: Uint8Array): string {
  if (luma9x8.length !== 72) throw new RangeError('Expected a 9 × 8 luminance grid');
  let hex = '';
  for (let row = 0; row < 72; row += 9) {
    let byte = 0;
    for (let i = row; i < row + 8; i++) {
      byte = (byte << 1) | Number(luma9x8[i] > luma9x8[i + 1]);
    }
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

const validHash = /^[0-9a-f]{16}$/i;
const bits = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

export function hammingDistanceHex(a: string, b: string): number {
  if (!validHash.test(a) || !validHash.test(b)) throw new RangeError('Expected 64-bit hashes');
  let distance = 0;
  for (let i = 0; i < 16; i++) distance += bits[parseInt(a[i], 16) ^ parseInt(b[i], 16)];
  return distance;
}

function bySavings(a: DuplicateGroup, b: DuplicateGroup) {
  return b.reclaimableBytes - a.reclaimableBytes || a.keepId - b.keepId;
}

function byQuality(a: ScannedFile, b: ScannedFile) {
  return (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0)
    || b.size - a.size || a.id - b.id;
}

function byContent(files: readonly ScannedFile[]) {
  const groups = new Map<string, ScannedFile[]>();
  for (const file of files) {
    const key = file.sha256 ? `${file.size}:${file.sha256}` : `unhashed:${file.id}`;
    const items = groups.get(key);
    if (items) items.push(file);
    else groups.set(key, [file]);
  }
  for (const items of groups.values()) items.sort(byQuality);
  return groups;
}

export function groupExactDuplicates(files: readonly ScannedFile[]): DuplicateGroup[] {
  const groups: DuplicateGroup[] = [];
  for (const [key, items] of byContent(files)) {
    if (items.length < 2) continue;
    groups.push({ key, items, keepId: items[0].id, reclaimableBytes: items[0].size * (items.length - 1) });
  }
  return groups.sort(bySavings);
}

export function groupSimilarPhotos(files: readonly ScannedFile[], maxDistance = 8): SimilarGroup[] {
  // Only exact-group keepers enter the second comparison, so savings never overlap.
  const photos = [...byContent(files).values()].map(items => items[0])
    .filter((file): file is ScannedFile & { dhash: string } =>
      file.isImage && !!file.dhash && validHash.test(file.dhash));
  const parent = photos.map((_, i) => i);
  function root(i: number) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let i = 0; i < photos.length; i++) {
    for (let j = 0; j < i; j++) {
      if (hammingDistanceHex(photos[i].dhash, photos[j].dhash) <= maxDistance) {
        parent[root(i)] = root(j);
      }
    }
  }
  const clusters = new Map<number, typeof photos>();
  photos.forEach((photo, i) => {
    const key = root(i);
    const items = clusters.get(key);
    if (items) items.push(photo);
    else clusters.set(key, [photo]);
  });
  const groups: SimilarGroup[] = [];
  for (const items of clusters.values()) {
    if (items.length < 2) continue;
    items.sort(byQuality);
    // The endpoints of a chain may be farther apart than the matching threshold.
    let distance = 0;
    for (let i = 1; i < items.length; i++) {
      for (let j = 0; j < i; j++) {
        distance = Math.max(distance, hammingDistanceHex(items[i].dhash, items[j].dhash));
      }
    }
    const keepId = items[0].id;
    const reclaimableBytes = items.reduce((sum, file) => sum + file.size, 0) - items[0].size;
    groups.push({ key: `similar:${keepId}`, keepId, items, reclaimableBytes, maxDistance: distance });
  }
  return groups.sort(bySavings);
}

export function topLargestFiles(files: readonly ScannedFile[], limit = 20): ScannedFile[] {
  return [...files].sort((a, b) => b.size - a.size || a.id - b.id).slice(0, Math.max(0, limit));
}

function csvCell(value: string | number) {
  const text = String(value);
  const prefix = /^\s*[=+@-]|^[\t\r\n]/.test(text) ? "'" : '';
  return `"${prefix}${text.replace(/"/g, '""')}"`;
}

export function exportCleanupCsv(exact: readonly DuplicateGroup[], similar: readonly SimilarGroup[]): string {
  const rows = ['type,group,action,name,path,bytes,sha256,dhash,width,height'];
  for (const [type, groups] of [['exact', exact], ['similar', similar]] as const) {
    for (const group of groups) {
      for (const file of group.items) {
        rows.push([type, group.key, file.id === group.keepId ? 'keep' : 'review', file.name,
          file.path, file.size, file.sha256, file.dhash ?? '', file.width ?? '', file.height ?? '']
          .map(csvCell).join(','));
      }
    }
  }
  return rows.join('\r\n') + '\r\n';
}

export function exportCleanupJson(summary: unknown, exact: readonly DuplicateGroup[], similar: readonly SimilarGroup[]): string {
  return JSON.stringify({ summary, exact, similar }, null, 2);
}
