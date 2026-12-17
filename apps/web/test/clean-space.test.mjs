import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDHashHex, hammingDistanceHex, groupExactDuplicates, groupSimilarPhotos,
  topLargestFiles, exportCleanupCsv, exportCleanupJson,
} from '../src/tools/clean-space.ts';

function photo(id, hash, size = 10, width = 400) {
  return { id, name: `photo-${id}.png`, path: `album/photo-${id}.png`, size, sha256: String(id),
    width, height: 300, isImage: true, dhash: hash.toString(16).padStart(16, '0') };
}

test('dHash encodes adjacent comparisons by row and counts differing bits', () => {
  const grid = Uint8Array.from({ length: 72 }, (_, i) => 20 * (i % 9));
  const a = computeDHashHex(grid);
  assert.equal(a, '0000000000000000');
  assert.equal(hammingDistanceHex(a, a), 0);
  const inverse = computeDHashHex(grid.map(x => 255 - x));
  assert.equal(inverse, 'ffffffffffffffff');
  assert.equal(hammingDistanceHex(a, inverse), 64);
  for (let i = 0; i < 72; i += 9) grid[i] = 30;
  const changed = computeDHashHex(grid);
  assert.equal(changed, '8080808080808080');
  assert.equal(hammingDistanceHex(a, changed), 8);
});

test('rejects malformed grids and hashes', () => {
  assert.throws(() => computeDHashHex(new Uint8Array(71)), RangeError);
  assert.throws(() => hammingDistanceHex('x', 'f'.repeat(16)), RangeError);
});

test('exact matches require both size and digest, sort by savings and keep a stable id', () => {
  const files = [photo(1, 0), photo(2, 0, 30), photo(3, 0), photo(4, 0), photo(5, 0, 30), photo(6, 0, 31)];
  for (const file of files) file.sha256 = 'same';
  const groups = groupExactDuplicates(files);
  assert.deepEqual(groups.map(g => [g.keepId, g.reclaimableBytes]), [[2, 30], [1, 20]]);
  assert.deepEqual(groupExactDuplicates([...files].reverse()), groups);
});

test('similarity is transitive and the highest resolution wins over byte size', () => {
  const files = [photo(1, 0, 80), photo(2, 3, 20, 800), photo(3, 1), photo(4, 255), { ...photo(5, 1), isImage: false }];
  const groups = groupSimilarPhotos(files, 1);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].maxDistance, 2);
  assert.equal(groups[0].keepId, 2);
  assert.equal(groups[0].reclaimableBytes, 90);
  assert.deepEqual(groupSimilarPhotos(files, 0), []);
});

test('equal resolution prefers larger file and exact copies are counted once', () => {
  const files = [photo(1, 0), { ...photo(2, 0), sha256: '1' }, photo(3, 0, 30)];
  const [group] = groupSimilarPhotos(files, 0);
  assert.deepEqual(group.items.map(f => f.id), [3, 1]);
  assert.equal(group.keepId, 3);
  assert.equal(group.reclaimableBytes + groupExactDuplicates(files)[0].reclaimableBytes, 20);
  assert.deepEqual(groupSimilarPhotos(files.slice(0, 2)), []);
});

test('largest files use descending sizes without mutating scan order', () => {
  const files = Array.from({ length: 24 }, (_, id) => photo(id, 0, id));
  assert.equal(topLargestFiles(files).length, 20);
  assert.deepEqual(topLargestFiles(files, 2).map(f => f.id), [23, 22]);
  assert.equal(files[0].id, 0);
});

test('CSV quotes commas, quotes and line breaks and guards formula prefixes in names and paths', () => {
  const files = ['=', '+', '-', '@'].map((prefix, i) => ({
    ...photo(i, 0), name: prefix + 'file,"x"', path: prefix + 'dir\r\nname', sha256: 'same',
  }));
  const exact = groupExactDuplicates(files);
  const csv = exportCleanupCsv(exact, []);
  for (const prefix of ['=', '+', '-', '@']) {
    assert.ok(csv.includes(`"'${prefix}file,""x"""`));
    assert.ok(csv.includes(`"'${prefix}dir\r\nname"`));
  }
  assert.ok(csv.endsWith('\r\n'));
  assert.deepEqual(JSON.parse(exportCleanupJson({ count: 4 }, exact, [])), { summary: { count: 4 }, exact, similar: [] });
});
