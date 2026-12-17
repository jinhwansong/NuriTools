import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_IMAGE_BYTES, detectFormat, inspectMetadata } from '@nuritools/meta-cleaner-core';
import {
  convertHeicToCleanJpeg,
  decodeHeicWithWasm,
  isHeicContainer,
} from '../src/heic.ts';

// Minimal 32x16 solid-red HEVC-in-HEIF (350 bytes)
const SAMPLE_HEIC_32X16 = Uint8Array.from(
  Buffer.from(
    'AAAAGGZ0eXBoZWljAAAAAG1pZjFoZWljAAABKW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAHBpY3QAAAAAAAAAAAAAAAAAAAAADnBpdG0AAAAAAAEAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAK1pcHJwAAAAkGlwY28AAAAUaXNwZQAAAAAAAAAgAAAAEAAAAHRodmNDAQFgAAAAkAAAAAAAHvAA/P34+AAADwOgAAEAGEABDAH//wFgAAADAJAAAAMAAAMAHpWYCaEAAQAoQgEBAWAAAAMAkAAAAwAAAwAeoEIRZZWaryvAWgIAAAMAAgAAAwAyEKIAAQAGRAHBc9CJAAAAFWlwbWEAAAAAAAAAAQABAgGCAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAAUkAAAAVAAAAHW1kYXQAAAARKAGvHYDwDgj/iXn36hZVfng=',
    'base64',
  ),
);

// Same 32x16 HEIC with `irot` 90deg CCW transform -> upright 16x32 (360 bytes)
const SAMPLE_HEIC_ROTATED_16X32 = Uint8Array.from(
  Buffer.from(
    'AAAAGGZ0eXBoZWljAAAAAG1pZjFoZWljAAABM21ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAHBpY3QAAAAAAAAAAAAAAAAAAAAADnBpdG0AAAAAAAEAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAALdpcHJwAAAAmWlwY28AAAAUaXNwZQAAAAAAAAAgAAAAEAAAAHRodmNDAQFgAAAAkAAAAAAAHvAA/P34+AAADwOgAAEAGEABDAH//wFgAAADAJAAAAMAAAMAHpWYCaEAAQAoQgEBAWAAAAMAkAAAAwAAAwAeoEIRZZWaryvAWgIAAAMAAgAAAwAyEKIAAQAGRAHBc9CJAAAACWlyb3QBAAAAFmlwbWEAAAAAAAAAAQABAwGCAwAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAFTAAAAFQAAAB1tZGF0AAAAESgBrx2A8A4I/4l59+oWVX54',
    'base64',
  ),
);

// Verified 16x16 JPEG with one COM metadata segment (proves post-encode cleanMetadata strips any metadata)
const JPEG_WITH_COM = Uint8Array.from(
  Buffer.from(
    '/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYzLjI0LjEwMAD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABMAAEBAAAAAAAAAAAAAAAAAAAABgEBAQAAAAAAAAAAAAAAAAAABQcQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAAQABADASIAAhEAAxEA/9oADAMBAAIRAxEAPwCZAKp+/9k=',
    'base64',
  ),
);

function makeFtyp(majorBrand, compatibleBrands = [], declaredSize) {
  const payloadLen = 16 + compatibleBrands.length * 4;
  const buf = new Uint8Array(payloadLen);
  const view = new DataView(buf.buffer);
  view.setUint32(0, declaredSize ?? payloadLen, false);
  buf.set(Buffer.from('ftyp', 'ascii'), 4);
  buf.set(Buffer.from(majorBrand, 'ascii'), 8);
  for (let i = 0; i < compatibleBrands.length; i++) {
    buf.set(Buffer.from(compatibleBrands[i], 'ascii'), 16 + i * 4);
  }
  return buf;
}

test('isHeicContainer accepts valid ISO BMFF HEIC/HEIF major and compatible brands', () => {
  for (const brand of ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heim', 'heis', 'hevm', 'hevs']) {
    assert.equal(isHeicContainer(makeFtyp(brand)), true, `major brand ${brand}`);
    assert.equal(isHeicContainer(makeFtyp('isom', ['iso2', brand])), true, `compatible brand ${brand}`);
  }
  assert.equal(isHeicContainer(SAMPLE_HEIC_32X16), true);
  assert.equal(isHeicContainer(SAMPLE_HEIC_ROTATED_16X32), true);
});

test('isHeicContainer rejects JPEG, PNG, MP4, truncated buffers, fake .heic, and out-of-box brands', () => {
  assert.equal(isHeicContainer(new Uint8Array(0)), false);
  assert.equal(isHeicContainer(new Uint8Array(15)), false);
  assert.equal(isHeicContainer(JPEG_WITH_COM), false);
  assert.equal(isHeicContainer(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])), false);
  assert.equal(isHeicContainer(new TextEncoder().encode('not a real heic file at all')), false);
  assert.equal(isHeicContainer(makeFtyp('isom', ['iso2', 'avc1', 'mp41'])), false);
  assert.equal(isHeicContainer(makeFtyp('heic', [], 12)), false); // invalid ftyp size < 16
  // 'heic' appears after declared ftyp boxSize (16 bytes) -> must be ignored
  assert.equal(isHeicContainer(makeFtyp('isom', ['heic'], 16)), false);
});

