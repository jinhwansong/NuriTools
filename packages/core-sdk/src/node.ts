export * from './index.js';
import { desktopHint, type PlatformAdapter, type ProcessingEngine, type ModelManifest, Job } from './index.js';
import { createHash, randomUUID } from 'node:crypto';
import { cpus, totalmem } from 'node:os';
import { mkdir, readFile, writeFile, realpath, lstat, link, rename, unlink, readdir, open, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { resolve, relative, isAbsolute, dirname, join, sep } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export class NodePlatformAdapter implements PlatformAdapter {
  readonly runtime = 'desktop-node' as const;
  constructor(private root: string) { this.root = resolve(root); }
  private async checked(path: string): Promise<string> {
    if (isAbsolute(path) || path.split(/[\\/]/).includes('..')) throw new Error('Path outside allowed root');
    const base = await realpath(this.root); const target = resolve(base, path); const rel = relative(base, target);
    if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw new Error('Path outside allowed root');
    let cursor = base;
    for (const part of rel.split(sep).filter(Boolean)) { cursor = join(cursor, part); try { if ((await lstat(cursor)).isSymbolicLink()) throw new Error('Symbolic links are not allowed'); const actual = await realpath(cursor); const actualRel = relative(base, actual); if (actualRel === '..' || actualRel.startsWith('..' + sep) || isAbsolute(actualRel)) throw new Error('Path outside allowed root'); } catch (e: any) { if (e.code !== 'ENOENT') throw e; break; } }
    return target;
  }
  async readFile(path: string | Blob) { if (typeof path !== 'string') throw new Error('Expected path'); return new Uint8Array(await readFile(await this.checked(path))); }
  async exportFile(path: string, data: Uint8Array, confirmOverwrite = false) {
    const target = await this.checked(path); const parent = dirname(target); await mkdir(parent, { recursive: true }); await this.checked(path);
    const temp = join(parent, `.nuri-${randomUUID()}.tmp`);
    try { await writeFile(temp, data, { flag: 'wx' }); if (confirmOverwrite) await rename(temp, target); else { await link(temp, target); await unlink(temp); } } finally { await unlink(temp).catch(() => {}); }
  }
  async loadSettings<T>(key: string) { try { return JSON.parse(new TextDecoder().decode(await this.readFile(`settings/${encodeURIComponent(key)}.json`))) as T; } catch (e: any) { if (e.code === 'ENOENT') return undefined; throw e; } }
  async saveSettings<T>(key: string, value: T) { await this.exportFile(`settings/${encodeURIComponent(key)}.json`, new TextEncoder().encode(JSON.stringify(value)), true); }
  async sha256(data: Uint8Array) { return createHash('sha256').update(data).digest('hex'); }
  async listFiles(subDir = '.') { return readdir(await this.checked(subDir)); }
  async removeFile(path: string, confirm = false) { if (!confirm) throw new Error('Explicit confirmation required'); await unlink(await this.checked(path)); }
  async fileSize(path: string) { return (await stat(await this.checked(path))).size; }
  async sha256File(path: string) { const hash = createHash('sha256'); for await (const chunk of createReadStream(await this.checked(path))) hash.update(chunk); return hash.digest('hex'); }
  async writeVerifiedStream(path: string, body: ReadableStream<Uint8Array>, sizeLimit: number, expectedHash: string, signal?: AbortSignal, progress?: (bytes:number,total:number)=>void) {
    const target=await this.checked(path); const parent=dirname(target); await mkdir(parent,{recursive:true}); await this.checked(path);
    const temp=join(parent,`.nuri-${randomUUID()}.tmp`); let handle: Awaited<ReturnType<typeof open>> | undefined; const reader=body.getReader();
    try {
      handle=await open(temp,'wx'); const hash=createHash('sha256'); let size=0;
      while(true) { signal?.throwIfAborted(); const item=await reader.read(); if(item.done) break; size+=item.value.length; if(size>sizeLimit) throw new Error('Model exceeds declared size'); hash.update(item.value); let offset=0; while(offset<item.value.length) { const written=await handle.write(item.value,offset,item.value.length-offset); if(!written.bytesWritten) throw new Error('Write failed'); offset+=written.bytesWritten; } progress?.(size,sizeLimit); }
      if(size!==sizeLimit) throw new Error('Model size mismatch'); if(hash.digest('hex')!==expectedHash.toLowerCase()) throw new Error('Model checksum mismatch'); signal?.throwIfAborted();
      await handle.close(); handle=undefined; await this.checked(path); await link(temp,target);
    } finally { await reader.cancel().catch(()=>{}); await handle?.close().catch(()=>{}); await unlink(temp).catch(()=>{}); }
  }
  async capabilities() {
    let gpu: string | undefined;
    try {
      const run = promisify(execFile);
      if (process.platform === 'win32') { const { stdout } = await run('powershell.exe',['-NoProfile','-NonInteractive','-Command','Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name'],{timeout:1500,windowsHide:true}); gpu = stdout.trim() || undefined; }
      else if (process.platform === 'darwin') { const { stdout } = await run('/usr/sbin/system_profiler',['SPDisplaysDataType','-json'],{timeout:1500}); const parsed = JSON.parse(stdout); gpu = parsed.SPDisplaysDataType?.map((item: {sppci_model?:string}) => item.sppci_model).filter(Boolean).join(', ') || undefined; }
    } catch { /* Hardware query is optional. */ }
    return { cpuThreads: cpus().length, memoryBytes: totalmem(), webgpu: false, wasm: typeof WebAssembly === 'object', gpu };
  }
  getDesktopUpgradeHint = desktopHint;
}

export interface ParsedCliArgs { command: string; positionals: string[]; json: boolean; help: boolean; yes: boolean; input?: string; output?: string; outputDir?: string; preserveOrientation?: boolean; extractJpegStill?: boolean }
export function parseCliArgs(argv: string[]): ParsedCliArgs {
  const parsed: ParsedCliArgs = { command: '', positionals: [], json: false, help: false, yes: false };
  for (let i=0;i<argv.length;i++) {
    const arg = argv[i];
    if (arg === '--json') parsed.json = true;
    else if (arg === '--help' || arg === '-h') parsed.help = true;
    else if (arg === '--yes' || arg === '--confirm-overwrite') parsed.yes = true;
    else if (arg === '--preserve-orientation') parsed.preserveOrientation = true;
    else if (arg === '--extract-jpeg-still') parsed.extractJpegStill = true;
    else if (arg === '--input' || arg === '--output' || arg === '--output-dir') { const value=argv[++i]; if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`); if(arg==='--input')parsed.input=value; else if(arg==='--output')parsed.output=value; else parsed.outputDir=value; }
    else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
    else if (!parsed.command) parsed.command=arg;
    else parsed.positionals.push(arg);
  }
  return parsed;
}
export async function runCliCommands(argv: string[], commands: Record<string,(args:ParsedCliArgs)=>Promise<unknown>|unknown>, output: (line:string)=>void = console.log) {
  try {
    const args = parseCliArgs(argv);
    if (args.help) { output(JSON.stringify({ok:true,commands:Object.keys(commands)})); return 0; }
    if (!Object.hasOwn(commands,args.command)) throw new Error('Unknown command');
    const result=await commands[args.command](args);
    output(JSON.stringify({ok:true,command:args.command,result}));
    return 0;
  }
  catch(error) { output(JSON.stringify({ok:false,error:serializeError(error)})); return 1; }
}
function serializeError(error: unknown) { return { message: error instanceof Error ? error.message : String(error), ...((error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') ? {code:error.code} : {}) }; }

export interface AgentToolDefinition {
  name: string; description: string; inputSchema: Record<string, unknown>;
  execute(args: unknown): unknown | Promise<unknown>;
}

export async function runCli<I,O>(engine: ProcessingEngine<I,O>, input: I, output: (line:string)=>void = console.log) {
  try { const result = await engine.run(input, { signal: new AbortController().signal, progress: () => {} }); output(JSON.stringify({ ok: true, result })); return 0; }
  catch (error) { output(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) })); return 1; }
}

/** Minimal stateful JSON-RPC handler; host owns stdio framing. */
export class AgentServer<I,O> {
  private initialized = false; private ready = false; private jobs = new Map<string, Job<O>>();
  private tools = new Map<string,AgentToolDefinition>();
  constructor(private engine: ProcessingEngine<I,O>, tools: AgentToolDefinition[] = []) { for (const tool of tools) this.registerTool(tool); }
  registerTool(tool: AgentToolDefinition) { if (['start','status','cancel'].includes(tool.name) || this.tools.has(tool.name)) throw new Error('Duplicate tool'); this.tools.set(tool.name,tool); }
  async handle(request: any): Promise<any | undefined> {
    if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') return { jsonrpc:'2.0', id:request?.id ?? null, error:{code:-32600,message:'Invalid Request'} };
    if (request.method === 'notifications/initialized') { if (this.initialized) this.ready = true; return; }
    if (request.id === undefined) return;
    const result = (value: unknown) => ({ jsonrpc:'2.0', id:request.id, result:value });
    const fail = (code:number,message:string) => ({ jsonrpc:'2.0', id:request.id, error:{code,message} });
    if (request.method === 'initialize') { this.initialized = true; return result({ protocolVersion:'2025-11-25', capabilities:{ tools:{} }, serverInfo:{name:'nuritools',version:'0.1.0'} }); }
    if (!this.ready) return fail(-32002,'Server not initialized');
    if (request.method === 'tools/list') return result({tools:[{name:'start',description:'Start a job',inputSchema:{type:'object',properties:{input:{}},required:['input']}},{name:'status',description:'Get job status',inputSchema:{type:'object',properties:{id:{type:'string'}},required:['id']}},{name:'cancel',description:'Cancel a job',inputSchema:{type:'object',properties:{id:{type:'string'}},required:['id']}},...Array.from(this.tools.values(),({name,description,inputSchema})=>({name,description,inputSchema}))]});
    if (request.method !== 'tools/call') return fail(-32601,'Method not found');
    const args = request.params?.arguments ?? {}; const name = request.params?.name; let value: unknown;
    if (name === 'start') { const id = randomUUID(); const job = new Job<O>(); this.jobs.set(id, job); void job.start((signal,progress) => this.engine.run(args.input, {signal,progress})); value = {id}; }
    else if (name === 'status' || name === 'cancel') { const job = this.jobs.get(args.id); if (!job) return result({content:[{type:'text',text:'Job not found'}],isError:true}); if (name === 'cancel') job.cancel(); value = {state:job.state,percent:job.percent,message:job.message,result:job.result,error:job.error === undefined ? undefined : serializeError(job.error)}; }
    else { const tool=this.tools.get(name); if (!tool) return result({content:[{type:'text',text:'Unknown tool'}],isError:true}); try { value=await tool.execute(args); } catch (error) { return result({content:[{type:'text',text:JSON.stringify(serializeError(error))}],isError:true}); } }
    return result({content:[{type:'text',text:JSON.stringify(value)}]});
  }
}

/** Newline-delimited JSON-RPC transport. Diagnostics must never be written to output. */
export function serveStdio<I,O>(server: AgentServer<I,O>, input: Readable = process.stdin, output: Writable = process.stdout) {
  const lines = createInterface({ input, crlfDelay: Infinity });
  let pending = Promise.resolve();
  lines.on('line', line => { pending = pending.then(async () => { let request: unknown; try { request = JSON.parse(line); } catch { output.write(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}})+'\n'); return; } const response = await server.handle(request); if (response !== undefined) output.write(JSON.stringify(response)+'\n'); }).catch(() => { output.write(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32603,message:'Internal error'}})+'\n'); }); });
  return lines;
}

function assertSafeDownloadUrl(raw: string): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('Invalid model manifest'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid model manifest');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Blocked local or private model URL');
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) {
      throw new Error('Blocked local or private model URL');
    }
  } else if (host.includes(':') && (/^(::1?|0:0:0:0:0:0:0:[01]|fc|fd|fe[89ab]|::ffff:(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.))/i.test(host))) {
    throw new Error('Blocked local or private model URL');
  }
  return url;
}

export class ModelManager {
  constructor(private adapter: NodePlatformAdapter) {}
  totalSize(models: ModelManifest[]) { return models.reduce((n,m)=>n+m.sizeBytes,0); }
  async download(model: ModelManifest, options: { signal?: AbortSignal; retries?: number; timeoutMs?: number; progress?: (bytes:number,total:number)=>void } = {}) {
    if (!/^[a-zA-Z0-9._-]+$/.test(model.id) || !/^[a-zA-Z0-9._-]+$/.test(model.version) || !/^[a-f0-9]{64}$/i.test(model.sha256) || !Number.isSafeInteger(model.sizeBytes) || model.sizeBytes < 0) throw new Error('Invalid model manifest');
    assertSafeDownloadUrl(model.url);
    const timeoutMs = options.timeoutMs ?? 60_000;
    let last: unknown;
    for (let attempt=0;attempt<=(options.retries ?? 0);attempt++) {
      try {
        options.signal?.throwIfAborted();
        const timeout = AbortSignal.timeout(timeoutMs);
        const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
        const response=await fetch(model.url,{signal,redirect:'error'}); if(!response.ok || !response.body) throw new Error(`Download failed: ${response.status}`);
        const path=`models/${model.id}/${model.version}.bin`;await this.adapter.writeVerifiedStream(path,response.body,model.sizeBytes,model.sha256,signal,options.progress);return path;
      } catch(e) { last=e;if(options.signal?.aborted) throw e; }
    }
    throw last;
  }
  async listInstalledModels() {
    let ids: string[]; try { ids=await this.adapter.listFiles('models'); } catch(e: any) { if(e.code==='ENOENT') return []; throw e; }
    const installed: {id:string;version:string;path:string;sizeBytes:number}[]=[];
    for(const id of ids) { if(!/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(id)) continue; let files:string[]; try { files=await this.adapter.listFiles(`models/${id}`); } catch { continue; } for(const file of files) { if(!/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*\.bin$/.test(file)) continue; const path=`models/${id}/${file}`; installed.push({id,version:file.slice(0,-4),path,sizeBytes:await this.adapter.fileSize(path)}); } }
    return installed;
  }
  async getStorageUsage() { return (await this.listInstalledModels()).reduce((sum,m)=>sum+m.sizeBytes,0); }
  async verifyInstalledModel(model: ModelManifest) { const path=`models/${model.id}/${model.version}.bin`; return (await this.adapter.fileSize(path))===model.sizeBytes && (await this.adapter.sha256File(path))===model.sha256.toLowerCase(); }
  async removeModel(model: Pick<ModelManifest,'id'|'version'>, confirm = false) { await this.adapter.removeFile(`models/${model.id}/${model.version}.bin`,confirm); }
}
