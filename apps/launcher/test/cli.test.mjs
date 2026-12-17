import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

function run(...args) {
  return spawnSync(process.execPath,['dist-cli/cli.js',...args,'--json'],{encoding:'utf8',timeout:5000});
}
test('launcher exposes read-only catalog, no models and no install command',()=>{
  const list = run('list');
  assert.equal(list.status,0,list.stderr);
  const entries = JSON.parse(list.stdout).result;
  assert.equal(entries.find(item=>item.id==='openmodel-hub').devStatus,'planned');
  assert.equal(entries.some(item=>item.installer),false);
  assert.deepEqual(JSON.parse(run('models').stdout).result,[]);
  for(const name of ['install','update','remove','constructor','__proto__']) {
    assert.equal(run(name).status,1);
  }
});
test('MCP lists the same catalog via stdio',()=>{
  const input=['initialize','notifications/initialized','tools/call'].map((method,i)=>JSON.stringify({
    method,jsonrpc:'2.0',id:i===1?undefined:i,params:i===2?{name:'list'}:{}
  })).join('\n')+'\n';
  const proc=spawnSync(process.execPath,['dist-cli/cli.js','mcp'],{input,encoding:'utf8',timeout:5000});
  assert.equal(proc.status,0,proc.stderr);
  const response = JSON.parse(proc.stdout.trim().split('\n')[1]);
  assert.deepEqual(JSON.parse(response.result.content[0].text),JSON.parse(run('list').stdout).result);
});
