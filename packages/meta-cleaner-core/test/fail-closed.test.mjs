import {test} from 'node:test';
import {jpeg} from './jpeg-fixture.mjs';
import assert from 'node:assert/strict';
import {inspectMetadata,cleanMetadata,createDemoSample} from '../dist/index.js';

const png = createDemoSample('cropped-thumb-png').data;
const simple = Buffer.from('UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoQABAAAgA0JaACdLoAA5gA/u8pR8TxdvIb/6MP/xpH/GkfDmAAAA==','base64');
const webp = Buffer.concat([simple.subarray(0,12), Buffer.from('VP8X\x0a\0\0\0\x04\0\0\0\x0f\0\0\x0f\0\0'),simple.subarray(12),Buffer.from('XMP \x03\0\0\0abc\0')]);
webp.writeUInt32LE(webp.length-8,4);

for (const [format,data,keys] of [['jpeg',jpeg,['COM']],['png',png,['tEXt','tEXt']],['webp',webp,['XMP']]]) {
  test(format+' preserves image bytes and removes only selected blocks', async () => {
    const original = new Uint8Array(data);
    const result = await cleanMetadata(data,'photo.bin');
    assert.equal(result.format,format);
    assert.deepEqual(result.removedFields.map(f=>f.key),keys);
    assert.deepEqual(new Uint8Array(data),original);
    assert.equal(result.reportAfter.findings.length,0);
    assert.equal(result.reportAfter.riskLevel,'unknown');
    assert.deepEqual((await cleanMetadata(result.cleanedData)).cleanedData,result.cleanedData);
    const output = Buffer.from(result.cleanedData);
    if (format==='webp') {
      assert.equal(output.readUInt32LE(4),output.length-8);
      assert.equal(output[20],0);
      assert.deepEqual(output.subarray(30),simple.subarray(12));
    } else if (format==='jpeg') {
      assert.deepEqual(output,Buffer.concat([jpeg.subarray(0,20),jpeg.subarray(38)]));
    } else {
      assert.equal(output.includes('Nuri Demo'),false);
      assert.deepEqual(output,Buffer.concat([png.subarray(0,33),png.subarray(95)]));
    }
  });
  test(format+' rejects truncated files and trailing bytes', async () => {
    for (const bad of [data.subarray(0,data.length-1), Buffer.concat([data,Buffer.from('hidden')])]) {
      await assert.rejects(inspectMetadata(bad));
      await assert.rejects(cleanMetadata(bad));
    }
  });
}

test('JPEG still export stops at the real end marker even with a thumbnail in EXIF',async()=>{
  const exif=Buffer.concat([Buffer.from('Exif\0\0'),jpeg]);
  const app=Buffer.from([0xff,0xe1,0,0]);
  app.writeUInt16BE(exif.length+2,2);
  const primary=Buffer.concat([jpeg.subarray(0,2),app,exif,jpeg.subarray(2)]);
  const expected=(await cleanMetadata(jpeg)).cleanedData;
  for (const tail of [Buffer.alloc(8),jpeg,Buffer.from('\0\0\0\x14ftypisomprivate')]) {
    const original=Buffer.concat([primary,tail]);
    await assert.rejects(cleanMetadata(original,'photo.jpg'));
    const result=await cleanMetadata(original,'사진.JPG',{extractJpegStill:true});
    assert.deepEqual(result.cleanedData,expected);
    assert.deepEqual(result.removedFields.map(f=>f.key),['EXIF','COM','JPEG_TRAILER']);
    assert.equal(result.cleanedFileName,'사진.clean.jpg');
    assert.equal(result.reportAfter.findings.length,0);
    assert.deepEqual(original,Buffer.concat([primary,tail]));
  }
});

test('still export keeps rejecting truncated JPEGs and unrelated file trailers',async()=>{
  for(const input of [jpeg.subarray(0,-2), Buffer.from([255,216,255,217,0]),
    Buffer.concat([png,Buffer.alloc(1)]), Buffer.concat([webp,Buffer.alloc(1)])]) {
    await assert.rejects(cleanMetadata(input,'photo.jpg',{extractJpegStill:true}));
  }
});

test('unsupported documents, invalid PNG CRC and empty JPEG do not pass', async () => {
  const bad = png.slice();
  bad[45] ^= 1;
  for (const bytes of [bad,Buffer.from('%PDF-1.7'),Buffer.from([255,216,255,217]),new Uint8Array()]) {
    await assert.rejects(inspectMetadata(bytes,'data.jpg'));
    await assert.rejects(cleanMetadata(bytes,'data.jpg'));
  }
  assert.throws(()=>createDemoSample('gps-photo-jpeg'));
});

test('EXIF and inter-scan comments are removed without disclosing their contents',async()=>{
  // Little-endian TIFF with a single Artist field, followed by a JPEG comment before EOI.
  const exif=Buffer.from('45786966000049492a000800000001003b010200090000001a000000000000004e75726944656d6f00','hex');
  const app=Buffer.concat([Buffer.from([255,225,0,exif.length+2]),exif]);
  const comment=Buffer.from([255,254,0,4,65,66]);
  const input=Buffer.concat([jpeg.subarray(0,2),app,jpeg.subarray(2,-2),comment,jpeg.subarray(-2)]);
  const result=await cleanMetadata(input);
  assert.deepEqual(result.removedFields.map(f=>f.key),['EXIF','COM','COM']);
  assert.equal(JSON.stringify(result.reportBefore).includes('NuriDemo'),false);
  assert.deepEqual(result.cleanedData,(await cleanMetadata(jpeg)).cleanedData);
});

test('WebP must not silently accept inconsistent extended flags or animation',async()=>{
  for(const flags of [0,6]) {
    const input=Buffer.from(webp);
    input[20]=flags;
    await assert.rejects(cleanMetadata(input));
  }
});
