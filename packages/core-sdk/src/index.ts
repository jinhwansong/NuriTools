export type Runtime = 'browser' | 'desktop-node' | 'desktop-tauri';
export interface Capabilities { cpuThreads?: number; memoryBytes?: number; webgpu: boolean; wasm: boolean; gpu?: string }
export interface PlatformAdapter {
  readonly runtime: Runtime;
  readFile(path: string | Blob): Promise<Uint8Array>;
  exportFile(path: string, data: Uint8Array, confirmOverwrite?: boolean): Promise<void>;
  loadSettings<T>(key: string): Promise<T | undefined>;
  saveSettings<T>(key: string, value: T): Promise<void>;
  sha256(data: Uint8Array): Promise<string>;
  capabilities(): Promise<Capabilities>;
  getDesktopUpgradeHint(feature: string): { feature: string; message: string; url: string };
}
export const desktopHint = (feature: string) => ({ feature, message: '이 기능은 데스크톱 독립 설치판에서 사용할 수 있습니다.', url: '/desktop' });
export type PlatformMode = 'web-only' | 'desktop-only' | 'hybrid';
export type DevStatus = 'released' | 'beta' | 'planned';
export interface ProductManifest {
  id: string; name: string; version: string; platformMode: PlatformMode; devStatus: DevStatus;
  webSupport: { available: boolean; engines: ('wasm'|'webgpu'|'webworker'|'onnx-web')[]; maxRecommendedFileSizeMb?: number; limitations?: string[]; parityNote?: string };
  desktopSupport: { available: boolean; os: ('windows'|'macos')[]; standaloneInstaller: boolean; desktopExclusiveFeatures?: string[]; cliMcpSupported: boolean };
  artifacts: { os: 'windows'|'macos'; url: string; sha256: string }[]; codeLicense: string; modelLicenses: string[];
}
export function validateManifest(value: unknown): value is ProductManifest {
  if (!value || typeof value !== 'object') return false;
  const x = value as Record<string, any>; const w = x.webSupport; const d = x.desktopSupport;
  const strings = (a: unknown) => Array.isArray(a) && a.every(v => typeof v === 'string');
  return ['id','name','version','codeLicense'].every(k => typeof x[k] === 'string' && x[k].length > 0)
    && ['web-only','desktop-only','hybrid'].includes(x.platformMode) && ['released','beta','planned'].includes(x.devStatus)
    && !!w && typeof w.available === 'boolean' && Array.isArray(w.engines) && w.engines.every((v: string) => ['wasm','webgpu','webworker','onnx-web'].includes(v))
    && (w.maxRecommendedFileSizeMb === undefined || (typeof w.maxRecommendedFileSizeMb === 'number' && Number.isFinite(w.maxRecommendedFileSizeMb) && w.maxRecommendedFileSizeMb > 0))
    && (w.limitations === undefined || strings(w.limitations)) && (w.parityNote === undefined || typeof w.parityNote === 'string')
    && !!d && typeof d.available === 'boolean' && typeof d.standaloneInstaller === 'boolean' && typeof d.cliMcpSupported === 'boolean' && Array.isArray(d.os) && d.os.every((v:string) => ['windows','macos'].includes(v))
    && (d.desktopExclusiveFeatures === undefined || strings(d.desktopExclusiveFeatures)) && strings(x.modelLicenses)
    && Array.isArray(x.artifacts) && x.artifacts.every((a: any) => a && ['windows','macos'].includes(a.os) && typeof a.url === 'string' && /^https:\/\//.test(a.url) && typeof a.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(a.sha256))
    // platformMode is the target. A hybrid product can start with a web preview.
    && (!w.available || x.platformMode !== 'desktop-only')
    && (!d.available || x.platformMode !== 'web-only')
    && (d.available || (!d.standaloneInstaller && !d.cliMcpSupported && !d.os.length && !x.artifacts.length))
    && (!d.standaloneInstaller || x.artifacts.length > 0)
    && x.artifacts.every((a: { os: string }) => d.os.includes(a.os) && d.standaloneInstaller)
    && (x.devStatus === 'planned' ? !w.available && !d.available
      : x.devStatus === 'released' && x.platformMode === 'hybrid' ? w.available && d.available
      : w.available || d.available);
}
export interface ProcessingEngine<I, O> { run(input: I, context: { signal: AbortSignal; progress(percent: number, message: string): void }): Promise<O> }
export interface BenchmarkMetadata { engine: string; model: string; durationMs: number; parity: 'identical'|'approximate'|'unverified'; notes?: string }
export interface ModelManifest { id: string; version: string; url: string; sha256: string; sizeBytes: number; license: string }
export interface AccessibilitySettings { fontScale: 100|115|130; highContrast: boolean; reduceMotion: boolean }
export type JobState = 'queued'|'running'|'succeeded'|'failed'|'cancelled';
export class Job<T> {
  state: JobState = 'queued'; percent = 0; message = ''; result?: T; error?: unknown;
  private controller = new AbortController(); private listeners = new Set<(job: Job<T>) => void>();
  subscribe(fn: (job: Job<T>) => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private notify() { for (const fn of this.listeners) fn(this); }
  cancel() { if (this.state === 'queued' || this.state === 'running') { this.controller.abort(); this.state = 'cancelled'; this.notify(); } }
  async start(run: (signal: AbortSignal, progress: (percent: number, message: string) => void) => Promise<T>) {
    if (this.state !== 'queued') return; this.state = 'running'; this.notify();
    try { const result = await run(this.controller.signal, (p, m) => { if (this.state !== 'running') return; this.percent = Math.max(0, Math.min(100, Number.isFinite(p) ? p : 0)); this.message = m; this.notify(); });
      if (!this.controller.signal.aborted) { this.result = result; this.state = 'succeeded'; this.percent = 100; }
    } catch (error) { if (!this.controller.signal.aborted) { this.error = error; this.state = 'failed'; } } finally { this.notify(); }
  }
}
export const messages = { ko: { cancelled: '작업이 취소되었습니다.', failed: '작업을 완료하지 못했습니다.' }, en: { cancelled: 'The job was cancelled.', failed: 'The job failed.' } } as const;
export function maskPaths(message: string): string { return message.replace(/(?:[A-Za-z]:\\|\/)(?:[^\s:]+[\\/])+[^\s:]*/g, '[path]'); }
export class NuriError extends Error { constructor(public code: string, message: string) { super(message); this.name = 'NuriError'; } }
