import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {AgentServer,NodePlatformAdapter,ModelManager,parseCliArgs,runCliCommands,NuriError} from '../dist/node.js';
import {BrowserPlatformAdapter} from '../dist/browser.js';

test('BrowserPlatformAdapter.loadSettings ignores corrupted JSON instead of throwing',async()=>{
  const prev=globalThis.localStorage;
  try{
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>'{broken-json',setItem:()=>{}}});
    const browser=new BrowserPlatformAdapter();
    assert.equal(await browser.loadSettings('prefs'),undefined);
  }finally{
    if(prev===undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis,'localStorage',{configurable:true,value:prev});
  }
});

test('ModelManager.download rejects loopback, private IP, and credential URLs before fetch',async()=>{
  const root=await mkdtemp(join(tmpdir(),'nuri-ssrf-'));
  const original=globalThis.fetch;
  let fetchCalled=false;
  try{
    globalThis.fetch=async()=>{fetchCalled=true;return new Response('ok');};
    const manager=new ModelManager(new NodePlatformAdapter(root));
    const base={id:'demo',version:'1',sizeBytes:2,sha256:'0'.repeat(64),license:'MIT'};
    for(const url of [
      'https://127.0.0.1/model.bin',
      'https://localhost/model.bin',
      'https://169.254.169.254/latest/meta-data',
      'https://10.0.0.1/model.bin',
      'https://192.168.1.10/model.bin',
      'https://[::1]/model.bin',
      'https://user:pass@example.test/model.bin',
      'http://example.test/model.bin',
    ]){
      await assert.rejects(manager.download({...base,url}));
    }
    assert.equal(fetchCalled,false);
  }finally{globalThis.fetch=original;await rm(root,{recursive:true,force:true});}
});

test('CLI parser and JSON runner preserve overwrite opt-in',async()=>{const parsed=parseCliArgs(['clean','a','--output','b','--yes','--json']);assert.equal(parsed.yes,true);assert.deepEqual(parsed.positionals,['a']);let line='';assert.equal(await runCliCommands(['x','--json'],{x:()=>42},x=>line=x),0);assert.deepEqual(JSON.parse(line),{ok:true,command:'x',result:42});assert.throws(()=>parseCliArgs(['x','--output']));});
test('MCP registered tool and failure status include error',async()=>{const s=new AgentServer({async run(){throw new NuriError('BAD','broken')}},[{name:'inspect',description:'Inspect',inputSchema:{type:'object'},execute:()=>({outputPaths:['a']})}]);const req=(id,method,params)=>s.handle({jsonrpc:'2.0',id,method,params});await req(1,'initialize',{});await s.handle({jsonrpc:'2.0',method:'notifications/initialized'});assert.equal((await req(2,'tools/list')).result.tools.length,4);const t=await req(3,'tools/call',{name:'inspect',arguments:{}});assert.deepEqual(JSON.parse(t.result.content[0].text).outputPaths,['a']);const start=await req(4,'tools/call',{name:'start',arguments:{input:{}}});const id=JSON.parse(start.result.content[0].text).id;await new Promise(r=>setImmediate(r));const status=await req(5,'tools/call',{name:'status',arguments:{id}});assert.deepEqual(JSON.parse(status.result.content[0].text).error,{message:'broken',code:'BAD'});});
test('model streaming verifies, retries, cancels, manages storage',async()=>{const root=await mkdtemp(join(tmpdir(),'nuri-model-'));const original=globalThis.fetch;try{const adapter=new NodePlatformAdapter(root), manager=new ModelManager(adapter);const bytes=new TextEncoder().encode('model contents');const model={id:'demo',version:'1',url:'https://example.test/model',sizeBytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),license:'MIT'};let count=0;globalThis.fetch=async()=>{if(count++===0)return new Response(null,{status:503});return new Response(bytes)};assert.equal(await manager.download(model,{retries:1}),'models/demo/1.bin');assert.equal(await manager.getStorageUsage(),bytes.length);assert.equal(await manager.verifyInstalledModel(model),true);await assert.rejects(manager.removeModel(model));await manager.removeModel(model,true);assert.equal(await manager.getStorageUsage(),0);globalThis.fetch=async()=>new Response(bytes);await assert.rejects(manager.download({...model,sha256:'0'.repeat(64)}),/checksum/);assert.deepEqual(await manager.listInstalledModels(),[]);const controller=new AbortController();globalThis.fetch=async()=>new Response(new ReadableStream({pull(c){c.enqueue(bytes);}}));await assert.rejects(manager.download(model,{signal:controller.signal,progress:()=>controller.abort()}));assert.deepEqual(await manager.listInstalledModels(),[]);}finally{globalThis.fetch=original;await rm(root,{recursive:true,force:true});}});
