import {createHash} from 'node:crypto';
import {copyFile,mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {getCatalogProducts} from '@nuritools/catalog';
import {windowsInstallers,render} from '../dist-ssr/render.js';

function resolveSiteUrl(raw) {
  if (!raw || !raw.trim()) return '';
  let parsed;
  try { parsed = new URL(raw.trim()); } catch { throw new Error('SITE_URL must be a valid https:// URL'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('SITE_URL must use https:// without embedded credentials');
  }
  return parsed.origin;
}

const siteUrl = resolveSiteUrl(process.env.SITE_URL);
if (process.env.REQUIRE_SITE_URL === '1' && !siteUrl) {
  throw new Error('REQUIRE_SITE_URL=1 requires SITE_URL to be set to an https:// origin');
}

if (windowsInstallers) {
  const bundle = '../../apps/launcher/src-tauri/target/release/bundle/nsis';
  const lines = (await readFile(bundle + '/SHA256SUMS.txt', 'utf8')).trim().split(/\r?\n/);
  const installers = await Promise.all(['meta-cleaner', 'launcher'].map(async (app) => {
    const config = JSON.parse(await readFile('../' + app + '/src-tauri/tauri.conf.json', 'utf8'));
    const name = config.productName + '_' + config.version + '_x64-setup.exe';
    const entry = lines.map(line => line.split('  ')).find(([, file]) => file === name);
    if (!entry) throw new Error('Missing Windows installer checksum for ' + name + '. Run pnpm run build:windows.');
    const [expected] = entry;
    const bytes = await readFile(bundle + '/' + name);
    if (createHash('sha256').update(bytes).digest('hex') !== expected) {
      throw new Error('SHA-256 mismatch for ' + name);
    }
    return { file: config.productName + '-setup.exe', bytes };
  }));
  await mkdir('dist/downloads', { recursive: true });
  await Promise.all(installers.map(({ file, bytes }) => writeFile('dist/downloads/' + file, bytes)));
}

const rawTemplate = await readFile('dist/index.html','utf8');
// Make postbuild 100% idempotent even if invoked multiple times without a fresh `vite build`.
const template = rawTemplate.replace(/\s*<!--nuri-seo-start-->[\s\S]*?<!--nuri-seo-end-->/g, '');
await copyFile('../../THIRD_PARTY_LICENSES.md','dist/licenses.txt');

// Compute exact SHA-256 hashes of inline executable <script> blocks (pre-paint preference loader) for strict Web CSP.
const inlineHashes = [];
for (const match of template.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>([\s\S]*?)<\/script>/gi)) {
  if (match[1]) {
    inlineHashes.push(`'sha256-${createHash('sha256').update(match[1], 'utf8').digest('base64')}'`);
  }
}
const scriptSrc = ["'self'", "'wasm-unsafe-eval'", ...inlineHashes].join(' ');
const csp = [
  "default-src 'self'",
  `script-src ${scriptSrc}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "worker-src 'self' blob:",
  "connect-src 'self' blob: data:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const FRIENDLY_SUMMARY = {
  '/tools/meta-cleaner/': '사진에 숨은 촬영 위치·카메라 정보를 지우고 아이폰 사진도 깨끗한 JPG 사본으로 저장하세요.',
  '/tools/document-cleaner/': 'PDF·워드·엑셀·파워포인트·한글 문서의 작성자와 회사 이름 등 숨은 속성을 지우세요.',
  '/tools/safe-pdf/': '여러 PDF를 합치거나 원하는 쪽만 골라 회전·삭제·개별 ZIP 나누기까지 브라우저에서 바로 처리하세요.',
  '/tools/color-access-guard/': '글자색과 배경색이 누구나 읽기 쉬운 조합인지 WCAG 명암비 기준으로 바로 확인하세요.',
  '/tools/safe-qr-linkcheck/': '링크를 열지 않고 사칭 도메인·위험 설치 파일 여부를 오프라인 검사하고 만료 없는 QR을 만드세요.',
  '/tools/faceshield-local/': '단체 사진 속 얼굴이나 민감 영역을 기기 안에서 모자이크·블러 처리하고 동의자만 클릭 해제하세요.',
  '/tools/clean-archive/': '광고 없이 ZIP 파일의 깨진 한글 이름을 복원하고 위장 실행파일을 사전 경고하며 깨끗한 ZIP을 만드세요.',
  '/tools/cleanspace-finder/': '폴더 속 완전 중복 파일과 유사한 연사 사진을 브라우저 안에서 비교하고 정리 목록을 만드세요.',
  '/tools/easyread-companion/': '복잡한 공지사항이나 긴 글을 큰 글씨·읽기 자 화면으로 정돈하고 기기 음성으로 편안하게 들으세요.',
};

const liveProducts = getCatalogProducts().filter(p=>p.webSupport.available && p.instantWebPath);
const pages = [
  {name:'누리도구',instantWebPath:'/',summary:'Windows용 누리클린 다운로드 안내. 사진·문서 정보 지우기, PDF 편집, QR 검사 등 무료 웹 도구도 설치 없이 사용할 수 있습니다.'},
  {name:'사용 가이드',instantWebPath:'/guide/',summary:'9개 무료 로컬 웹 도구의 사용 방법, 큰 글씨·다크·고대비 설정과 지원 한계를 안내합니다.'},
  {name:'데스크톱 앱',instantWebPath:'/desktop/',summary:'누리클린과 선택형 런처 개발 현황, 그리고 개발자용 CLI·MCP 자동화 기능을 확인합니다.'},
  ...liveProducts.map(p => ({...p, summary: FRIENDLY_SUMMARY[p.instantWebPath] ?? p.summary})),
];
const escape=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const ogImage = (siteUrl || '') + '/toolbox.webp';

function buildHtml(page, { noindex = false } = {}) {
  const path = page.instantWebPath;
  const title = path==='/' ? page.name : page.name + ' | 누리도구';
  const canonicalHref = (siteUrl || '') + path;
  const schema = {'@context':'https://schema.org','@type':path==='/'?'WebSite':path.startsWith('/tools/')?'WebApplication':'WebPage',
    name:page.name,description:page.summary,inLanguage:'ko-KR',...(siteUrl && !noindex?{url:canonicalHref}:{})};
  const seoMeta = [
    '<!--nuri-seo-start-->',
    `<meta http-equiv="Content-Security-Policy" content="${escape(csp)}">`,
    ...(noindex ? ['<meta name="robots" content="noindex">'] : [`<link rel="canonical" href="${escape(canonicalHref)}">`]),
    `<meta property="og:type" content="${path==='/'?'website':'article'}">`,
    `<meta property="og:locale" content="ko_KR">`,
    `<meta property="og:site_name" content="누리도구">`,
    `<meta property="og:title" content="${escape(title)}">`,
    `<meta property="og:description" content="${escape(page.summary)}">`,
    ...(siteUrl && !noindex ? [`<meta property="og:url" content="${escape(canonicalHref)}">`] : []),
    `<meta property="og:image" content="${escape(ogImage)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escape(title)}">`,
    `<meta name="twitter:description" content="${escape(page.summary)}">`,
    `<meta name="twitter:image" content="${escape(ogImage)}">`,
    `<script type="application/ld+json">${JSON.stringify(schema).replaceAll('<','\\u003c')}</script>`,
    '<!--nuri-seo-end-->',
  ].join('\n    ');
  return template.replace(/<title>.*?<\/title>/,'<title>'+escape(title)+'</title>')
    .replace(/<meta name="description"[^>]*>/,'<meta name="description" content="'+escape(page.summary)+'">')
    .replace('</head>',seoMeta+'\n  </head>')
    .replace(/<div id="root">[\s\S]*?(?=\s*<script\s+type="module"|\s*<\/body>)/,()=>'<div id="root">'+render(path)+'</div>');
}

for(const page of pages) {
  const html = buildHtml(page);
  await mkdir('dist'+page.instantWebPath,{recursive:true});
  await writeFile('dist'+page.instantWebPath+'index.html',html);
}

// Static 404.html for unknown routes (Cloudflare Pages, GitHub Pages, Netlify).
await writeFile('dist/404.html', buildHtml({
  name: '페이지를 찾지 못했습니다',
  instantWebPath: '/404',
  summary: '요청한 주소를 찾지 못했습니다. 누리도구 도구 모음으로 이동해 주세요.',
}, { noindex: true }));

// Inject core hashed Vite assets (excluding heavy on-demand wasm-bundle) into dist/sw.js for reliable offline tool use.
const assetFiles = (await readdir('dist/assets').catch(() => []))
  .filter(name => /\.(js|css|woff2)$/i.test(name) && !/wasm-bundle/i.test(name))
  .sort()
  .map(name => `/assets/${name}`);
const swSource = await readFile('dist/sw.js', 'utf8');
const swVersion = createHash('sha256').update(assetFiles.join('\n')).digest('hex').slice(0, 8);
const swBuilt = swSource
  .replace(/const CACHE_NAME = '[^']+';/, `const CACHE_NAME = 'nuri-static-${swVersion}';`)
  .replace(/const ASSET_URLS = \[[\s\S]*?\];/, `const ASSET_URLS = ${JSON.stringify(assetFiles, null, 2)};`);
await writeFile('dist/sw.js', swBuilt);

await writeFile('dist/llms.txt','# 누리도구\n\n'+pages.map(p=>'- ['+p.name+']('+(siteUrl||'')+p.instantWebPath+') '+p.summary).join('\n')+'\n');

const fullLines = [
  '# 누리도구 (NuriTools) — 전체 문서 요약',
  '',
  '> 클라우드 업로드 0바이트, 회원가입 없음, 광고·추적 없음. 모든 파일 처리는 사용자 브라우저 안에서 로컬로 수행되며 원본을 덮어쓰지 않고 새 사본으로 저장합니다.',
  '',
  '## 바로 사용하는 웹 도구',
  ...liveProducts.flatMap(p => [
    `### ${p.name} (${(siteUrl||'')+p.instantWebPath})`,
    `- 설명: ${FRIENDLY_SUMMARY[p.instantWebPath] ?? p.summary}`,
    `- 코드 라이선스: ${p.codeLicense}`,
    `- 지원 한계: ${(p.webSupport.limitations ?? []).join(' / ') || '가이드 참조'}`,
    '',
  ]),
  '## 로컬 CLI 및 MCP 자동화 (누리클린)',
  '- CLI: `nuri-clean inspect --input <상대경로> --json` / `nuri-clean clean --input <상대경로> --output <새경로> --yes [--preserve-orientation] [--extract-jpeg-still] --json`',
  '- MCP (stdio JSON-RPC): `nuri-clean mcp` (`inspect`, `clean` 도구 제공, 상대 경로 샌드박싱 및 기존 파일 덮어쓰기 차단)',
  '',
  '## 안내 및 정책',
  `- [사용 가이드](${(siteUrl||'')}/guide/): 도구별 사용 방법, 큰 글씨(100/115/130%)·고대비·키보드 단축키, 파일 처리와 한계`,
  `- [데스크톱 앱 현황](${(siteUrl||'')}/desktop/): Windows x64 로컬 시험판 현황 및 CLI·MCP 안내 (공개 다운로드 미제공)`,
  `- [오픈소스 라이선스 고지](${(siteUrl||'')}/licenses.txt): 포함 라이브러리·글꼴 라이선스 원문 (MIT · Apache-2.0 · LGPL-3.0 + GPLv3 전문 포함)`,
  '',
];
await writeFile('dist/llms-full.txt', fullLines.join('\n'));

if (siteUrl) {
  const today = new Date().toISOString().slice(0, 10);
  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...pages.map(p => `  <url><loc>${escape(siteUrl + p.instantWebPath)}</loc><lastmod>${today}</lastmod></url>`),
    '</urlset>',
    '',
  ].join('\n');
  await writeFile('dist/sitemap.xml', sitemap);
  const robots = (await readFile('dist/robots.txt', 'utf8')).trimEnd();
  await writeFile('dist/robots.txt', `${robots}\nSitemap: ${siteUrl}/sitemap.xml\n`);
}
