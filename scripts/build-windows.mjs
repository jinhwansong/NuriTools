import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Windows x64 required');
const root=fileURLToPath(new URL('../',import.meta.url));
const target=join(root,'apps/launcher/src-tauri/target');
const release=join(target,'release');
const folder=join(release,'bundle/nsis');
const env={...process.env,CARGO_TARGET_DIR:target,CARGO_BUILD_JOBS:process.env.CARGO_BUILD_JOBS??'4'};
const executable=process.env.npm_execpath??'pnpm.exe';
function run(...args) {
  const js=/\.[cm]?js$/i.test(executable);
  execFileSync(js?process.execPath:executable,js?[executable,...args]:args,{env,cwd:root,stdio:'inherit',windowsHide:true});
}
run('exec','turbo','run','build','--filter=@nuritools/meta-cleaner','--filter=@nuritools/launcher');
run('--filter','@nuritools/meta-cleaner','exec','tauri','build','--bundles','nsis');
env.NURI_CLEAN_EXE=join(release,'nuri-clean.exe');
run('--filter','@nuritools/launcher','exec','tauri','build','--bundles','nsis');
const checks=['meta-cleaner','launcher'].map(app=>{
  const config=JSON.parse(readFileSync(join(root,'apps',app,'src-tauri/tauri.conf.json'),'utf8'));
  const file=config.productName+'_'+config.version+'_x64-setup.exe';
  return createHash('sha256').update(readFileSync(join(folder,file))).digest('hex')+'  '+file;
}).join('\n')+'\n';
writeFileSync(join(folder,'SHA256SUMS.txt'),checks);
console.log(folder,checks);
