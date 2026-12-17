import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument,PDFName,PDFString} from 'pdf-lib';
import {zipSync,unzipSync,strToU8,strFromU8} from 'fflate';
import {cleanMetadata,createDocumentSample,inspectMetadata} from '../dist/index.js';

test('PDF document and XMP attributes removed, page retained',async()=>{
  const sample=await createDocumentSample();
  const pdf=await PDFDocument.load(sample.data,{updateMetadata:false});
  const xmp=pdf.context.stream('<xmp>example-private</xmp>',{Type:'Metadata',Subtype:'XML'});
  pdf.catalog.set(PDFName.of('Metadata'),pdf.context.register(xmp));
  const result=await cleanMetadata(await pdf.save(),'file.pdf');
  assert.deepEqual(result.removedFields.map(f=>f.key),['Info','XMP']);
  assert.deepEqual(result.removedFields[0].properties,['Title','Author']);
  assert.doesNotMatch(JSON.stringify(result.removedFields),/Nuri Sample|Example report/);
  const copy=await PDFDocument.load(result.cleanedData,{updateMetadata:false});
  assert.equal(copy.getAuthor(),undefined);
  assert.equal(copy.getPageCount(),1);
  assert.equal(copy.getPage(0).getWidth(),480);
  assert.equal(copy.catalog.has(PDFName.of('Metadata')),false);
  assert.equal(Buffer.from(result.cleanedData).includes('example-private'),false);
});
test('reject signed PDF',async()=>{
  const sample=await createDocumentSample();
  const pdf=await PDFDocument.load(sample.data);
  pdf.context.register(pdf.context.obj({Type:'Sig',ByteRange:[0,5]}));
  await assert.rejects(cleanMetadata(await pdf.save(),'signed.pdf'));
});
test('PDF preserves custom Info, private metadata keys and page-level XMP',async()=>{
  const sample=await createDocumentSample();
  const pdf=await PDFDocument.load(sample.data,{updateMetadata:false});
  const context=pdf.context;
  const info=context.lookup(context.trailerInfo.Info);
  info.set(PDFName.of('Workflow'),PDFString.of('routing information'));
  info.set(PDFName.of('Trapped'),PDFName.of('True'));
  const page=pdf.getPage(0).node;
  page.set(PDFName.of('Metadata'),context.register(context.stream('page private XML',{Type:'Metadata',Subtype:'XML'})));
  page.set(PDFName.of('Private'),context.obj({Metadata:PDFString.of('unrelated data')}));
  const result=await cleanMetadata(await pdf.save(),'sample.pdf');
  assert.deepEqual(result.removedFields.map(f=>f.key),['Info']);
  const output=await PDFDocument.load(result.cleanedData,{updateMetadata:false});
  const outputInfo=output.context.lookup(output.context.trailerInfo.Info);
  assert.equal(output.getTitle(),undefined);
  assert.equal(outputInfo.get(PDFName.of('Workflow')).decodeText(),'routing information');
  assert.equal(outputInfo.get(PDFName.of('Trapped')),PDFName.of('True'));
  const outputPage=output.getPage(0).node;
  const pageMetadata=output.context.lookup(outputPage.get(PDFName.of('Metadata')));
  assert.equal(strFromU8(pageMetadata.getContents()),'page private XML');
  assert.equal(outputPage.get(PDFName.of('Private')).get(PDFName.of('Metadata')).decodeText(),'unrelated data');
});
test('reject shared PDF property references before rewriting',async()=>{
  const sample=await createDocumentSample();
  for(const target of ['Info','Metadata','IndirectAuthor']) {
    const pdf=await PDFDocument.load(sample.data,{updateMetadata:false});
    const ctx=pdf.context;
    if(target==='IndirectAuthor') {
      ctx.lookup(ctx.trailerInfo.Info).set(PDFName.of('Author'),ctx.register(PDFString.of('detached author')));
    } else {
      let ref=ctx.trailerInfo.Info;
      if(target==='Metadata') {
        ref=ctx.register(ctx.stream('<xmp/>',{Type:'Metadata',Subtype:'XML'}));
        pdf.catalog.set(PDFName.of('Metadata'),ref);
      }
      pdf.getPage(0).node.set(PDFName.of('Private'),ctx.obj([{KeptReference:ref}]));
    }
    await assert.rejects(cleanMetadata(await pdf.save(),'shared.pdf'),undefined,target);
  }
});
test('reject signatures within direct PDF arrays and dictionaries and explicit stream encryption',async()=>{
  const sample=await createDocumentSample();
  for(const mode of ['timestamp','indirect-field-type','crypt-filter','encryption-trailer']) {
    const pdf=await PDFDocument.load(sample.data,{updateMetadata:false});
    const ctx=pdf.context;
    if(mode==='timestamp') pdf.catalog.set(PDFName.of('Perms'),ctx.obj({DocMDP:[{Type:'DocTimeStamp'}]}));
    if(mode==='indirect-field-type') pdf.catalog.set(PDFName.of('Private'),ctx.obj([{FT:ctx.register(PDFName.of('Sig'))}]));
    if(mode==='crypt-filter') ctx.register(ctx.stream('opaque data',{Filter:['Crypt']}));
    if(mode==='encryption-trailer') ctx.trailerInfo.Encrypt=ctx.register(ctx.obj({Filter:'Standard'}));
    await assert.rejects(cleanMetadata(await pdf.save(),'protected.pdf'),undefined,mode);
  }
});

