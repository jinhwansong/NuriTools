import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {jpeg} from '../../../packages/meta-cleaner-core/test/jpeg-fixture.mjs';

export async function checkJpegCopy(page, folder) {
  const source=join(folder,'테스트.JPG');
  const copy=join(folder,'테스트.clean.jpg');
  const pick=async data=>{
    await writeFile(source,data);
    await (await page.waitForSelector('.file-work input[type=file]')).uploadFile(source);
  };
  await pick(jpeg.subarray(0,-2));
  const alert=await page.waitForSelector('.file-work [role=alert]');
  assert.match(await alert.evaluate(el=>el.textContent),/JPG를 끝까지/);
  // Same path, now with a complete primary JPEG and a second image after EOI.
  const pair=Buffer.concat([jpeg,jpeg]);
  await pick(pair);
  const save=await page.waitForSelector('.photo-result .nuri-btn');
  assert.match(await save.evaluate(el=>el.textContent),/정지 사진만 저장/);
  await save.click();
  for(let i=0;i<80;i++) {
    if((await readFile(copy).catch(()=>null))?.length) break;
    await wait(100);
  }
  assert.deepEqual(await readFile(source),pair);
  assert.deepEqual(await readFile(copy),Buffer.concat([jpeg.subarray(0,20),jpeg.subarray(38)]));
  await page.click('.photo-result .text-action');
  console.log('JPG retry, still-only save, unmodified source and exact image bytes verified.');
}
