import {inflateSync, zipSync, type Zippable} from 'fflate';
import {DOMParser, XMLSerializer, type Element} from '@xmldom/xmldom';
import type {PDFRef as PdfReference} from 'pdf-lib';
import {crc32} from './images.js';
import type { MetadataFieldFinding } from './types.js';

const mainParts = {
  docx:'word/document.xml', xlsx:'xl/workbook.xml', pptx:'ppt/presentation.xml', hwpx:'Contents/content.hpf',
};
export type DocumentFormat = keyof typeof mainParts | 'pdf';
const decoder = new TextDecoder('utf-8',{fatal:true});
const encoder = new TextEncoder();
function check(valid: unknown): asserts valid {
  if (!valid) throw new Error('손상되었거나 지원하지 않는 문서 구조입니다.');
}

function unpack(data: Uint8Array) {
  // Validate both ZIP headers and any data descriptor before inflating parts.
  const view = new DataView(data.buffer,data.byteOffset,data.byteLength);
  const u16 = (pos:number)=>view.getUint16(pos,true);
  const u32 = (pos:number)=>view.getUint32(pos,true);
  const eocd = data.length - 22;
  check(eocd>=0 && u32(eocd)===0x06054b50 && !u16(eocd+20) && !u32(eocd+4));
  const count = u16(eocd+10);
  const directory = u32(eocd+16);
  let at = directory, total = 0;
  check(count>0 && count<=4096 && u16(eocd+8)===count && directory+u32(eocd+12)===eocd);
  const parts: {name:string; crc:number; size:number; method:number; start:number; packedEnd:number; offset:number; end:number}[] = [];
  const names = new Set<string>();
  for(let i=0;i<count;i++) {
    check(at+46<=eocd && u32(at)===0x02014b50 && u16(at+34)===0);
    const flags=u16(at+8), method=u16(at+10), crc=u32(at+16), packedSize=u32(at+20);
    const size=u32(at+24), length=u16(at+28), offset=u32(at+42);
    const next=at+46+length+u16(at+30)+u16(at+32);
    check(next<=eocd && [0,8].includes(method) && !(flags & ~(method===8 ? 0x080e : 0x0808)));
    const name=decoder.decode(data.subarray(at+46,at+46+length));
    const key=name.toLowerCase();
    total+=size;
    check(total<=64*1024*1024 && size<=32*1024*1024);
    check(name && !names.has(key) && !name.startsWith('/') && !/[\\:\0]/.test(name));
    check(!key.split('/').some(p=>['..','.','__proto__','constructor','prototype'].includes(p)));
    check(!/(^|\/)(_xmlsignatures|signatures|vbaproject\.bin|encryptedpackage|encryptioninfo)(\/|$)/.test(key));
    check(!/(^|\/)meta-inf\/(signatures|encryption)\.xml$/.test(key));
    check(offset+30+length<=directory && u32(offset)===0x04034b50 && u16(offset+26)===length);
    check(u16(offset+6)===flags && u16(offset+8)===method);
    check(data.subarray(at+46,at+46+length).every((byte,index)=>byte===data[offset+30+index]));
    const start=offset+30+length+u16(offset+28);
    const packedEnd=start+packedSize;
    check(packedEnd<=directory && (method===0 ? packedSize===size : packedSize>0));
    const hasDescriptor=Boolean(flags&8);
    const matches=(pos:number, value:number)=>u32(pos)===value || (hasDescriptor && u32(pos)===0);
    check(matches(offset+14,crc) && matches(offset+18,packedSize) && matches(offset+22,size));
    let end=packedEnd;
    if(hasDescriptor) {
      const matchesDescriptor=(pos:number)=>pos+12<=directory &&
        u32(pos)===crc && u32(pos+4)===packedSize && u32(pos+8)===size;
      // A descriptor may omit the signature. Its CRC can also equal that signature.
      if(packedEnd+16<=directory && u32(packedEnd)===0x08074b50 && matchesDescriptor(packedEnd+4)) end+=16;
      else {
        check(matchesDescriptor(packedEnd));
        end+=12;
      }
    }
    parts.push({name,crc,size,method,start,packedEnd,offset,end});
    names.add(key);
    at=next;
  }
  check(at===eocd);
  let end=0;
  for(const part of [...parts].sort((a,b)=>a.offset-b.offset)) {
    check(part.offset===end);
    end=part.end;
  }
  check(end===directory);
  const files:Record<string,Uint8Array>=Object.create(null);
  for(const {name,crc,size,method,start,packedEnd} of parts) {
    const packed=data.subarray(start,packedEnd);
    // One extra byte lets us detect output longer than the declared size without unbounded inflation.
    const bytes=method===0 ? new Uint8Array(packed) : inflateSync(packed,{out:new Uint8Array(size+1)});
    check(bytes.length===size && crc32(bytes)===crc);
    files[name]=bytes;
  }
  return files;
}

