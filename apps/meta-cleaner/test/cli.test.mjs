import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createDemoSample,createDocumentSample,cleanMetadata} from '@nuritools/meta-cleaner-core';

const cli=resolve('dist-cli/cli.js');
test('CLI and MCP inspect the same file and only create confirmed copies',async t=>{
  const cwd=await mkdtemp(join(tmpdir(),'nuri-copy-'));
  t.after(()=>rm(cwd,{recursive:true,force:true}));
  const {fileName,data}=createDemoSample('cropped-thumb-png');
  await writeFile(join(cwd,fileName),data);
  const invoke=(args,input)=>spawnSync(process.execPath,[cli,...args],{cwd,encoding:'utf8',input,timeout:5000});
  const cmd=(...args)=>invoke([...args,'--json','--input',fileName]);
  assert.equal(JSON.parse(cmd('inspect').stdout).result.findings.length,2);
  for(const args of [['--output','copy.png'],['--yes','--output','../bad.png'],['--yes','--output',fileName],['--yes','--output','bad.exe']]) {
    assert.equal(cmd('clean',...args).status,1);
  }
  assert.deepEqual(await readdir(cwd),[fileName]);
  assert.equal(cmd('clean','--yes','--output','copy.png').status,0);
  assert.equal(cmd('clean','--yes','--output','copy.png').status,1);
  const expected = Buffer.from((await cleanMetadata(data)).cleanedData);
  assert.deepEqual(await readFile(join(cwd,'copy.png')),expected);
  const call=(name,options={})=>({method:'tools/call',params:{name,arguments:{input:fileName,...options}}});
  const lines = [{method:'initialize'},{method:'notifications/initialized'},call('inspect'),
    call('clean',{yes:'true',output:'mcp.png'}),call('clean',{yes:true,output:'mcp.png'})]
    .map((msg,i)=>JSON.stringify({jsonrpc:'2.0',id:i===1?undefined:i,...msg})).join('\n')+'\n';
  const proc=invoke(['mcp'],lines);
  assert.equal(proc.status,0,proc.stderr);
  const responses=proc.stdout.trim().split('\n').map(s=>JSON.parse(s).result);
  assert.equal(responses.length,4);
  assert.equal(JSON.parse(responses[1].content[0].text).findings.length,2);
  assert.equal(responses[2].isError,true);
  assert.deepEqual(await readFile(join(cwd,'mcp.png')),expected);
  assert.deepEqual(await readFile(join(cwd,fileName)),Buffer.from(data));
});

test('CLI creates a clean PDF copy and never changes the original',async t=>{
  const cwd=await mkdtemp(join(tmpdir(),'nuri-doc-'));
  t.after(()=>rm(cwd,{recursive:true,force:true}));
  const {fileName,data}=await createDocumentSample();
  await writeFile(join(cwd,fileName),data);
  const result=spawnSync(process.execPath,[cli,'clean','--input',fileName,'--output','copy.pdf','--yes','--json'],{cwd,encoding:'utf8',timeout:10000});
  assert.equal(result.status,0,result.stderr+result.stdout);
  assert.equal(JSON.parse(result.stdout).result.removedFields[0].key,'Info');
  const cleaned=await cleanMetadata(await readFile(join(cwd,'copy.pdf')),'copy.pdf');
  assert.equal(cleaned.removedFields.length,0);
  assert.deepEqual(await readFile(join(cwd,fileName)),Buffer.from(data));
});

test('CLI supports opt-in --preserve-orientation for rotated JPEG copies',async t=>{
  const cwd=await mkdtemp(join(tmpdir(),'nuri-jpg-'));
  t.after(()=>rm(cwd,{recursive:true,force:true}));
  const tiff=Buffer.from([
    0x49,0x49,0x2a,0x00,0x08,0x00,0x00,0x00,
    0x02,0x00,
    0x12,0x01,0x03,0x00,0x01,0x00,0x00,0x00,0x06,0x00,0x00,0x00,
    0x0f,0x01,0x02,0x00,0x04,0x00,0x00,0x00,0x26,0x00,0x00,0x00,
    0x00,0x00,0x00,0x00,
    0x43,0x61,0x6d,0x00,
  ]);
  const app1Payload=Buffer.concat([Buffer.from('Exif\0\0','ascii'),tiff]);
  const app1Len=Buffer.alloc(2); app1Len.writeUInt16BE(app1Payload.length+2,0);
  const baseJpg=Buffer.from('/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYzLjI0LjEwMAD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABMAAEBAAAAAAAAAAAAAAAAAAAABgEBAQAAAAAAAAAAAAAAAAAABQcQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAAQABADASIAAhEAAxEA/9oADAMBAAIRAxEAPwCZAKp+/9k=','base64');
  const jpg=Buffer.concat([baseJpg.subarray(0,2),Buffer.from([0xff,0xe1]),app1Len,app1Payload,baseJpg.subarray(2)]);
  await writeFile(join(cwd,'rot.jpg'),jpg);
  const res=spawnSync(process.execPath,[cli,'clean','--input','rot.jpg','--output','rot.clean.jpg','--preserve-orientation','--yes','--json'],{cwd,encoding:'utf8',timeout:5000});
  assert.equal(res.status,0,res.stderr+res.stdout);
  const parsed=JSON.parse(res.stdout).result;
  assert.equal(parsed.orientationPreserved,true);
  const outBytes=await readFile(join(cwd,'rot.clean.jpg'));
  assert.equal((await cleanMetadata(outBytes,'rot.clean.jpg',{preserveOrientation:true})).removedFields.length,0);
});
