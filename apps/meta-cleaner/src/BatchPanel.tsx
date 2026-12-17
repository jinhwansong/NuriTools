import React,{useEffect,useRef,useState} from 'react';
import type {MetadataCleanOutput} from '@nuritools/meta-cleaner-core';
import {BrowserPlatformAdapter} from '@nuritools/core-sdk/browser';
import {Icon} from '@nuritools/ui';

export type FileError='failed'|'unreadable'|'notPhoto'|'invalidJpeg'|'invalidHeic'|'legacyDoc'|'unsupported'|'limit'|'offlineChunk';
type Row={error:FileError}|{copy?:MetadataCleanOutput;selected:boolean;thumbUrl?:string};
type Props={files:File[];doc:boolean;en:boolean;errors:Record<FileError,string>;reset:()=>void};
const browser=new BrowserPlatformAdapter();
const pdfPropertyNames:Record<string,string>={
  Title:'제목',Author:'작성자',Subject:'주제',Keywords:'키워드',Creator:'작성 프로그램',
  Producer:'PDF 변환 프로그램',CreationDate:'작성일',ModDate:'수정일',
};
const exifPropertyNamesKo:Record<string,string>={
  GPS:'위치(GPS)',Make:'제조사',Model:'카메라 모델',DateTime:'촬영 일시',
  Software:'편집 프로그램',Orientation:'회전 방향',Thumbnail:'미리보기 이미지',
};
const exifPropertyNamesEn:Record<string,string>={
  GPS:'Location (GPS)',Make:'Camera make',Model:'Camera model',DateTime:'Date taken',
  Software:'Software',Orientation:'Orientation',Thumbnail:'Thumbnail',
};
const officeFieldNamesEn:Record<string,string>={
  creator:'Author',lastmodifiedby:'Last modified by',lastprinted:'Last printed',
  created:'Created',modified:'Modified',company:'Company',manager:'Manager',
  lastsaveby:'Last saved by',createddate:'Created date',modifieddate:'Modified date',date:'Date',
};
function blockLabel(key:string,fallbackLabel:string,en:boolean,isPdf:boolean):string {
  if (key==='EXIF' || key==='eXIf') return en?'Photo & location info (EXIF)':'촬영·위치 정보 (EXIF)';
  if (key==='COM') return en?'Image comment (COM)':'이미지 주석 (COM)';
  if (key==='tEXt' || key==='iTXt' || key==='zTXt') return en?`Text note (${key})`:`텍스트 메모 (${key})`;
  if (key==='tIME') return en?'Modified time (tIME)':'수정 시각 (tIME)';
  if (key==='XMP') {
    const base=en?'Edit metadata (XMP)':'편집·메타 정보 (XMP)';
    return isPdf?'PDF · '+base:base;
  }
  if (key==='HEIC_CONVERT') return en?'Converted HEIC to clean JPG copy':'HEIC → 깨끗한 JPG 사본 변환';
  if (key==='JPEG_TRAILER') return en?'Extra data after photo':'사진 뒤의 추가 데이터';
  if (/^APP(?:[0-9]|1[0-5])$/.test(key)) return en?`Extra block (${key})`:`부가 정보 (${key})`;
  if (en) return officeFieldNamesEn[key]??key;
  return fallbackLabel;
}
export function fieldNames(copy:MetadataCleanOutput,en:boolean) {
  const isPdf=copy.format==='pdf';
  const labels=copy.removedFields.map(f=>{
    if (f.properties?.length) {
      if (f.key==='Info' || isPdf) {
        return 'PDF · '+f.properties.map(key=>en?key:pdfPropertyNames[key]??key).join(', ');
      }
      const propMap=en?exifPropertyNamesEn:exifPropertyNamesKo;
      const details=f.properties.map(key=>propMap[key]??key).join(', ');
      return `${blockLabel(f.key,f.label,en,false)} · ${details}`;
    }
    return blockLabel(f.key,f.label,en,isPdf);
  });
  const counts=new Map<string,number>();
  for (const label of labels) counts.set(label,(counts.get(label)??0)+1);
  return Array.from(counts,([label,count])=>count>1?`${label} ×${count}`:label).join(', ');
}
function stillOnly(copy:MetadataCleanOutput) {
  return copy.removedFields.some(f=>f.key==='JPEG_TRAILER');
}
function isHeicConverted(copy:MetadataCleanOutput) {
  return copy.removedFields.some(f=>f.key==='HEIC_CONVERT');
}
function previewMime(format:MetadataCleanOutput['format']) {
  return format==='jpeg'?'image/jpeg':format==='webp'?'image/webp':'image/png';
}