function parseXml(bytes:Uint8Array) {
  check(bytes.length<=2*1024*1024);
  const text=decoder.decode(bytes);
  const declaration=/^<\?xml\s+[^?]*\?>/.exec(text)?.[0];
  const encoding=declaration && /\bencoding\s*=\s*(['"])([^'"]+)\1/.exec(declaration)?.[2];
  check(!/<!DOCTYPE|<!ENTITY/i.test(text) && (!encoding || encoding.toLowerCase()==='utf-8'));
  const doc=new DOMParser({onError:()=>{throw new Error('Invalid XML');}}).parseFromString(text,'application/xml');
  check(doc.documentElement);
  return doc;
}

function finding(key:string,label:string,category:MetadataFieldFinding['category']):MetadataFieldFinding {
  return {key,label,category,severity:'medium',valuePreview:''};
}
const opc = 'http://schemas.openxmlformats.org/package/2006/';
const coreProperties = opc+'metadata/core-properties';
const extendedProperties = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties',
  'http://purl.oclc.org/ooxml/officeDocument/extendedProperties',
]);
const dc = 'http://purl.org/dc/elements/1.1/';
const dcTerms = 'http://purl.org/dc/terms/';
const hwpxPackage = new Set(['http://www.idpf.org/2007/opf/','http://www.idpf.org/2007/opf']);
const hwpxManifest = 'urn:oasis:names:tc:opendocument:xmlns:manifest:1.0';
const officeMediaTypes = {
  docx:'wordprocessingml.document.main+xml',
  xlsx:'spreadsheetml.sheet.main+xml',
  pptx:'presentationml.presentation.main+xml',
};
const officeFields = new Map<string,MetadataFieldFinding>([
  [dc+' creator',finding('creator','작성자','author')],
  [coreProperties+' lastModifiedBy',finding('lastmodifiedby','마지막 편집자','author')],
  [coreProperties+' lastPrinted',finding('lastprinted','인쇄일','timestamp')],
  [dcTerms+' created',finding('created','작성일','timestamp')],
  [dcTerms+' modified',finding('modified','수정일','timestamp')],
]);
const hwpxFields = new Map<string,MetadataFieldFinding>([
  ['creator',finding('creator','작성자','author')],
  ['lastsaveby',finding('lastsaveby','마지막 저장자','author')],
  ['createddate',finding('createddate','작성일','timestamp')],
  ['modifieddate',finding('modifieddate','수정일','timestamp')],
  ['date',finding('date','날짜','timestamp')],
]);

function childElements(el:Element): Element[] {
  return Array.from(el.childNodes).filter((node):node is Element=>node.nodeType===1);
}

