// Exercise only the locally built Tauri apps, with a temporary WebView2 profile.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {readFile,mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import puppeteer from 'puppeteer-core';
import {cleanMetadata} from '@nuritools/meta-cleaner-core';
import {checkBatchZip} from './batch-smoke.mjs';
import {checkJpegCopy} from './jpeg-smoke.mjs';

assert.equal(process.platform,'win32');
const release=fileURLToPath(new URL('../../launcher/src-tauri/target/release/',import.meta.url));
async function waitForFile(path) {
  for(let i=0;i<120;i++) {
    const bytes=await readFile(path).catch(()=>null);
    if(bytes?.length) return bytes;
    await wait(150);
  }
  throw new Error('Missing test output '+path);
}

async function desktop(name,run) {
  const profile=await mkdtemp(join(tmpdir(),'nuri-desktop-'));
  const app=spawn(join(release,name+'.exe'),[],{
    windowsHide:true,stdio:'ignore',env:{...process.env,WEBVIEW2_USER_DATA_FOLDER:profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=0 --remote-debugging-address=127.0.0.1'},
  });
  let chrome;
  try {
    const portFile=await waitForFile(join(profile,'EBWebView','DevToolsActivePort'));
    const [port]=portFile.toString().trim().split(/\r?\n/);
    assert.match(port,/^\d+$/);
    chrome=await puppeteer.connect({browserURL:'http://127.0.0.1:'+port,defaultViewport:null,protocolTimeout:15000});
    const target=await chrome.waitForTarget(t=>t.type()==='page' && /tauri\.localhost/.test(t.url()),{timeout:12000});
    const page=await target.page();
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>console.log(e.message));
    await page.waitForSelector('main h1');
    console.log(name,await page.title());
    try {await run(page,profile);} catch(e) {
      console.log((await page.evaluate(()=>document.body.innerText)).slice(0,420));
      throw e;
    }
  } finally {
    await chrome?.disconnect();
    if(app.exitCode===null) app.kill();
    await wait(1200);
    await rm(profile,{force:true,recursive:true,maxRetries:8,retryDelay:500});
  }
}

await desktop('nuri-clean',async(page,profile)=>{
  const client=await page.createCDPSession();
  await client.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:profile});
  await checkJpegCopy(page,profile);
  await checkBatchZip(page,profile);
  // Verify Tauri CSP allows libheif-js WASM HEIC decoding inside WebView2.
  const heicFile=join(profile,'아이폰.HEIC');
  await writeFile(heicFile,Buffer.from('AAAAGGZ0eXBoZWljAAAAAG1pZjFoZWljAAABM21ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAHBpY3QAAAAAAAAAAAAAAAAAAAAADnBpdG0AAAAAAAEAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAALdpcHJwAAAAmWlwY28AAAAUaXNwZQAAAAAAAAAgAAAAEAAAAHRodmNDAQFgAAAAkAAAAAAAHvAA/P34+AAADwOgAAEAGEABDAH//wFgAAADAJAAAAMAAAMAHpWYCaEAAQAoQgEBAWAAAAMAkAAAAwAAAwAeoEIRZZWaryvAWgIAAAMAAgAAAwAyEKIAAQAGRAHBc9CJAAAACWlyb3QBAAAAFmlwbWEAAAAAAAAAAQABAwGCAwAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAFTAAAAFQAAAB1tZGF0AAAAESgBrx2A8A4I/4l59+oWVX54','base64'));
  await (await page.waitForSelector('.file-work input[type=file]')).uploadFile(heicFile);
  await page.waitForSelector('.photo-result .nuri-btn');
  await page.click('.photo-result .nuri-btn');
  const heicOut=await waitForFile(join(profile,'아이폰.clean.jpg'));
  assert.equal((await cleanMetadata(heicOut,'아이폰.clean.jpg')).removedFields.length,0);
  await page.click('.photo-result .text-action');
  console.log('Verified WebView2 HEIC WASM conversion under Tauri CSP:',heicOut.length,'bytes');
  for(const [index,name] of [[1,'sample-capture-meta.clean.png'],[2,'sample-report.clean.pdf']]) {
    await page.click('nav button:nth-child('+index+')');
    await page.click('.clean-workspace .text-action');
    await page.waitForSelector('.photo-result .nuri-btn');
    await page.click('.photo-result .nuri-btn');
    const bytes=await waitForFile(join(profile,name));
    assert.equal((await cleanMetadata(bytes,name)).removedFields.length,0);
    console.log('Verified exported copy',name,bytes.length);
  }
});

await desktop('nuri-launcher',async page=>{
  await page.waitForSelector('.package-line .actions button');
  const primary='.package-line .actions .nuri-btn--primary';
  const managed=join(process.env.LOCALAPPDATA,'org.nuritools.launcher','cleaner','nuri-clean.exe');
  if(await stat(managed).catch(()=>null)) {
    console.log('Existing managed file. Skipped install and removal.');
    return;
  }
  assert.equal((await page.$eval(primary,b=>b.textContent)).trim(),'설치');
  await page.click(primary);
  await page.click('.confirm-change .nuri-btn--outline');
  assert.equal(await stat(managed).catch(()=>null),null);
  await page.click(primary);
  await page.click('.confirm-change .confirm');
  await page.waitForSelector('.package-line .nuri-btn--outline');
  assert.deepEqual(await readFile(managed),await readFile(join(release,'nuri-clean.exe')));
  // Close only the newly installed test copy, even if another NuriClean is open.
  await page.click(primary);
  const result=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`
    for ($attempt = 0; $attempt -lt 80; $attempt++) {
      $copy = @(Get-Process -Name nuri-clean -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $env:NURI_MANAGED_SMOKE_EXE -and $_.MainWindowHandle -ne 0 })
      if ($copy.Count -eq 1) {
        if (!$copy[0].CloseMainWindow() -or !$copy[0].WaitForExit(8000)) { exit 2 }
        Write-Output 'launched'
        exit 0
      }
      Start-Sleep -Milliseconds 200
    }
    exit 3
  `],{windowsHide:true,timeout:35000,env:{...process.env,NURI_MANAGED_SMOKE_EXE:managed},encoding:'utf8'});
  assert.equal(result.trim(),'launched');
  await page.click('.package-line .nuri-btn--outline');
  await page.click('.confirm-change .confirm');
  await page.waitForFunction(()=>!document.querySelector('.package-line .nuri-btn--outline') && !document.querySelector('.confirm-change'));
  assert.equal(await stat(managed).catch(()=>null),null);
  console.log('Verified cancel, managed installation, byte equality, real app launch and removal.');
});