const opc='http://schemas.openxmlformats.org/package/2006/';
const coreNs=opc+'metadata/core-properties';
const appNs='http://schemas.openxmlformats.org/officeDocument/2006/extended-properties';
const dc='http://purl.org/dc/elements/1.1/';
const opf='http://www.idpf.org/2007/opf/';
const manifestNs='urn:oasis:names:tc:opendocument:xmlns:manifest:1.0';
const officeFormats=[
  ['docx','word/document.xml','wordprocessingml.document.main+xml'],
  ['xlsx','xl/workbook.xml','spreadsheetml.sheet.main+xml'],
  ['pptx','ppt/presentation.xml','presentationml.presentation.main+xml'],
];
function office(part='word/document.xml',type=officeFormats[0][2]) {
  return {
    '[Content_Types].xml':strToU8('<Types xmlns="'+opc+'content-types"><Override PartName="/'+part+'" ContentType="application/vnd.openxmlformats-officedocument.'+type+'"/></Types>'),
    '_rels/.rels':strToU8('<Relationships xmlns="'+opc+'relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="'+part+'"/></Relationships>'),
    [part]:strToU8('<body>original</body>'),
    'docProps/core.xml':strToU8('<cp:coreProperties xmlns:cp="'+coreNs+'" xmlns:dc="'+dc+'"><dc:creator>Alice</dc:creator><cp:lastModifiedBy>Bob</cp:lastModifiedBy><dc:title>title</dc:title></cp:coreProperties>'),
    'docProps/app.xml':strToU8('<Properties xmlns="'+appNs+'"><Company>Example</Company></Properties>'),
  };
}
for(const [ext,part,type] of officeFormats) {
  test(ext+' metadata removed, main XML retained',async()=>{
    const files=office(part,type), data=zipSync(files);
    const result=await cleanMetadata(data,'sample.'+ext);
    const output=unzipSync(result.cleanedData);
    assert.equal(result.removedFields.length,3);
    assert.deepEqual(output[part],files[part]);
    assert.match(strFromU8(output['docProps/core.xml']),/>title</);
    assert.doesNotMatch(strFromU8(output['docProps/core.xml']),/Alice|Bob/);
    assert.doesNotMatch(strFromU8(output['docProps/app.xml']),/Example/);
    assert.equal(result.reportAfter.findings.length,0);
    assert.equal((await inspectMetadata(data,'sample.'+ext)).findings.length,3);
  });
}
test('Office cleans only standard property names and preserves sibling extension markup',async()=>{
  const files=office();
  files['docProps/core.xml']=strToU8('<?xml version="1.0" encoding="UTF-8"?><coreProperties xmlns="'+coreNs+'" xmlns:d="'+dc+'" xmlns:t="http://purl.org/dc/terms/" xmlns:e="urn:extension"><e:creator encoding="base64">extension</e:creator><d:creator>private creator</d:creator><t:created>2024-01-01T00:00:00Z</t:created><e:container><d:creator>nested creator</d:creator></e:container></coreProperties>');
  files['docProps/app.xml']=strToU8('<a:Properties xmlns:a="http://purl.oclc.org/ooxml/officeDocument/extendedProperties" xmlns:e="urn:extension"><e:Company>extension company</e:Company><a:Company>private company</a:Company><a:Application>application</a:Application></a:Properties>');
  const result=await cleanMetadata(zipSync(files),'sample.docx');
  const output=unzipSync(result.cleanedData);
  assert.deepEqual(result.removedFields.map(f=>f.key),['creator','created','company']);
  const core=strFromU8(output['docProps/core.xml']);
  const app=strFromU8(output['docProps/app.xml']);
  assert.match(core,/<e:creator encoding="base64">extension<\/e:creator>/);
  assert.match(core,/<e:container><d:creator>nested creator<\/d:creator><\/e:container>/);
  assert.doesNotMatch(core,/private creator|2024-01-01/);
  assert.match(app,/<e:Company>extension company<\/e:Company>/);
  assert.match(app,/<a:Application>application<\/a:Application>/);
  assert.doesNotMatch(app,/private company/);
});

