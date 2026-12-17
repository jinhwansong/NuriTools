import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {extname,join,normalize} from 'node:path';
import puppeteer from 'puppeteer-core';
import {getCatalogProducts} from '@nuritools/catalog';
import {contrast,parseColorInput,suggestContrastColor} from '../src/contrast.ts';
import {createHash} from 'node:crypto';
import {render,windowsInstallers} from '../dist-ssr/render.js';

const MIME = {
  '.html':'text/html; charset=utf-8',
  '.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8',
  '.svg':'image/svg+xml',
  '.webp':'image/webp',
  '.woff2':'font/woff2',
  '.webmanifest':'application/manifest+json; charset=utf-8',
  '.txt':'text/plain; charset=utf-8',
};

test('contrast is symmetric, compares before rounding, and rejects malformed HEX',()=>{
  assert.deepEqual(contrast('#000000','#ffffff'),{ratio:21,aa:true,aaa:true});
  assert.deepEqual(contrast('#FFFFFF','#000000'),{ratio:21,aa:true,aaa:true});
  assert.equal(contrast('#777777','#FFFFFF').aa,false);
  assert.equal(contrast('#ffffff','#767676').aa,true);
  assert.equal(contrast('#111111','#111111').ratio,1);
  assert.throws(()=>contrast('#RGB','#fff'));
  assert.throws(()=>contrast('123456','#ffffff'));
  assert.throws(()=>contrast('#12345g','#ffffff'));
});

test('suggestContrastColor preserves hue closely while guaranteeing normal AA across edge cases',()=>{
  // Already passing returns original color normalized
  assert.equal(suggestContrastColor('#152344','#b8e3ff'),'#152344');

  // Chromatic failing colors keep hue (do not collapse to pure black/white) and pass AA
  const chromaticCases = [
    ['#8a94a6','#ffffff'],
    ['#e07a5f','#ffffff'],
    ['#38bdf8','#ffffff'],
    ['#475569','#0f172a'],
    ['#c084fc','#ffffff'],
  ];
  for (const [fg,bg] of chromaticCases) {
    const fixed = suggestContrastColor(fg,bg);
    assert.notEqual(fixed,'#000000',`expected hue-preserving shade instead of #000000 for ${fg} on ${bg}`);
    assert.notEqual(fixed,'#ffffff',`expected hue-preserving shade instead of #ffffff for ${fg} on ${bg}`);
    assert.equal(contrast(fixed,bg).aa,true,`expected AA pass for ${fixed} on ${bg}`);
    assert.ok(contrast(fixed,bg).ratio < 6.5,`expected closest practical AA shade, got ${contrast(fixed,bg).ratio} for ${fixed}`);
  }

  // Achromatic and mid-gray edge cases (including black-on-black) must always pass AA
  for (const [fg,bg] of [['#000000','#000000'],['#ffffff','#ffffff'],['#808080','#808080'],['#767676','#767676']]) {
    const fixed = suggestContrastColor(fg,bg);
    assert.equal(contrast(fixed,bg).aa,true,`expected AA pass for ${fixed} on ${bg}`);
  }
  assert.throws(()=>suggestContrastColor('#bad','#ffffff'));
});

