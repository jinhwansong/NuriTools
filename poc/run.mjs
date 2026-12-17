import {createHash,webcrypto,randomBytes} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {spawnSync} from 'node:child_process';
import {writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const bytes=randomBytes(8*1024*1024);let start=performance.now();const a=createHash('sha256').update(bytes).digest('hex');const nodeMs=performance.now()-start;start=performance.now();const b=Buffer.from(await webcrypto.subtle.digest('SHA-256',bytes)).toString('hex');const webcryptoMs=performance.now()-start;
const rust=spawnSync('rustc',['--version'],{encoding:'utf8'});const dir=await mkdtemp(join(tmpdir(),'nuri-poc-'));await writeFile(join(dir,'main.rs'),'fn main() { println!("ok"); }');const compile=spawnSync('rustc',[join(dir,'main.rs'),'-o',join(dir,process.platform==='win32'?'main.exe':'main')],{encoding:'utf8'});await rm(dir,{recursive:true,force:true});const ffmpeg=spawnSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=1000:duration=0.1','-f','null','-'],{encoding:'utf8'});
const result={date:new Date().toISOString(),platform:process.platform,node:process.version,sha256:{bytes:bytes.length,parity:a===b,nodeMs,webcryptoMs,scope:'Node WebCrypto, not a browser'},rust:{version:rust.stdout.trim(),versionCheck:rust.status===0,compileSucceeded:compile.status===0,error:compile.stderr},ffmpeg:{pipelineSucceeded:ffmpeg.status===0,error:ffmpeg.stderr},unmeasured:['Tauri/Electron/native UI size and memory','browser runtime','WebGPU','ONNX','quantization','macOS']};await writeFile(new URL('./poc-results.json',import.meta.url),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));if(a!==b||rust.status!==0||compile.status!==0||ffmpeg.status!==0)process.exitCode=1;
