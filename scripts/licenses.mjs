import {readFileSync,writeFileSync,realpathSync,existsSync,readdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {homedir} from 'node:os';

const notes=[
  '# 누리도구 제3자 고지',
  '누리도구 자체 소스 코드는 루트 `LICENSE` 파일(MIT License)을 따릅니다. 아래는 웹 배포 번들, 글꼴, 그리고 Windows 로컬 데스크톱(Tauri/Rust) 빌드에 포함된 제3자 오픈소스 라이브러리 라이선스 원문 및 의존성 목록입니다. AI 모델 가중치 파일은 포함하지 않았습니다.',
  '## 1. 웹 배포 번들 및 공통 JavaScript/WASM 라이브러리',
];
const seen=new Set();
function append(name,path,extraFiles=[]) {
  const files=readdirSync(path).filter(f=>/^license(?:[-._][a-z0-9]+)*(\.(md|txt))?$|^copyrightnotice\.txt$/i.test(f));
  const collected=[...files.map(f=>join(path,f)),...extraFiles.filter(existsSync)];
  if (!collected.length) throw Error('Missing license for '+name);
  notes.push('### '+name,...collected.map(file=>readFileSync(file,'utf8').trim()));
}
function include(path) {
  const dir=realpathSync(path);
  if (seen.has(dir)) return;
  seen.add(dir);
  const pkg=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'));
  const extras=[];
  if (pkg.name === 'libheif-js') {
    const wasmLicense = join(dir, 'libheif-wasm', 'LICENSE');
    if (!existsSync(wasmLicense)) throw Error('Missing libheif-wasm/LICENSE (LGPL-3.0 + GNU GPLv3 text)');
    extras.push(wasmLicense);
  }
  append(pkg.name+' '+pkg.version,dir,extras);
  for(const key of Object.keys(pkg.dependencies??{})) {
    const base=pkg.name.startsWith('@')?dirname(dirname(dir)):dirname(dir);
    const dependency=[join(dir,'node_modules',key),join(base,key)].find(existsSync);
    if(!dependency) throw Error('Missing dependency '+key);
    include(dependency);
  }
}
for(const [base,names] of [
  ['packages/ui',['react','lucide-react']],
  ['apps/web',['react-dom','pdfjs-dist','jsqr','qrcode']],
  ['apps/meta-cleaner',['libheif-js']],
  ['apps/launcher',['@tauri-apps/api']],
  ['packages/meta-cleaner-core',['pdf-lib','@xmldom/xmldom','fflate']],
]) for(const name of names) include(join(base,'node_modules',name));

notes.push('## 2. 글꼴', '### Nuri UI', '누리도구 화면에 필요한 글자를 Pretendard 1.3.9에서 추려 이름을 변경한 글꼴이다. SIL Open Font License 1.1을 적용한다.', readFileSync('packages/ui/src/nuri-ui.LICENSE.txt','utf8').trim());

notes.push('## 3. 데스크톱 로컬 시험판 (Tauri / Rust) 라이선스 및 크레이트 목록');
const registry=join(process.env.CARGO_HOME??join(homedir(),'.cargo'),'registry','src');
const regDirs=existsSync(registry)?readdirSync(registry).map(id=>join(registry,id)):[];
const tauri=regDirs.map(dir=>join(dir,'tauri-2.13.0')).find(existsSync);
if(!tauri) throw Error('Run cargo fetch for the desktop application first.');
append('Tauri 2.13.0',tauri);

function parseCargoLock(lockPath) {
  const text=readFileSync(lockPath,'utf8');
  const pkgs=[];
  for (const block of text.split(/\r?\n\[\[package\]\]\r?\n/).slice(1)) {
    const name=/^name\s*=\s*"([^"]+)"/m.exec(block)?.[1];
    const version=/^version\s*=\s*"([^"]+)"/m.exec(block)?.[1];
    const source=/^source\s*=\s*"([^"]+)"/m.exec(block)?.[1];
    if (name && version && source?.startsWith('registry+')) pkgs.push({name,version});
  }
  return pkgs;
}
function crateLicense(name,version) {
  const folder=regDirs.map(dir=>join(dir,`${name}-${version}`)).find(existsSync);
  if (!folder) return 'unresolved-local-cache';
  const tomlPath=join(folder,'Cargo.toml');
  if (!existsSync(tomlPath)) return 'unknown';
  const toml=readFileSync(tomlPath,'utf8');
  const spdx=/^license\s*=\s*"([^"]+)"/m.exec(toml)?.[1];
  if (spdx) return spdx;
  const file=/^license-file\s*=\s*"([^"]+)"/m.exec(toml)?.[1];
  return file ? `license-file:${file}` : 'unknown';
}

const rustMap=new Map();
for (const lockFile of ['apps/launcher/src-tauri/Cargo.lock','apps/meta-cleaner/src-tauri/Cargo.lock']) {
  if (!existsSync(lockFile)) continue;
  for (const pkg of parseCargoLock(lockFile)) {
    const key=`${pkg.name} ${pkg.version}`;
    if (!rustMap.has(key)) rustMap.set(key, crateLicense(pkg.name, pkg.version));
  }
}
const sortedCrates=[...rustMap.entries()].sort((a,b)=>a[0].localeCompare(b[0]));
const licenseCounts=new Map();
for (const [,lic] of sortedCrates) licenseCounts.set(lic,(licenseCounts.get(lic)??0)+1);
const summaryLines=[...licenseCounts.entries()].sort((a,b)=>b[1]-a[1]).map(([lic,cnt])=>`- ${lic}: ${cnt}`);
notes.push(
  `### Cargo.lock Rust 크레이트 SPDX 요약 (총 ${sortedCrates.length}개, 데스크톱 전용)`,
  '공개 Windows/macOS 설치판 배포 전 `cargo-about` 등으로 개별 크레이트 전문 고지 번들을 추가 생성합니다. 웹 배포물(`apps/web`)에는 Rust 크레이트가 포함되지 않습니다.',
  summaryLines.join('\n'),
  '### Rust 크레이트 전체 목록\n' + sortedCrates.map(([k,lic])=>`- ${k} (${lic})`).join('\n'),
);
writeFileSync('THIRD_PARTY_LICENSES.md',notes.join('\n\n')+'\n');
