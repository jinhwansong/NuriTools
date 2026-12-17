import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {cleanMetadata,createDemoSample} from '@nuritools/meta-cleaner-core';
import {archiveCopies} from '@nuritools/meta-cleaner-core/archive';
import {jpeg} from '../../../packages/meta-cleaner-core/test/jpeg-fixture.mjs';

export async function checkBatchZip(page, folder, onReady) {
  const {data,fileName} = createDemoSample('cropped-thumb-png');
  const cleaned = await cleanMetadata(data,fileName);
  const normal = join(folder,'일괄-사진.png');
  const alreadyClean = join(folder,'이미정리.png');
  const stillJpg = join(folder,'움직이는.jpg');
  const broken = join(folder,'깨진파일.png');
  const pairJpeg = Buffer.concat([jpeg,jpeg]);
  await writeFile(normal,data);
  await writeFile(alreadyClean,cleaned.cleanedData);
  await writeFile(stillJpg,pairJpeg);
  await writeFile(broken,data.subarray(0,24));
  await (await page.waitForSelector('.file-work input[type=file]')).uploadFile(normal,alreadyClean,stillJpg,broken);
  await page.waitForFunction(()=>document.querySelector('.batch-summary strong')?.textContent?.includes('4/4'));
  assert.equal(await page.$$eval('.batch-files input[type=checkbox]',els=>els.length),2);
  assert.equal(await page.$$eval('.batch-files input[type=checkbox]:checked',els=>els.length),1);
  assert.equal(await page.$$eval('.batch-files li[data-problem=true]',els=>els.length),1);
  if (onReady) await onReady();
  await page.click('.batch > .nuri-btn');
  const zipPath = join(folder,'photos.clean.zip');
  for (let i=0;i<80;i++) {
    if ((await readFile(zipPath).catch(()=>null))?.length) break;
    await wait(100);
  }
  const expected = archiveCopies([{name:'일괄-사진.clean.png',data:cleaned.cleanedData}]);
  assert.deepEqual(await readFile(zipPath),Buffer.from(expected));
  await page.click('.batch > .text-action');
  await page.waitForSelector('.file-zone');
  console.log('Batch mixed files & ZIP download verified:',expected.length,'bytes');
}