export function BatchPanel({files,doc,en,errors,reset}:Props) {
  const [rows,setRows]=useState<Row[]>([]);
  const [saveState,setSaveState]=useState<'idle'|'packing'|'saved'|'failed'|'limit'|'offline'>('idle');
  const [brokenThumbs,setBrokenThumbs]=useState<Record<number,true>>({});
  const running=useRef<Worker|null>(null);
  const thumbUrlsRef=useRef<string[]>([]);
  const selection=rows.flatMap(row=>'copy' in row && row.copy && row.selected?[row.copy]:[]);
  const ready=rows.filter(row=>'copy' in row && row.copy).length;
  const failed=rows.filter(row=>'error' in row).length;
  const done=rows.length===files.length;
  const packing=saveState==='packing';
  const allSelected=ready>0 && selection.length===ready;

  useEffect(()=>{
    let stopped=false;
    let index=0;
    setRows([]);
    setBrokenThumbs({});
    setSaveState('idle');
    function next() {
      if (stopped || index===files.length) return;
      try {
        const worker=running.current??new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
        running.current=worker;
        worker.onmessage=({data})=>{
          if(stopped || worker!==running.current) return;
          const result:MetadataCleanOutput|undefined=data.result;
          let thumbUrl:string|undefined;
          if (!doc && result) {
            thumbUrl=URL.createObjectURL(new Blob([new Uint8Array(result.cleanedData)],{type:previewMime(result.format)}));
            thumbUrlsRef.current.push(thumbUrl);
          }
          const row:Row=result ? {
            copy:result.removedFields.length?result:undefined,
            selected:result.removedFields.length>0 && !stillOnly(result),
            thumbUrl,
          } : {error:data.error??'failed'};
          setRows(previous=>[...previous,row]);
          index++;
          next();
        };
        worker.onerror=worker.onmessageerror=()=>{
          if (stopped || worker!==running.current) return;
          worker.terminate();
          running.current=null;
          setRows(previous=>[...previous,{error:'failed'}]);
          index++;
          next();
        };
        worker.postMessage({file:files[index],document:doc});
      } catch {
        setRows(previous=>[...previous,...files.slice(index).map(()=>({error:'failed' as const}))]);
      }
    }
    next();
    return ()=>{
      stopped=true;
      running.current?.terminate();
      running.current=null;
      for (const url of thumbUrlsRef.current) URL.revokeObjectURL(url);
      thumbUrlsRef.current=[];
    };
  },[files,doc]);

  async function download(name:string,data:Uint8Array) {
    try {
      await browser.exportFile(name,data);
      setSaveState('saved');
    } catch { setSaveState('failed'); }
  }
  function pack() {
    if(!done || !selection.length || packing) return;
    setSaveState('packing');
    try {
      const worker=running.current??new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
      running.current=worker;
      worker.onmessage=({data})=>{
        if(worker!==running.current) return;
        if(!data.archive) {
          setSaveState(data.error==='archiveLimit'?'limit':data.error==='offlineChunk'?'offline':'failed');
        }
        else void download(doc?'documents.clean.zip':'photos.clean.zip',data.archive);
      };
      worker.onerror=worker.onmessageerror=()=>{
        if(worker!==running.current) return;
        worker.terminate();
        running.current=null;
        setSaveState('failed');
      };
      worker.postMessage({copies:selection.map(copy=>({name:copy.cleanedFileName,data:copy.cleanedData}))});
    } catch { setSaveState('failed'); }
  }

  return <div className="batch">
    <div className="batch-summary">
      <div role="status">
        <strong>{done?(en?'Review copies':'사본 확인'):(en?'Checking files':'파일 검사 중')} · {rows.length}/{files.length}</strong>
        <p>{en?'Ready':'저장 가능'} {ready} ({en?'ZIP selected':'ZIP 선택'} {selection.length}) · {en?'Unchanged':'변경 없음'} {rows.length-ready-failed} · {en?'Failed':'오류'} {failed}</p>
      </div>
      {done && ready>1 && <button type="button" className="chip-btn batch-toggle" disabled={packing}
        onClick={()=>{
          const nextSelected=!allSelected;
          setRows(old=>old.map(r=>'copy' in r && r.copy ? {...r,selected:nextSelected} : r));
          setSaveState('idle');
        }}>
        {allSelected?(en?'Deselect all':'선택 해제'):(en?'Select all':'모두 선택')}
      </button>}
    </div>
    {!done && <progress value={rows.length} max={files.length} aria-label={en?'Files checked':'검사한 파일 수'}/>}
    <ul className="batch-files">
      {files.map((file,index)=>{
        const row=rows[index];
        const error=row && 'error' in row?row.error:undefined;
        const copy=row && 'copy' in row?row.copy:undefined;
        const still=copy && stillOnly(copy);
        const heic=copy && isHeicConverted(copy);
        const oriented=copy && !heic && copy.orientationPreserved===true;
        const thumb=!doc && row && !error && 'thumbUrl' in row && row.thumbUrl && !brokenThumbs[index] ? row.thumbUrl : undefined;
        return <li key={index} data-problem={!!error}>
          {copy?<input type="checkbox" checked={'selected' in row && row.selected} disabled={packing}
            aria-label={(en?'Include in ZIP · ':'ZIP에 포함 · ')+file.name}
            onChange={e=>{
              const selected=e.currentTarget.checked;
              setRows(old=>old.map((r,i)=>i===index && 'copy' in r?{...r,selected}:r));
              setSaveState('idle');
            }}/>:<Icon name={error?'alert':row?'check':doc?'document':'photo'}/>}
          <div className="batch-item">
            {thumb && <img className="batch-thumb" src={thumb} alt=""
              onError={()=>setBrokenThumbs(prev=>({...prev,[index]:true}))}/>}
            <div className="batch-item-text">
              <strong dir="auto">{file.name}</strong>
              <p>{error?errors[error]:copy?fieldNames(copy,en):row?
                (en?'Nothing to remove. Excluded from ZIP.':'제거할 항목이 없어 ZIP에서 제외합니다.'):
                (index===rows.length?(en?'Checking…':'검사 중…'):(en?'Waiting':'대기 중'))}</p>
              {heic && <p className="batch-note">{en?'Converted locally to a clean upright JPG copy.':'기기 안에서 메타데이터 없는 정지 JPG 사본으로 변환했습니다.'}</p>}
              {oriented && <p className="batch-note">{en?'Photo orientation preserved.':'세로 회전 방향을 유지했습니다.'}</p>}
              {still && <p className="still-warning">{en?'Still only. Extra images, video and HDR data will be omitted.':'정지 사진만 저장합니다. 추가 사진·영상·HDR 정보는 제외됩니다.'}</p>}
            </div>
          </div>
          {copy && <button className="text-action" disabled={packing}
            aria-label={file.name+(en?' · Save copy':' 사본 저장')} onClick={()=>download(copy.cleanedFileName,copy.cleanedData)}>
            <Icon name="download" size={17}/>{still?(en?'Still only':'정지 사진만'):(en?'Save':'저장')}
          </button>}
        </li>;
      })}
    </ul>
    {done && ready>0 && <>
      <p className="batch-help">{selection.length===0
        ?(en?'Select at least one copy above to enable ZIP download. Photos with extra data require manual selection.':'ZIP으로 저장하려면 위 목록에서 파일 하나 이상을 선택하세요. 추가 데이터가 있는 JPG는 직접 체크해야 포함됩니다.')
        :(en?'Only checked copies go into the ZIP. Your originals stay unchanged.':'선택한 사본만 ZIP에 담습니다. 원본은 그대로 유지됩니다.')}</p>
      <button className="nuri-btn nuri-btn--primary" disabled={!selection.length || packing} onClick={pack}>
        <Icon name="download" size={18}/>{packing?(en?'Creating ZIP…':'ZIP 만드는 중…'):
          en?'Save ZIP ('+selection.length+')':'선택한 '+selection.length+'개 ZIP 저장'}
      </button>
    </>}
    {saveState==='limit' && <p role="alert">{en?'Selected copies exceed the 96 MiB ZIP limit (HEIC-to-JPG copies can be larger than originals). Uncheck some files or save them individually.':'선택한 사본의 합계가 96 MiB를 넘어 ZIP으로 묶을 수 없습니다(HEIC→JPG 변환 후 용량이 커질 수 있습니다). 일부만 선택해 나누거나 파일별로 저장해 주세요.'}</p>}
    {saveState==='offline' && <p role="alert">{errors.offlineChunk}</p>}
    {saveState==='failed' && <p role="alert">{en?'Could not save. Try saving one file at a time.':'저장하지 못했습니다. 파일별 저장을 이용해 주세요.'}</p>}
    {saveState==='saved' && <p role="status">{en?'Saved to your browser Downloads folder. Check the copy before sharing.':'브라우저 기본 다운로드 폴더에 저장했습니다. 공유 전에 사본을 확인하세요.'}</p>}
    <button className="text-action" onClick={reset}>
      {done&&!packing?(en?'Choose new files':'다른 파일 선택'):(en?'Cancel':'취소')}
    </button>
  </div>;
}