function hwpx() {
  return {
    mimetype:[strToU8('application/hwp+zip'),{level:0}],
    'Contents/content.hpf':strToU8('<opf:package xmlns:opf="'+opf+'" xmlns:e="urn:extension"><opf:metadata><opf:title>제목</opf:title><opf:meta name="creator" content="text">작성자 예시<!--retained--></opf:meta><opf:meta name="lastsaveby"><![CDATA[마지막 편집자]]></opf:meta><e:meta name="creator">extension</e:meta></opf:metadata><opf:manifest><opf:meta name="creator">manifest data</opf:meta></opf:manifest><opf:spine/></opf:package>'),
    'Contents/header.xml':strToU8('<hh:head xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:e="urn:extension"><e:styles><e:meta name="creator">style data</e:meta></e:styles></hh:head>'),
    'Contents/section0.xml':strToU8('<section>원문</section>'),
  };
}
test('HWPX preserves stored mimetype, title, header and section body',async()=>{
  const files=hwpx();
  const result=await cleanMetadata(zipSync(files),'report.hwpx');
  assert.equal(result.removedFields.length,2);
  const output=unzipSync(result.cleanedData);
  assert.deepEqual(output['Contents/section0.xml'],files['Contents/section0.xml']);
  assert.deepEqual(output['Contents/header.xml'],files['Contents/header.xml']);
  const content=strFromU8(output['Contents/content.hpf']);
  assert.doesNotMatch(content,/작성자 예시|마지막 편집자/);
  assert.match(content,/<opf:title>제목<\/opf:title>/);
  assert.match(content,/<opf:meta name="creator" content="text"><!--retained--><\/opf:meta>/);
  assert.match(content,/<e:meta name="creator">extension<\/e:meta>/);
  assert.match(content,/<opf:meta name="creator">manifest data<\/opf:meta>/);
  assert.equal(result.cleanedData[8],0);
  assert.equal(Object.keys(output)[0],'mimetype');
});
test('damaged archives, wrong format, XML entity declarations and signed files refused',async()=>{
  const parts=office('word/document.xml');
  await assert.rejects(cleanMetadata(zipSync(parts),'input.xlsx'));
  await assert.rejects(cleanMetadata(zipSync(parts).slice(0,-3),'input.docx'));
  for(const extra of [{'_xmlsignatures/sig1.xml':strToU8('<sig/>')},{'docProps/core.xml':strToU8('<!DOCTYPE x><x/>')}]) {
    await assert.rejects(cleanMetadata(zipSync({...parts,...extra}),'input.docx'));
  }
});
test('Office rejects malformed property and relationship XML and decoded signature markers',async()=>{
  const files=office();
  const relationships=strFromU8(files['_rels/.rels']);
  const types=strFromU8(files['[Content_Types].xml']);
  const core=strFromU8(files['docProps/core.xml']);
  const malformedParts=[
    ['_rels/.rels',relationships.replace('</Relationships>','')],
    ['[Content_Types].xml',types.replace('</Types>','<broken></Types>')],
    ['docProps/core.xml',core.replace('>Alice<','><dc:title/> <')],
    ['_rels/.rels',relationships.replace('</Relationships>',
      '<Relationship Id="signature" Type="'+opc+'relationships/digital-&#115;ignature/origin" Target="alternate/origin.sigs"/></Relationships>')],
    ['[Content_Types].xml',types.replace('</Types>',
      '<Override PartName="/alternate/sig.xml" ContentType="application/vnd.openxmlformats-package.digital-&#115;ignature-xmlsignature+xml"/></Types>')],
  ];
  for(const [part,text] of malformedParts) {
    await assert.rejects(cleanMetadata(zipSync({...files,[part]:strToU8(text)}),'sample.docx'),undefined,part);
  }
});
test('HWPX rejects protected packages and leaves ordinary manifest bytes intact',async()=>{
  const files=hwpx();
  const manifest='<m:manifest xmlns:m="'+manifestNs+'"><m:file-entry m:full-path="Contents/section0.xml"/></m:manifest>';
  files['META-INF/manifest.xml']=strToU8(manifest);
  const cleaned=await cleanMetadata(zipSync(files),'sample.hwpx');
  assert.deepEqual(unzipSync(cleaned.cleanedData)['META-INF/manifest.xml'],files['META-INF/manifest.xml']);
  await assert.rejects(cleanMetadata(zipSync({
    ...files,'META-INF/manifest.xml':strToU8(manifest.replace('/></m:manifest>','><m:encryption-data/></m:file-entry></m:manifest>')),
  }),'sample.hwpx'));
  await assert.rejects(cleanMetadata(zipSync({...files,'META-INF/signatures.xml':strToU8('<Signature/>')}),'sample.hwpx'));
});