test('parseColorInput normalizes HEX, rgb(), and hsl() and rejects malformed or out-of-range values',()=>{
  // 6-digit & 3-digit HEX
  assert.equal(parseColorInput('#152344'),'#152344');
  assert.equal(parseColorInput('  B8E3FF  '),'#b8e3ff');
  assert.equal(parseColorInput('#fff',false),null);
  assert.equal(parseColorInput('#fff',true),'#ffffff');
  assert.equal(parseColorInput('0aF',true),'#00aaff');

  // CSS rgb() comma and space syntax
  assert.equal(parseColorInput('rgb(21, 35, 68)'),'#152344');
  assert.equal(parseColorInput('RGB(184 227 255)'),'#b8e3ff');
  assert.equal(parseColorInput('rgb(0,0,0)'),'#000000');
  assert.equal(parseColorInput('rgb(255 255 255)'),'#ffffff');

  // CSS hsl() comma and space syntax
  assert.equal(parseColorInput('hsl(0, 100%, 50%)'),'#ff0000');
  assert.equal(parseColorInput('hsl(120 100% 50%)'),'#00ff00');
  assert.equal(parseColorInput('hsl(240, 100%, 50%)'),'#0000ff');
  assert.equal(parseColorInput('hsl(360, 100%, 50%)'),'#ff0000');
  assert.equal(parseColorInput('hsl(0, 0%, 100%)'),'#ffffff');
  assert.equal(parseColorInput('HSL(220deg 53% 17%)'),'#142442');

  // Invalid / out-of-range / mixed syntax rejected
  for (const bad of [
    '', '   ', '##152344', '#12345', '#12345g', 'red',
    'rgb(256, 0, 0)', 'rgb(-1, 0, 0)', 'rgb(10, 20)', 'rgb(10, 20 30)', 'rgb(10.5, 20, 30)', 'rgba(10, 20, 30, 0.5)',
    'hsl(361, 50%, 50%)', 'hsl(120, 101%, 50%)', 'hsl(120, 50%, 101%)', 'hsl(-10, 50%, 50%)',
    'hsl(120, 50, 50)', 'hsl(120, 50% 50%)',
  ]) {
    assert.equal(parseColorInput(bad,true),null,`expected null for invalid input: ${bad}`);
  }
});