test('decodeHeicWithWasm decodes real HEIC samples and applies irot orientation upright', async () => {
  const plain = await decodeHeicWithWasm(SAMPLE_HEIC_32X16);
  assert.equal(plain.width, 32);
  assert.equal(plain.height, 16);
  assert.equal(plain.data.length, 32 * 16 * 4);
  // Solid red pixel check (allowing slight YUV420 chroma conversion tolerance)
  assert.ok(plain.data[0] >= 245, `expected red channel >= 245, got ${plain.data[0]}`);
  assert.ok(plain.data[1] <= 10, `expected green channel <= 10, got ${plain.data[1]}`);
  assert.ok(plain.data[2] <= 10, `expected blue channel <= 10, got ${plain.data[2]}`);
  assert.equal(plain.data[3], 255);

  const rotated = await decodeHeicWithWasm(SAMPLE_HEIC_ROTATED_16X32);
  assert.equal(rotated.width, 16);
  assert.equal(rotated.height, 32);
  assert.equal(rotated.data.length, 16 * 32 * 4);
});

test('decodeHeicWithWasm and convertHeicToCleanJpeg fail closed on malformed or invalid inputs', async () => {
  await assert.rejects(() => decodeHeicWithWasm(new Uint8Array(0)));
  await assert.rejects(() => decodeHeicWithWasm(new TextEncoder().encode('fake-heic-payload-123456')));
  // Valid ftyp header but truncated/corrupt HEIC body
  const corruptHeic = Uint8Array.from([...makeFtyp('heic', ['mif1']), 0x00, 0x00, 0x00, 0x08, 0x6d, 0x65, 0x74, 0x61]);
  assert.equal(isHeicContainer(corruptHeic), true);
  await assert.rejects(() => decodeHeicWithWasm(corruptHeic));
  await assert.rejects(() => convertHeicToCleanJpeg(corruptHeic, 'broken.heic'));

  // Oversized buffer (> 32 MiB)
  const oversized = new Uint8Array(MAX_IMAGE_BYTES + 1);
  oversized.set(makeFtyp('heic'), 0);
  await assert.rejects(() => convertHeicToCleanJpeg(oversized, 'huge.heic'));
});

test('convertHeicToCleanJpeg decodes HEIC via WASM, strips metadata via cleanMetadata, and returns MetadataCleanOutput', async (t) => {
  const prevOffscreen = globalThis.OffscreenCanvas;
  const prevBitmap = globalThis.createImageBitmap;
  let capturedDims = null;

  globalThis.createImageBitmap = undefined;
  globalThis.OffscreenCanvas = class MockOffscreenCanvas {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      capturedDims = { width, height };
    }
    getContext(kind) {
      if (kind !== '2d') return null;
      return {
        createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: () => {},
      };
    }
    async convertToBlob({ type }) {
      assert.equal(type, 'image/jpeg');
      return new Blob([JPEG_WITH_COM], { type: 'image/jpeg' });
    }
  };
  t.after(() => {
    globalThis.OffscreenCanvas = prevOffscreen;
    globalThis.createImageBitmap = prevBitmap;
  });

  const result = await convertHeicToCleanJpeg(SAMPLE_HEIC_ROTATED_16X32, 'IMG_4021.HEIC');
  assert.deepEqual(capturedDims, { width: 16, height: 32 });
  assert.equal(result.fileName, 'IMG_4021.HEIC');
  assert.equal(result.cleanedFileName, 'IMG_4021.clean.jpg');
  assert.equal(result.format, 'jpeg');
  assert.equal(result.orientationPreserved, true);
  assert.equal(result.losslessGuaranteed, false);
  assert.equal(result.originalBytes, SAMPLE_HEIC_ROTATED_16X32.byteLength);
  assert.equal(result.cleanedBytes, result.cleanedData.byteLength);
  assert.equal(result.removedBytes, result.originalBytes - result.cleanedBytes);
  assert.equal(result.removedFields.length, 1);
  assert.equal(result.removedFields[0].key, 'HEIC_CONVERT');
  assert.equal(result.reportAfter.findings.length, 0);
  assert.equal(detectFormat(result.cleanedData, result.cleanedFileName), 'jpeg');

  // Re-inspect cleaned JPEG to guarantee zero remaining metadata blocks
  const recheck = await inspectMetadata(result.cleanedData, result.cleanedFileName);
  assert.equal(recheck.findings.length, 0);
});