function zipDirectory(data) {
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
  const eocd=data.length-22;
  const entries=[];
  let pos=view.getUint32(eocd+16,true);
  for(let i=0;i<view.getUint16(eocd+10,true);i++) {
    const nameLength=view.getUint16(pos+28,true);
    entries.push({
      name:strFromU8(data.subarray(pos+46,pos+46+nameLength)),
      central:pos,
      local:view.getUint32(pos+42,true),
    });
    pos+=46+nameLength+view.getUint16(pos+30,true)+view.getUint16(pos+32,true);
  }
  return {view,eocd,entries};
}

function withZipDescriptor(data,withSignature) {
  const archive=zipDirectory(data);
  const first=archive.entries[0];
  const view=archive.view;
  const packedSize=view.getUint32(first.local+18,true);
  const end=first.local+30+view.getUint16(first.local+26,true)+view.getUint16(first.local+28,true)+packedSize;
  const descriptorLength=withSignature ? 16 : 12;
  const withDescriptor=new Uint8Array(data.length+descriptorLength);
  withDescriptor.set(data.subarray(0,end));
  withDescriptor.set(data.subarray(end),end+descriptorLength);
  const output=new DataView(withDescriptor.buffer);
  if(withSignature) output.setUint32(end,0x08074b50,true);
  const values=end+(withSignature ? 4 : 0);
  withDescriptor.set(data.subarray(first.local+14,first.local+26),values);
  withDescriptor.fill(0,first.local+14,first.local+26);
  output.setUint16(first.local+6,view.getUint16(first.local+6,true)|8,true);
  output.setUint16(first.central+descriptorLength+8,view.getUint16(first.central+8,true)|8,true);
  output.setUint32(archive.eocd+descriptorLength+16,first.central+descriptorLength,true);
  for(const entry of archive.entries.slice(1)) output.setUint32(entry.central+descriptorLength+42,entry.local+descriptorLength,true);
  return {withDescriptor,output,values};
}

test('ZIP accepts valid data descriptors and rejects an inconsistent descriptor',async()=>{
  const files=office();
  for(const signature of [false,true]) {
    const {withDescriptor,output,values}=withZipDescriptor(zipSync(files),signature);
    const cleaned=await cleanMetadata(withDescriptor,'sample.docx');
    assert.deepEqual(unzipSync(cleaned.cleanedData)['word/document.xml'],files['word/document.xml']);
    output.setUint32(values+8,1,true);
    await assert.rejects(cleanMetadata(withDescriptor,'sample.docx'));
  }
});
test('ZIP rejects a local header mismatch and inflated data longer than its declared size',async()=>{
  const files=office();
  const part='word/document.xml';
  const mismatch=zipSync(files);
  const left=zipDirectory(mismatch);
  const local=left.entries.find(entry=>entry.name===part).local;
  left.view.setUint32(local+22,0,true);
  await assert.rejects(cleanMetadata(mismatch,'sample.docx'));

  const longer=zipSync({...files,[part]:strToU8(strFromU8(files[part])+'extra bytes')});
  const short=zipDirectory(zipSync(files));
  const expected=short.entries.find(entry=>entry.name===part);
  const actual=zipDirectory(longer);
  const entry=actual.entries.find(entry=>entry.name===part);
  // Make both headers describe a valid prefix of the actual inflated data.
  const prefixCrc=short.view.getUint32(expected.central+16,true);
  actual.view.setUint32(entry.central+16,prefixCrc,true);
  actual.view.setUint32(entry.local+14,prefixCrc,true);
  actual.view.setUint32(entry.central+24,files[part].length,true);
  actual.view.setUint32(entry.local+22,files[part].length,true);
  await assert.rejects(cleanMetadata(longer,'sample.docx'));
});
