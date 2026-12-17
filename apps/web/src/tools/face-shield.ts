export type MaskStyle = 'mosaic' | 'blur' | 'solid';
export type MaskShape = 'rect' | 'ellipse';
export type MaskRegion = {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  active: boolean;
  shape: MaskShape;
  label?: string;
};

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(n, max));
}

function bounds(start: number, length: number, limit: number) {
  const min = Math.min(8, limit);
  const left = clamp(Math.floor(Math.min(start, start + length)), 0, limit - min);
  const right = clamp(Math.ceil(Math.max(start, start + length)), left + min, limit);
  return [left, right - left];
}

export function clampRegion(region: MaskRegion, width: number, height: number): MaskRegion {
  const [x, w] = bounds(region.x, region.w, width);
  const [y, h] = bounds(region.y, region.h, height);
  return { ...region, x, y, w, h };
}

function contains(r: MaskRegion, x: number, y: number) {
  if (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h) return false;
  return r.shape === 'rect' || (2 * (x - r.x) / r.w - 1) ** 2 + (2 * (y - r.y) / r.h - 1) ** 2 <= 1;
}

export function hitTestRegion(regions: readonly MaskRegion[], x: number, y: number): MaskRegion | undefined {
  // Inactive masks stay selectable so clicking can restore them.
  for (let i = regions.length - 1; i >= 0; i--) {
    if (contains(regions[i], x, y)) return regions[i];
  }
}

function boxPass(src: Uint8ClampedArray, dst: Uint8ClampedArray, lines: number, length: number,
  lineStride: number, step: number, radius: number) {
  for (let line = 0; line < lines; line++) {
    const start = line * lineStride;
    let red = 0, green = 0, blue = 0;
    for (let i = -radius; i < length; i++) {
      if (i + radius < length) {
        const k = start + (i + radius) * step;
        red += src[k]; green += src[k + 1]; blue += src[k + 2];
      }
      if (i < 0) continue;
      if (i > radius) {
        const k = start + (i - radius - 1) * step;
        red -= src[k]; green -= src[k + 1]; blue -= src[k + 2];
      }
      const count = Math.min(i + radius, length - 1) - Math.max(i - radius, 0) + 1;
      const k = start + i * step;
      dst[k] = red / count;
      dst[k + 1] = green / count;
      dst[k + 2] = blue / count;
    }
  }
}

function blur(pixels: Uint8ClampedArray, width: number, region: MaskRegion, radius: number) {
  const { x, y, w, h } = region;
  const local = new Uint8ClampedArray(w * h * 4);
  const scratch = new Uint8ClampedArray(local.length);
  for (let row = 0; row < h; row++) {
    const k = ((row + y) * width + x) * 4;
    local.set(pixels.subarray(k, k + w * 4), row * w * 4);
  }
  for (let pass = 0; pass < 3; pass++) {
    boxPass(local, scratch, h, w, w * 4, 4, radius);
    boxPass(scratch, local, w, h, 4, w * 4, radius);
  }
  return local;
}

export function applyMaskRegionsToPixels(
  pixels: Uint8ClampedArray, width: number, height: number, regions: readonly MaskRegion[],
  style: MaskStyle, strength: number, solidColor: [number, number, number] = [18, 22, 32],
): Uint8ClampedArray {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0
    || pixels.length !== width * height * 4 || !Number.isFinite(strength)) {
    throw new RangeError('Invalid RGBA input or strength');
  }
  const out = new Uint8ClampedArray(pixels);
  const blockSize = clamp(Math.round(strength), 4, 48);
  for (const region of regions) {
    if (region.active !== true) continue;
    const r = clampRegion(region, width, height);
    const blurred = style === 'blur' ? blur(out, width, r, Math.round(blockSize / 2)) : null;
    const step = style === 'mosaic' ? blockSize : Math.max(r.w, r.h);
    for (let top = r.y; top < r.y + r.h; top += step) {
      const bottom = Math.min(top + step, r.y + r.h);
      for (let left = r.x; left < r.x + r.w; left += step) {
        const right = Math.min(left + step, r.x + r.w);
        let [red, green, blue] = solidColor;
        if (style === 'mosaic') {
          red = green = blue = 0;
          for (let y = top; y < bottom; y++) {
            for (let x = left; x < right; x++) {
              const k = (y * width + x) * 4;
              red += out[k]; green += out[k + 1]; blue += out[k + 2];
            }
          }
          const count = (right - left) * (bottom - top);
          red = Math.round(red / count);
          green = Math.round(green / count);
          blue = Math.round(blue / count);
        }
        for (let y = top; y < bottom; y++) {
          for (let x = left; x < right; x++) {
            if (r.shape === 'ellipse' && !contains(r, x + 0.5, y + 0.5)) continue;
            const k = (y * width + x) * 4;
            const i = ((y - r.y) * r.w + x - r.x) * 4;
            out[k] = blurred ? blurred[i] : red;
            out[k + 1] = blurred ? blurred[i + 1] : green;
            out[k + 2] = blurred ? blurred[i + 2] : blue;
            out[k + 3] = 255;
          }
        }
      }
    }
  }
  return out;
}