test('static pages contain accessible web tools and only verified Windows downloads when enabled',async()=>{
  const home=await readFile('dist/index.html','utf8');
  assert.match(home,/개발 예정/);
  assert.match(home,/type="search"/);
  assert.match(home,/src="\/nuriclean-windows-ko\.webp"/);
  assert.ok((await readFile('dist/nuriclean-windows-ko.webp')).length > 0);
  assert.match(home,/href="#web-tools"/);
  assert.match(home,/id="web-tools"[^>]*>[\s\S]*?설치 없이 쓰는 웹 도구/);
  assert.match(home,/class="nuri-skip-link" href="#main-content"/);
  assert.match(home,/<main id="main-content" tabIndex="-1">/i);
  assert.equal((home.match(/<main\b/g)??[]).length,1,'expected exactly one <main> on home');
  assert.equal((home.match(/http-equiv="Content-Security-Policy"/g)??[]).length,1,'expected single CSP meta on home');
  assert.match(home,/<\/main><footer/);
  assert.match(home,/http-equiv="Content-Security-Policy"[^>]*sha256-/);
  assert.doesNotMatch(home,/type="file"|type="color"/);

  const notFound=await readFile('dist/404.html','utf8');
  assert.match(notFound,/name="robots" content="noindex"/);
  assert.match(notFound,/<h1>페이지를 찾지 못했습니다<\/h1>/);
  const sw=await readFile('dist/sw.js','utf8');
  assert.match(sw,/\/assets\/[^"]+\.js/);
  assert.doesNotMatch(sw,/wasm-bundle/);

  const guide=await readFile('dist/guide/index.html','utf8');
  assert.match(guide,/작성자/);
  assert.match(guide,/예시 사진으로 해보기/);
  assert.match(guide,/예시 문서로 해보기/);
  assert.match(guide,/32 MiB/);
  assert.match(guide,/암호화·서명|암호나 전자서명/);
  assert.match(guide,/EXIF/);
  assert.match(guide,/PDF\/A/);
  assert.match(guide,/사본/);
  assert.match(guide,/완전한 익명화를 보장하지 않습니다/);
  assert.match(guide,/id="accessibility"/);
  assert.match(guide,/id="privacy"/);
  // First link inside #document must open the document cleaner tool (used by smoke tests and keyboard flow).
  const docSection=guide.match(/id="document"[\s\S]*?<\/section>/);
  assert.ok(docSection,'expected #document section in guide');
  assert.match(docSection[0],/<a[^>]+href="\/tools\/document-cleaner\/"/);

  const desktop=await readFile('dist/desktop/index.html','utf8');
  const installerLinks = /href="[^"]*\.(?:exe|dmg)\b/g;
  if (windowsInstallers) {
    const names = ['nuri-clean', 'nuri-launcher'];
    assert.deepEqual(home.match(installerLinks), ['href="/downloads/nuri-clean-setup.exe']);
    assert.deepEqual(desktop.match(installerLinks), names.map(name=>'href="/downloads/'+name+'-setup.exe'));
    const checksums = await readFile('../launcher/src-tauri/target/release/bundle/nsis/SHA256SUMS.txt','utf8');
    for (const name of names) {
      const bytes = await readFile('dist/downloads/'+name+'-setup.exe');
      const hash = createHash('sha256').update(bytes).digest('hex');
      assert.ok(checksums.includes(hash+'  '+name+'_'), name);
    }
  } else {
    assert.match(home,/데스크톱 앱 다운로드 안내/);
    assert.match(desktop,/공개 다운로드/);
    assert.doesNotMatch(home+desktop,installerLinks);
    assert.equal(existsSync('dist/downloads'),false);
  }
  assert.match(await readFile('dist/robots.txt','utf8'),/^User-agent: \*/);
  assert.match(await readFile('dist/favicon.svg','utf8'),/<svg/);

  const index=await readFile('dist/llms.txt','utf8');
  const fullIndex=await readFile('dist/llms-full.txt','utf8');
  assert.match(fullIndex,/누리도구/);
  for(const p of getCatalogProducts()) {
    if (!p.webSupport.available) {
      assert.equal(index.includes(p.slug),false);
      continue;
    }
    const page=await readFile('dist'+p.instantWebPath+'index.html','utf8');
    assert.ok(page.includes('<h1>'+p.name+'</h1>'));
    assert.equal((page.match(/<h1\b/g)??[]).length,1,'expected exactly one h1 on '+p.instantWebPath);
    assert.ok(index.includes(p.instantWebPath));
    assert.ok(fullIndex.includes(p.instantWebPath));
    assert.ok(home.includes(p.instantWebPath));
    assert.match(page,p.id==='color-access-guard'?/type="color"/:/type="file"/);
    assert.match(page,/사용 방법/);
    assert.match(page,/application\/ld\+json/);
    assert.match(page,/rel="canonical"/);
    assert.match(page,/property="og:title"/);
    assert.match(page,/property="og:image"/);
    assert.match(page,/aria-current="page"/);
    assert.doesNotMatch(page+guide,installerLinks);
    assert.doesNotMatch(page+home+guide+desktop,/releases\/download|<script[^>]+src="https?:|adsbygoogle|googlesyndication/i);
  }
});

test('SSR normalizes routes and renders an accessible 404 fallback for unknown paths',()=>{
  assert.equal(render('/guide'),render('/guide/'));
  assert.equal(render('/tools/meta-cleaner/index.html'),render('/tools/meta-cleaner/'));
  const missing=render('/does-not-exist');
  assert.match(missing,/<h1>페이지를 찾지 못했습니다<\/h1>/);
  assert.match(missing,/href="\/"/);
  assert.match(missing,/href="\/guide\/"/);
  assert.doesNotMatch(missing,/aria-current="page"/);
});

const chromePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

test('interactive keyboard, search, bilingual planned list, mobile large-text layout, and contrast edge cases',{skip:!existsSync(chromePath)},async()=>{
  const server=createServer(async(req,res)=>{
    const cleanPath=decodeURIComponent((req.url||'/').split('?')[0]);
    const rel=normalize(cleanPath).replace(/^([/\\])+/, '');
    let filePath=join('dist',rel);
    if(cleanPath.endsWith('/') || !extname(filePath)) filePath=join(filePath,'index.html');
    try {
      const body=await readFile(filePath);
      res.writeHead(200,{'content-type':MIME[extname(filePath)]||'application/octet-stream'});
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const {port}=server.address();
  const base=`http://127.0.0.1:${port}`;
  const browser=await puppeteer.launch({executablePath:chromePath,headless:true});
  try {
    const page=await browser.newPage();
    const errors=[];
    page.setDefaultTimeout(6000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{
      if(/^https?:/.test(r.url()) && !r.url().startsWith(base)) errors.push('External request: '+r.url());
    });

    // 1. Home keyboard search (/ focus, synonym filter, Esc clear, empty-state recovery)
    await page.setViewport({width:1280,height:900});
    await page.goto(base+'/',{waitUntil:'networkidle2'});
    const initialCards=await page.$$eval('.tool-card',els=>els.length);
    assert.ok(initialCards>=3,'expected at least 3 available tool cards on home');
    await page.keyboard.press('/');
    assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('type')),'search');
    await page.keyboard.type('작성자');
    await page.waitForFunction(()=>document.querySelectorAll('.tool-card').length===1);
    assert.match(await page.$eval('.tool-card h3',el=>el.textContent),/문서 정보 지우기/);
    await page.keyboard.press('Escape');
    await page.waitForFunction(expected=>document.querySelectorAll('.tool-card').length===expected,{},initialCards);
    await page.keyboard.type('없는도구xyz');
    await page.waitForSelector('.empty-search .chip-btn');
    await page.click('.empty-search .chip-btn');
    await page.waitForFunction(()=>document.querySelectorAll('.tool-card').length>=1);
    await page.click('.section-title .text-action');
    assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('type')),'search');

    // 2. English mode & planned list readability (no raw slugs, data-status=planned preserved)
    await page.click('.filter-switch button:last-child');
    await page.waitForSelector('.tool-list li [data-status=planned]');
    await page.click('.tool-header .language');
    await page.waitForSelector('html[lang=en-US]');
    const plannedTexts=await page.$$eval('.tool-list li strong',els=>els.map(e=>e.textContent||''));
    assert.ok(plannedTexts.length>5);
    assert.ok(plannedTexts.some(t=>t.includes('NuriCut AI')),'expected human-readable English planned title');
    assert.ok(plannedTexts.every(t=>!/^[a-z0-9-]+$/.test(t)),'planned items must not display raw kebab-case slugs in English');
    assert.ok(await page.$('.tool-list li [data-status=planned]'),'expected data-status=planned in English');
    await page.click('.filter-switch button:first-child');
    await page.waitForSelector('.tool-card');
    const enCardBadges=await page.$$eval('.tool-card .card-base span:first-child',els=>els.map(e=>e.textContent||''));
    assert.ok(enCardBadges.every(t=>!/[가-힣]/.test(t)),'English tool card format tags must not contain Korean: '+enCardBadges.join(', '));

    // 2.5 Dark mode toggle persists across reload without breaking high-contrast override
    await page.click('.tool-header .theme-toggle');
    await page.waitForSelector('.nuri-shell[data-theme="dark"]');
    await page.reload({waitUntil:'networkidle2'});
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.nuriTheme),'dark');
    await page.click('.tool-header .theme-toggle');
    await page.waitForSelector('.nuri-shell[data-theme="light"]');

    // Switch back to Korean and enable 130% large text + high contrast
    await page.click('.tool-header .language');
    await page.waitForSelector('html[lang=ko-KR]');
    await page.click('.tool-header summary');
    await page.select('.tool-header select','130');
    await page.click('.tool-header input[type=checkbox]');
    await page.waitForSelector('[data-contrast=true]');
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval('.tool-header details',el=>el.open),false);

    // 3. Mobile 320px & 390px at 130% text size + high contrast: no horizontal scroll & no hero text/panel overlap
    for(const width of [390,320]) {
      await page.setViewport({width,height:900});
      const layout=await page.evaluate(()=>{
        const h1=document.querySelector('.welcome h1').getBoundingClientRect();
        const p=document.querySelector('.welcome p').getBoundingClientRect();
        const preview=document.querySelector('.desktop-preview').getBoundingClientRect();
        const overlaps=(a,b)=>a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top;
        return {
          overflow:document.documentElement.scrollWidth>window.innerWidth,
          h1Overlap:overlaps(h1,preview),
          pOverlap:overlaps(p,preview),
        };
      });
      assert.equal(layout.overflow,false,`home overflow at width ${width} with 130% text`);
      assert.equal(layout.h1Overlap,false,`hero h1 overlaps the app preview at width ${width}`);
      assert.equal(layout.pOverlap,false,`hero paragraph overlaps the app preview at width ${width}`);
    }

    // 4. Guide page at 320px + 130% text size: no horizontal overflow and anchor navigation works
    await page.goto(base+'/guide/',{waitUntil:'networkidle2'});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false,'guide overflow at 320px 130%');
    assert.ok(await page.$('#accessibility'));
    assert.ok(await page.$('#privacy'));

    // 5. Contrast panel: local preview text, copy + fallback, HEX edge cases, hue-preserving fix + undo
    await page.goto(base+'/tools/color-access-guard/',{waitUntil:'networkidle2'});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false,'contrast overflow at 320px 130%');

    // Optional local preview text updates specimen and clears back to default
    const previewInput='.preview-input input[type=text]';
    await page.type(previewInput,'공지사항 안내 버튼');
    assert.equal(await page.$eval('.specimen strong',el=>el.textContent),'공지사항 안내 버튼');
    assert.equal(await page.$eval('.specimen .specimen-body',el=>el.textContent),'공지사항 안내 버튼');
    await page.click('.preview-clear-btn');
    assert.equal(await page.$eval('.specimen strong',el=>el.textContent),'읽기 좋은 글자');

    // Accessible copy actions (Text HEX, Background HEX, CSS) with mocked clipboard success
    await page.evaluate(()=>{
      window.__copied=[];
      Object.defineProperty(navigator,'clipboard',{
        configurable:true,
        value:{writeText:async text=>{ window.__copied.push(text); }},
      });
    });
    await page.click('.colors .color-field:first-child .copy-icon-btn');
    await page.waitForSelector('.copy-confirmed');
    await page.click('.colors .color-field:last-child .copy-icon-btn');
    await page.click('.copy-css-btn');
    const copiedList=await page.evaluate(()=>window.__copied);
    assert.deepEqual(copiedList,['#152344','#B8E3FF','color: #152344; background-color: #B8E3FF;']);

    // Clipboard failure reveals accessible manual copy fallback without horizontal overflow
    await page.evaluate(()=>{
      Object.defineProperty(navigator,'clipboard',{
        configurable:true,
        value:{writeText:async()=>{ throw new Error('denied'); }},
      });
    });
    await page.click('.copy-css-btn');
    await page.waitForSelector('.copy-fallback input[readonly]');
    assert.equal(await page.$eval('.copy-fallback input[readonly]',el=>el.value),'color: #152344; background-color: #B8E3FF;');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false,'contrast fallback overflow at 320px 130%');
    // Changing colors clears stale manual copy fallback automatically
    await page.click('.colors .swap-btn');
    assert.equal(await page.$('.copy-fallback'),null);
    await page.click('.colors .swap-btn');
    await page.click('.copy-css-btn');
    await page.waitForSelector('.copy-fallback input[readonly]');
    await page.click('.copy-fallback button');
    assert.equal(await page.$('.copy-fallback'),null);

    const hexSelector='.colors .color-field:first-child input[type=text]';
    const bgHexSelector='.colors .color-field:last-child input[type=text]';
    await page.click(hexSelector,{clickCount:3});
    await page.keyboard.type('#12345');
    assert.equal(await page.$eval(hexSelector,el=>el.getAttribute('aria-invalid')),'true');
    const describedBy=await page.$eval(hexSelector,el=>el.getAttribute('aria-describedby'));
    assert.ok(describedBy && await page.$('#'+describedBy),'invalid HEX input must link to a visible hint via aria-describedby');

    // 3-digit shorthand expands on blur
    await page.click(hexSelector,{clickCount:3});
    await page.keyboard.type('#fff');
    assert.equal(await page.$eval(hexSelector,el=>el.getAttribute('aria-invalid')),'false');
    await page.$eval(hexSelector,el=>el.blur());
    assert.equal(await page.$eval(hexSelector,el=>el.value),'#FFFFFF');

    // Swap keeps HEX text inputs synchronized
    const beforeFg=await page.$eval(hexSelector,el=>el.value);
    const beforeBg=await page.$eval(bgHexSelector,el=>el.value);
    await page.click('.colors .swap-btn');
    assert.equal(await page.$eval(hexSelector,el=>el.value),beforeBg);
    assert.equal(await page.$eval(bgHexSelector,el=>el.value),beforeFg);

    // Low-contrast preset triggers AA fail, hue-preserving fix passes AA (not #000000), and Undo reverses it
    await page.click('.contrast-presets .chip-btn:last-of-type');
    await page.waitForSelector('.contrast .text-action');
    assert.equal(await page.$eval('.contrast output span',el=>el.dataset.pass),'false');
    await page.click('.contrast .text-action');
    await page.waitForFunction(()=>document.querySelector('.contrast .text-action')===null);
    assert.equal(await page.$eval('.contrast output span',el=>el.dataset.pass),'true');
    const adjustedFg=await page.$eval(hexSelector,el=>el.value);
    assert.notEqual(adjustedFg,'#000000','expected hue-preserving AA suggestion rather than #000000');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false,'contrast undo bar overflow at 320px 130%');
    await page.click('.undo-btn');
    await page.waitForSelector('.contrast .text-action');
    assert.equal(await page.$eval(hexSelector,el=>el.value),'#8A94A6');

    // Background-color AA suggestion passes AA and Undo restores the original background
    await page.waitForSelector('.bg-suggest-btn');
    await page.click('.bg-suggest-btn');
    await page.waitForFunction(()=>document.querySelector('.contrast .text-action')===null);
    assert.equal(await page.$eval('.contrast output span',el=>el.dataset.pass),'true');
    assert.notEqual(await page.$eval(bgHexSelector,el=>el.value),'#FFFFFF');
    await page.click('.undo-btn');
    await page.waitForSelector('.bg-suggest-btn');
    assert.equal(await page.$eval(bgHexSelector,el=>el.value),'#FFFFFF');

    // RGB and HSL color paste normalizes into HEX
    await page.click(hexSelector,{clickCount:3});
    await page.keyboard.type('rgb(21, 35, 68)');
    assert.equal(await page.$eval(hexSelector,el=>el.value),'#152344');
    await page.click(bgHexSelector,{clickCount:3});
    await page.keyboard.type('hsl(204, 100%, 86%)');
    assert.equal(await page.$eval(bgHexSelector,el=>el.value),'#B8E2FF');

    // Black-on-black remains fixable via .contrast .text-action
    await page.evaluate(()=>{
      document.querySelectorAll('input[type=color]').forEach(el=>{
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'#000000');
        el.dispatchEvent(new Event('input',{bubbles:true}));
      });
    });
    await page.waitForFunction(()=>document.querySelector('output').textContent.includes('1.00:1'));
    await page.click('.contrast .text-action');
    await page.waitForFunction(()=>document.querySelector('.contrast .text-action')===null);
    assert.equal(await page.$eval('.contrast output span',el=>el.dataset.pass),'true');

    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
    server.close();
  }
});