function validateOffice(files:Record<string,Uint8Array>,format:keyof typeof officeMediaTypes) {
  check(files['[Content_Types].xml'] && files['_rels/.rels']);
  const types=parseXml(files['[Content_Types].xml']).documentElement!;
  const relationships=parseXml(files['_rels/.rels']).documentElement!;
  check(types.namespaceURI===opc+'content-types' && types.localName==='Types');
  check(relationships.namespaceURI===opc+'relationships' && relationships.localName==='Relationships');
  const entries=childElements(types).filter(el=>el.namespaceURI===types.namespaceURI && ['Default','Override'].includes(el.localName!));
  check(!entries.some(el=>/macroEnabled|digital-signature/i.test(el.getAttribute('ContentType')??'')));
  const mainType='application/vnd.openxmlformats-officedocument.'+officeMediaTypes[format];
  check(entries.some(el=>el.localName==='Override' && el.getAttribute('PartName')==='/'+mainParts[format] &&
    el.getAttribute('ContentType')===mainType));
  check(!childElements(relationships).some(el=>el.namespaceURI===relationships.namespaceURI &&
    el.localName==='Relationship' && /\/digital-signature\//i.test(el.getAttribute('Type')??'')));
}

export function officeDocument(bytes:Uint8Array, format:keyof typeof mainParts) {
  const files = unpack(bytes);
  check(files[mainParts[format]]?.length);
  const hwpx = format==='hwpx';
  if(hwpx) {
    check(files.mimetype && decoder.decode(files.mimetype)==='application/hwp+zip');
    check(files['Contents/header.xml']?.length && files['Contents/section0.xml']?.length);
    const manifest=Object.keys(files).find(path=>path.toLowerCase()==='meta-inf/manifest.xml');
    if(manifest) {
      const doc=parseXml(files[manifest]);
      check(!doc.getElementsByTagNameNS(hwpxManifest,'encryption-data').length);
    }
  } else {
    validateOffice(files,format);
  }
  const findings: MetadataFieldFinding[]=[];
  for(const path of hwpx ? [mainParts.hwpx] : ['docProps/core.xml','docProps/app.xml']) {
    if(!files[path]) continue;
    const doc=parseXml(files[path]);
    const root=doc.documentElement!;
    let parent=root;
    if(hwpx) {
      check(root.localName==='package' && hwpxPackage.has(root.namespaceURI??''));
      const metadata=childElements(root).filter(el=>el.namespaceURI===root.namespaceURI && el.localName==='metadata');
      check(metadata.length===1);
      [parent]=metadata;
    } else if(path==='docProps/core.xml') {
      check(root.localName==='coreProperties' && root.namespaceURI===coreProperties);
    } else {
      check(root.localName==='Properties' && extendedProperties.has(root.namespaceURI??''));
    }
    let changed=false;
    for(const el of childElements(parent)) {
      let field:MetadataFieldFinding|undefined;
      if(hwpx && el.namespaceURI===root.namespaceURI && el.localName==='meta') {
        field=hwpxFields.get(el.getAttribute('name')?.toLowerCase()??'');
      } else if(path==='docProps/core.xml') {
        field=officeFields.get(`${el.namespaceURI} ${el.localName}`);
      } else if(path==='docProps/app.xml' && el.namespaceURI===root.namespaceURI) {
        if(el.localName==='Company') field=finding('company','회사','author');
        if(el.localName==='Manager') field=finding('manager','관리자','author');
      }
      if(!field) continue;
      check(!childElements(el).length);
      if(!el.textContent?.trim()) continue;
      findings.push({...field});
      if(hwpx) {
        for(const node of Array.from(el.childNodes)) {
          if(node.nodeType===3 || node.nodeType===4) el.removeChild(node);
        }
      } else {
        parent.removeChild(el);
      }
      changed=true;
    }
    if(changed) files[path]=encoder.encode(new XMLSerializer().serializeToString(doc));
  }
  return {findings,save:async()=>{
    const contents:Zippable=Object.create(null);
    if(hwpx) contents.mimetype=[files.mimetype,{level:0}];
    for(const [name,data] of Object.entries(files)) {
      if(!hwpx || name!=='mimetype') contents[name]=data;
    }
    return zipSync(contents,{level:6,mtime:new Date(2000,0,1)});
  }};
}

export async function pdfDocument(bytes:Uint8Array) {
  const {PDFArray,PDFDocument,PDFName,PDFDict,PDFHexString,PDFRef,PDFStream,PDFString} = await import('pdf-lib');
  const doc=await PDFDocument.load(bytes,{updateMetadata:false,throwOnInvalidObject:true});
  check(doc.getPageCount()>0 && !doc.isEncrypted);
  const ctx=doc.context;
  const metadata=PDFName.of('Metadata');
  const typeName=PDFName.of('Type');
  const fieldType=PDFName.of('FT');
  const byteRange=PDFName.of('ByteRange');
  const filterName=PDFName.of('Filter');
  const signature=PDFName.of('Sig');
  const docTimeStamp=PDFName.of('DocTimeStamp');
  const crypt=PDFName.of('Crypt');
  const pending=ctx.enumerateIndirectObjects().map(([,obj])=>obj);
  const references=new Set<PdfReference>();
  for(const value of [ctx.trailerInfo.Root,ctx.trailerInfo.ID]) {
    if(value) pending.push(value);
  }
  while(pending.length) {
    const obj=pending.pop();
    if(obj instanceof PDFRef) references.add(obj);
    if(obj instanceof PDFArray) {
      for(let i=0;i<obj.size();i++) pending.push(obj.get(i));
    }
    const dict=obj instanceof PDFStream ? obj.dict : obj;
    if(!(dict instanceof PDFDict)) continue;
    const type=ctx.lookup(dict.get(typeName));
    check(!dict.has(byteRange) && ctx.lookup(dict.get(fieldType))!==signature && type!==signature && type!==docTimeStamp);
    if(obj instanceof PDFStream) {
      const filter=ctx.lookup(dict.get(filterName));
      check(filter!==crypt);
      if(filter instanceof PDFArray) {
        for(let i=0;i<filter.size();i++) check(ctx.lookup(filter.get(i))!==crypt);
      }
    }
    for(const [key,value] of dict.entries()) {
      if(dict!==doc.catalog || key!==metadata) pending.push(value);
    }
  }

  const findings:MetadataFieldFinding[]=[];
  const info=ctx.trailerInfo.Info;
  if(info) {
    const dict=ctx.lookup(info);
    check(info instanceof PDFRef && dict instanceof PDFDict);
    const keys=['Title','Author','Subject','Keywords','Creator','Producer','CreationDate','ModDate'];
    const fields=keys.filter(key=>dict.has(PDFName.of(key)));
    if(fields.length) {
      check(!references.has(info));
      for(const name of fields) {
        const key=PDFName.of(name);
        const value=dict.get(key);
        // An indirect value could retain a detached copy or be shared with page content.
        check(value instanceof PDFString || value instanceof PDFHexString);
        dict.delete(key);
      }
      if(!dict.entries().length) {
        ctx.delete(info);
        delete ctx.trailerInfo.Info;
      }
      findings.push({...finding('Info','PDF 문서 속성','author'),properties:fields});
    }
  }
  const xmp=doc.catalog.get(metadata);
  if(xmp) {
    const stream=ctx.lookup(xmp);
    check(xmp instanceof PDFRef && !references.has(xmp) && stream instanceof PDFStream);
    check(ctx.lookup(stream.dict.get(typeName))===metadata && ctx.lookup(stream.dict.get(PDFName.of('Subtype')))===PDFName.of('XML'));
    doc.catalog.delete(metadata);
    ctx.delete(xmp);
    findings.push(finding('XMP','XMP 메타데이터','other'));
  }
  return {findings,save:()=>doc.save({addDefaultPage:false,updateFieldAppearances:false})};
}
