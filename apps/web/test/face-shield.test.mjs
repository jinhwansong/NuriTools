import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMaskRegionsToPixels, clampRegion, hitTestRegion } from '../src/tools/face-shield.ts';

const rect = { id: 1, x: 0, y: 0, w: 8, h: 8, active: true, shape: 'rect' };
const ellipse = { ...rect, id: 2, shape: 'ellipse' };
const pixels = Uint8ClampedArray.from({ length: 12 * 8 * 4 }, (_, i) => i % 4 === 3 ? 255 : Math.floor(i / 4));
const at = (buffer, x, y) => [...buffer.slice(4 * (y * 12 + x), 4 * (y * 12 + x + 1))];

test('negative drags normalize and clip to bounds without changing the input', () => {
  const drag = { ...rect, x: 12, y: 18, w: -19, h: -10 };
  assert.deepEqual(clampRegion(drag, 10, 20), { ...rect, w: 10, y: 8, h: 10 });
  assert.equal(drag.w, -19);
});

test('minimum dimensions fit even at edges or on tiny images', () => {
  assert.deepEqual(clampRegion({ ...rect, x: 50, y: -10, w: 1, h: 1 }, 20, 16), { ...rect, x: 12 });
  assert.deepEqual(clampRegion(rect, 3, 4), { ...rect, w: 3, h: 4 });
});

test('mosaic averages each block including partial blocks', () => {
  const result = applyMaskRegionsToPixels(pixels, 12, 8, [{ ...rect, w: 9 }], 'mosaic', 1);
  assert.deepEqual(at(result, 0, 0), [20, 20, 20, 255]);
  assert.deepEqual(at(result, 3, 3), at(result, 0, 0));
  assert.deepEqual(at(result, 4, 3), [24, 24, 24, 255]);
  assert.deepEqual(at(result, 8, 0), [26, 26, 26, 255]);
  assert.deepEqual(at(result, 9, 0), at(pixels, 9, 0));
});

test('blur spreads an impulse in both axes and preserves uniform colors', () => {
  const source = new Uint8ClampedArray(12 * 8 * 4);
  source[(4 * 12 + 4) * 4] = 255;
  const result = applyMaskRegionsToPixels(source, 12, 8, [rect], 'blur', 6);
  assert.ok(at(result, 4, 4)[0] < 255);
  assert.ok(at(result, 5, 5)[0] > 0);
  assert.deepEqual(at(result, 8, 4), at(source, 8, 4));
  source.fill(255);
  assert.deepEqual(applyMaskRegionsToPixels(source, 12, 8, [rect], 'blur', 32), source);
});

test('solid replaces RGBA with opaque default or selected color', () => {
  assert.deepEqual(at(applyMaskRegionsToPixels(pixels, 12, 8, [rect], 'solid', 8), 0, 0), [18, 22, 32, 255]);
  assert.deepEqual(at(applyMaskRegionsToPixels(pixels, 12, 8, [rect], 'solid', 8, [1, 2, 3]), 7, 7), [1, 2, 3, 255]);
});

for (const style of ['mosaic', 'blur', 'solid']) {
  test(`${style} respects ellipse corners, inactive masks and input ownership`, () => {
    const before = pixels.slice();
    const result = applyMaskRegionsToPixels(pixels, 12, 8, [ellipse], style, 6);
    assert.deepEqual(at(result, 0, 0), at(before, 0, 0));
    assert.deepEqual(at(result, 7, 7), at(before, 7, 7));
    assert.notDeepEqual(at(result, 3, 0), at(before, 3, 0));
    const unmasked = applyMaskRegionsToPixels(pixels, 12, 8, [{ ...rect, active: false }], style, 6);
    assert.notEqual(unmasked, pixels);
    assert.deepEqual(unmasked, before);
    assert.deepEqual(pixels, before);
  });
}

test('hit testing checks the topmost shape including consented regions', () => {
  const regions = [rect, { ...ellipse, active: false }];
  assert.equal(hitTestRegion(regions, 4, 4), regions[1]);
  assert.equal(hitTestRegion(regions, 0, 0), rect);
  assert.equal(hitTestRegion(regions, 8, 8), undefined);
});
