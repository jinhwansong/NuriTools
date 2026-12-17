function parseRgb(hex: string): [number, number, number] {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('Expected #RRGGBB');
  return [
    parseInt(hex.slice(1,3),16),
    parseInt(hex.slice(3,5),16),
    parseInt(hex.slice(5,7),16),
  ];
}

function luminance(hex: string) {
  const [r,g,b] = parseRgb(hex).map(value => {
    const channel = value / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel+.055)/1.055)**2.4;
  });
  return .2126*r + .7152*g + .0722*b;
}

function rgbToHsl(r255: number, g255: number, b255: number): [number, number, number] {
  const r = r255 / 255, g = g255 / 255, b = b255 / 255;
  const max = Math.max(r,g,b), min = Math.min(r,g,b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = l > .5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return [h, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const clampedL = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * clampedL - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = clampedL - c / 2;
  let r = 0, g = 0, b = 0;
  if (hue < 60) [r,g,b] = [c,x,0];
  else if (hue < 120) [r,g,b] = [x,c,0];
  else if (hue < 180) [r,g,b] = [0,c,x];
  else if (hue < 240) [r,g,b] = [0,x,c];
  else if (hue < 300) [r,g,b] = [x,0,c];
  else [r,g,b] = [c,0,x];
  const toByte = (v: number) => Math.max(0, Math.min(255, Math.round((v + m) * 255))).toString(16).padStart(2,'0');
  return '#' + toByte(r) + toByte(g) + toByte(b);
}

export function parseColorInput(raw: string, allowShortHex = false): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const cleanHex = trimmed.replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(cleanHex)) return '#' + cleanHex.toLowerCase();
  if (allowShortHex && /^[0-9a-f]{3}$/i.test(cleanHex)) {
    return '#' + cleanHex.toLowerCase().split('').map(c => c + c).join('');
  }

  const rgbMatch = /^rgb\(\s*(\d{1,3})\s*(?:,\s*(\d{1,3})\s*,\s*(\d{1,3})|\s+(\d{1,3})\s+(\d{1,3}))\s*\)$/i.exec(trimmed);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2] ?? rgbMatch[4]);
    const b = Number(rgbMatch[3] ?? rgbMatch[5]);
    if (r <= 255 && g <= 255 && b <= 255) {
      return '#' + [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('');
    }
    return null;
  }

  const hslMatch = /^hsl\(\s*(\d+(?:\.\d+)?)(?:deg)?\s*(?:,\s*(\d+(?:\.\d+)?)%\s*,\s*(\d+(?:\.\d+)?)%|\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%)\s*\)$/i.exec(trimmed);
  if (hslMatch) {
    const h = Number(hslMatch[1]);
    const s = Number(hslMatch[2] ?? hslMatch[4]);
    const l = Number(hslMatch[3] ?? hslMatch[5]);
    if (h >= 0 && h <= 360 && s >= 0 && s <= 100 && l >= 0 && l <= 100) {
      return hslToHex(h, s / 100, l / 100);
    }
    return null;
  }

  return null;
}

export function contrast(foreground: string,background: string) {
  const a = luminance(foreground), b = luminance(background);
  const ratio = (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  return {ratio,aa:ratio>=4.5,aaa:ratio>=7};
}

export function suggestContrastColor(foreground: string, background: string, target = 4.5): string {
  if (contrast(foreground, background).ratio >= target) return foreground.toLowerCase();
  const [r,g,b] = parseRgb(foreground);
  const [h,s,l] = rgbToHsl(r,g,b);

  let darkCandidate: {hex: string; delta: number} | null = null;
  if (contrast('#000000', background).ratio >= target) {
    let lo = 0, hi = l;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (contrast(hslToHex(h,s,mid), background).ratio >= target) lo = mid;
      else hi = mid;
    }
    let hex = hslToHex(h,s,lo);
    let step = lo;
    while (contrast(hex, background).ratio < target && step > 0) {
      step = Math.max(0, step - 1 / 255);
      hex = hslToHex(h,s,step);
    }
    if (contrast(hex, background).ratio >= target) {
      darkCandidate = {hex, delta: Math.abs(l - step)};
    }
  }

  let lightCandidate: {hex: string; delta: number} | null = null;
  if (contrast('#ffffff', background).ratio >= target) {
    let lo = l, hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (contrast(hslToHex(h,s,mid), background).ratio >= target) hi = mid;
      else lo = mid;
    }
    let hex = hslToHex(h,s,hi);
    let step = hi;
    while (contrast(hex, background).ratio < target && step < 1) {
      step = Math.min(1, step + 1 / 255);
      hex = hslToHex(h,s,step);
    }
    if (contrast(hex, background).ratio >= target) {
      lightCandidate = {hex, delta: Math.abs(step - l)};
    }
  }

  if (darkCandidate && lightCandidate) {
    return darkCandidate.delta <= lightCandidate.delta ? darkCandidate.hex : lightCandidate.hex;
  }
  if (darkCandidate) return darkCandidate.hex;
  if (lightCandidate) return lightCandidate.hex;
  return contrast('#000000', background).ratio >= contrast('#ffffff', background).ratio ? '#000000' : '#ffffff';
}
