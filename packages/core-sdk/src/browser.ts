export * from './index.js';
import { desktopHint, type PlatformAdapter } from './index.js';
const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  pdf: 'application/pdf', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  hwpx: 'application/hwp+zip',
};
function inferMime(name: string) {
  const ext = name.split('.').pop()?.toLowerCase();
  return (ext && MIME_BY_EXT[ext]) || 'application/octet-stream';
}
export class BrowserPlatformAdapter implements PlatformAdapter {
  readonly runtime = 'browser' as const; private settings = new Map<string, string>();
  async readFile(file: string | Blob) { if (typeof file === 'string') throw new Error('Select a file first'); return new Uint8Array(await file.arrayBuffer()); }
  async exportFile(name: string, data: Uint8Array) { const url = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: inferMime(name) })); try { const a = document.createElement('a'); a.href = url; a.download = name; a.click(); } finally { setTimeout(() => URL.revokeObjectURL(url), 30_000); } }
  async loadSettings<T>(key: string): Promise<T | undefined> { let raw: string | null | undefined; try { raw = localStorage.getItem(key); } catch { raw = this.settings.get(key); } if (raw == null) return undefined; try { return JSON.parse(raw) as T; } catch { return undefined; } }
  async saveSettings<T>(key: string, value: T) { const raw = JSON.stringify(value); try { localStorage.setItem(key, raw); } catch { this.settings.set(key, raw); } }
  async sha256(data: Uint8Array) { const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(data)); return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join(''); }
  async capabilities() { return { cpuThreads: navigator.hardwareConcurrency, webgpu: 'gpu' in navigator, wasm: typeof WebAssembly === 'object' }; }
  getDesktopUpgradeHint = desktopHint;
}
