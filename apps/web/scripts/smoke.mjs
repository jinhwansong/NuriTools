// Run against the three local production previews on ports 4173–4175.
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import puppeteer from 'puppeteer-core';
import {cleanMetadata,createDemoSample} from '@nuritools/meta-cleaner-core';
import {inspectPdf} from '@nuritools/pdf-core';
import {checkBatchZip} from './batch-smoke.mjs';
import {checkJpegCopy} from './jpeg-smoke.mjs';

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless:true,
});
const output = await mkdtemp(join(tmpdir(),'nuri-smoke-'));
const local = 'http://127.0.0.1:';
try {
  const context = await browser.createBrowserContext({
    downloadBehavior:{policy:'allow',downloadPath:output},
  });
  const page = await context.newPage();
  const errors=[];
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{
    if (/^https?:/.test(r.url()) && (!r.url().startsWith(local) || r.method()!=='GET')) errors.push(r.url());
  });
  async function open(path) {
    await page.goto(local+path,{waitUntil:'networkidle2'});
    await page.waitForSelector('main h1');
  }
  async function checkWidth(width) {
    await page.setViewport({width,height:900});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),page.url()+' width '+width);
  }
  async function capture(name) {
    if(process.env.NURI_SCREENSHOTS) await page.screenshot({path:join(process.env.NURI_SCREENSHOTS,name+'.png'),fullPage:true});
  }
  await open('4173/');
  assert.ok(await page.$('link[rel=manifest]'),'expected PWA manifest link');
  await checkWidth(1280);
  await capture('portal');
  await checkWidth(390);
  await capture('home-mobile');
  await page.click('.filter-switch button:last-child');
  await page.waitForSelector('.tool-list li [data-status=planned]');
  await page.click('.filter-switch button:first-child');
  await page.type('input[type=search]','hwpx');
  await page.waitForFunction(()=>document.querySelectorAll('.tool-card').length===1);
  await page.click('.guide-link');
  await page.waitForSelector('#document .steps');
  await checkWidth(1280);
  await capture('guide');
  await page.click('#document a');
  await page.waitForSelector('.clean-workspace');
  await capture('document');
  await checkWidth(390);
  await page.click('.clean-workspace .text-action');
  await page.waitForSelector('.photo-result .nuri-btn');
  assert.match(await page.$eval('.findings',e=>e.textContent),/PDF/);
  await page.click('.photo-result .nuri-btn');
  const docPath=join(output,'sample-report.clean.pdf');
  for(let i=0;i<60;i++) {
    if(await readFile(docPath).catch(()=>null)) break;
    await wait(100);
  }
  assert.equal((await cleanMetadata(await readFile(docPath),'copy.pdf')).removedFields.length,0);
  // NuriPDF: lazy thumbnails, edit sample PDF (rotate page 1, drop page 3 -> 2 pages), 1-click split ZIP, and merge 2 sample PDFs (5 pages).
  await open('4173/tools/safe-pdf/');
  await checkWidth(1280);
  await page.click('.pdf-panel .text-action');
  await page.waitForSelector('.pdf-list li');
  await page.waitForSelector('.pdf-thumb img[src^="blob:"]');
  await capture('pdf');
  await checkWidth(390);
  await page.click('.pdf-split-zip');
  const splitZip=join(output,'sample-guide.pages.zip');
  for(let i=0;i<60;i++) {
    if((await readFile(splitZip).catch(()=>null))?.length) break;
    await wait(100);
  }
  const splitZipBytes=await readFile(splitZip);
  assert.equal(splitZipBytes[0],0x50);
  assert.equal(splitZipBytes[1],0x4b);
  await page.click('.pdf-list li:nth-child(1) .pdf-actions button:first-child');
  await page.click('.pdf-list li:nth-child(3) input[type=checkbox]');
  await page.click('.pdf-editor > .nuri-btn');
  const editedPdf=join(output,'sample-guide.edited.pdf');
  for(let i=0;i<60;i++) {
    if((await readFile(editedPdf).catch(()=>null))?.length) break;
    await wait(100);
  }
  const editedInfo=await inspectPdf(await readFile(editedPdf),'sample-guide.edited.pdf');
  assert.equal(editedInfo.pageCount,2);
  assert.deepEqual(editedInfo.pageRotations,[90,0]);
  await page.click('.pdf-modes button:last-child');
  await page.waitForSelector('.pdf-panel .text-action');
  await page.click('.pdf-panel .text-action');
  await page.waitForSelector('.pdf-list li:nth-child(2)');
  await page.click('.pdf-editor > .nuri-btn');
  const mergedPdf=join(output,'sample-guide.merged.pdf');
  for(let i=0;i<60;i++) {
    if((await readFile(mergedPdf).catch(()=>null))?.length) break;
    await wait(100);
  }
  const mergedInfo=await inspectPdf(await readFile(mergedPdf),'sample-guide.merged.pdf');
  assert.equal(mergedInfo.pageCount,5);
  console.log('NuriPDF thumbnails, split ZIP ('+splitZipBytes.length+'B), edit (2p, 90deg), and merge (5p) verified.');
  await open('4173/tools/color-access-guard/');
  await checkWidth(1280);
  await capture('contrast');
  await page.click('.tool-menu a:first-child');
  await page.waitForSelector('.clean-workspace');
  assert.equal(new URL(page.url()).pathname,'/tools/meta-cleaner/');
  await checkJpegCopy(page,output);
  await page.click('.clean-workspace .text-action');
  await page.waitForSelector('.photo-result .nuri-btn');
  await page.click('.photo-result .nuri-btn');
  const {data,fileName} = createDemoSample('cropped-thumb-png');
  const result = await cleanMetadata(data,fileName);
  const path = join(output,result.cleanedFileName);
  for (let i=0;i<60;i++) {
    if(await readFile(path).catch(()=>null)) break;
    await wait(100);
  }
  assert.deepEqual(await readFile(path),Buffer.from(result.cleanedData));
  console.log('Browser download matches Node output:',result.cleanedBytes,'bytes');
  await page.click('.photo-result .text-action');
  await checkBatchZip(page,output,()=>capture('batch'));
  await checkWidth(375);
  await capture('mobile');
  await page.click('.tool-header summary');
  await page.select('.tool-header select','130');
  await page.click('.tool-header input[type=checkbox]');
  await page.waitForSelector('[data-contrast=true]');
  await checkWidth(320);
  await page.click('.tool-header summary');
  await page.click('.tool-header .language');
  await page.waitForSelector('html[lang=en-US]');
  await checkWidth(375);
  await open('4173/tools/color-access-guard/');
  await page.evaluate(()=>{
    document.querySelectorAll('input[type=color]').forEach(el=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'#000000');
      el.dispatchEvent(new Event('input',{bubbles:true}));
    });
  });
  await page.waitForFunction(()=>document.querySelector('output').textContent.includes('1.00:1'));
  await page.click('.contrast .text-action');
  await page.waitForFunction(()=>document.querySelector('output').textContent.includes('4.55:1'));
  await page.click('.undo-btn');
  await page.waitForFunction(()=>document.querySelector('output').textContent.includes('1.00:1'));
  await open('4174/');
  const selected=join(output,'test.png');
  await writeFile(selected,data.subarray(0,24));
  await (await page.waitForSelector('input[type=file]')).uploadFile(selected);
  await page.waitForSelector('[role=alert]');
  assert.equal(await page.$('.photo-result .nuri-btn'),null);
  await writeFile(selected,data);
  // The picker is remounted after the worker returns an error.
  await (await page.waitForSelector('input[type=file]')).uploadFile(selected);
  await page.waitForSelector('.photo-result .nuri-btn');
  await checkWidth(960);
  await capture('cleaner');
  await open('4175/');
  await page.click('.tool-header nav button:nth-child(2)');
  await page.waitForSelector('ol.steps');
  await page.click('.tool-header nav button:first-child');
  await page.waitForSelector('input[type=search]');
  await page.type('input[type=search]','openmodel');
  await page.waitForFunction(()=>document.querySelectorAll('.tool-list li').length === 1);
  assert.equal(await page.$eval('.tool-list li [data-status]',el=>el.dataset.status),'planned');
  await capture('launcher');
  assert.deepEqual(errors,[]);
  console.log('Portal, color, photo, launcher, settings and local-only request checks passed.');
} finally {
  await browser.close();
  await rm(output,{recursive:true,force:true});
}
