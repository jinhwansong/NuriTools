import React, { useEffect, useRef, useState } from 'react';
import { BrowserPlatformAdapter } from '@nuritools/core-sdk/browser';
import { MAX_IMAGE_BYTES, type MetadataCleanOutput } from '@nuritools/meta-cleaner-core';
import { Icon, ToolArt } from '@nuritools/ui';
import {BatchPanel,fieldNames,type FileError} from './BatchPanel';
import './workspace.css';

const browser = new BrowserPlatformAdapter();
type State = 'idle' | 'busy' | FileError | 'tooMany' | 'tooLarge' | MetadataCleanOutput;
type Kind = 'photo'|'document';

export function instructions(kind:Kind,en:boolean) {
  const doc=kind==='document';
  return en?[
    ['Choose files',doc?'Select up to 20 PDF, DOCX, XLSX, PPTX or HWPX files.':'Select up to 20 JPEG, PNG, WebP or HEIC still photos.'],
    ['Review the details',doc?'Check which document properties were found.':'Check for EXIF, comments or other metadata blocks.'],
    ['Save copies','Save individually or download the checked copies together in a ZIP. Open the copies before sharing.'],
  ]:[
    ['파일 선택',doc?'PDF, 워드, 엑셀, 파워포인트, 한글(HWPX) 문서를 여러 개 선택할 수 있어요.':'JPG, PNG, WebP, 아이폰 HEIC 사진을 여러 장 선택하거나 끌어 놓으세요.'],
    ['제거할 정보 확인',doc?'작성자나 회사명 등 문서에서 발견한 속성을 확인하세요.':'촬영 정보가 담길 수 있는 EXIF, 메모 등 발견된 항목을 확인하세요.'],
    ['사본 저장','한 개씩 저장하거나 선택한 사본을 ZIP으로 받아요. 공유 전에 사본을 열어 확인하세요.'],
  ];
}

function notes(doc:boolean,en:boolean) {
  if(doc) return en?'Comments, edits, embedded files and body text remain. Encrypted and signed files are not supported. Keep archival originals, as copies may lose PDF/A conformance.':
    '본문, 댓글, 변경 기록, 첨부 파일은 그대로 남습니다. 암호화하거나 서명한 문서는 지원하지 않습니다. PDF/A 보존용 원본은 따로 보관하세요.';
  return en?'HEIC photos are converted locally to clean upright JPG copies while keeping originals untouched. JPEG orientation is preserved when possible, though you should still open and check the saved copy before sharing. Faces and visible text remain.':
    '아이폰 HEIC 사진은 기기 안에서 메타데이터가 없는 깨끗한 JPG 사본으로 변환되며 원본은 그대로 남습니다. JPEG 사진의 회전 방향은 가능하면 유지하지만, 공유하기 전에 사본을 열어 방향과 화면을 확인해 주세요. 사진에 보이는 얼굴과 글자는 그대로 남습니다.';
}

export function Workspace({en,kind='photo'}:{en:boolean;kind?:Kind}) {
  const [state,setState]=useState<State>('idle');
  const [batch,setBatch]=useState<File[]>([]);
  const [drag,setDrag]=useState(false);
  const [saved,setSaved]=useState(false);
  const [previewUrl,setPreviewUrl]=useState<string|null>(null);
  const [previewFailed,setPreviewFailed]=useState(false);
  const running=useRef<Worker | null>(null);
  const picker=useRef<HTMLInputElement>(null);
  const resultRef=useRef<HTMLDivElement>(null);
  const alertRef=useRef<HTMLParagraphElement>(null);
  const prevState=useRef<State>('idle');
  const doc=kind==='document';
  const formats=doc?'PDF, DOCX, XLSX, PPTX, HWPX':'JPG/JPEG, PNG, WebP, HEIC';
  const cleanedOutput=typeof state!=='string'?state:null;
  const stillOnly=!!cleanedOutput && cleanedOutput.removedFields.some(f=>f.key==='JPEG_TRAILER');
  const heicConverted=!!cleanedOutput && cleanedOutput.removedFields.some(f=>f.key==='HEIC_CONVERT');
  const orientationPreserved=!!cleanedOutput && !heicConverted && cleanedOutput.orientationPreserved===true;
  useEffect(()=>()=>{ running.current?.terminate(); running.current=null; },[]);
  useEffect(()=>{
    setPreviewFailed(false);
    if(doc || !cleanedOutput) {
      setPreviewUrl(null);
      return;
    }
    const mime=cleanedOutput.format==='jpeg'?'image/jpeg':cleanedOutput.format==='webp'?'image/webp':'image/png';
    const url=URL.createObjectURL(new Blob([new Uint8Array(cleanedOutput.cleanedData)],{type:mime}));
    setPreviewUrl(url);
    return ()=>URL.revokeObjectURL(url);
  },[doc,cleanedOutput]);
  useEffect(()=>{
    const prev=prevState.current;
    prevState.current=state;
    if(prev==='busy' && typeof state!=='string') {
      resultRef.current?.focus();
    } else if(prev==='busy' && typeof state==='string' && state!=='idle') {
      alertRef.current?.focus();
    }
  },[state]);
  function reset(next: State='idle') {
    running.current?.terminate();
    running.current=null;
    setSaved(false);
    setState(next);
  }
  function processFile(files?:FileList) {
    setDrag(false);
    if(files && !files.length) return;
    if(files && files.length>20) return reset('tooMany');
    if(files && files.length>1) {
      const list=Array.from(files);
      if(list.reduce((sum,f)=>f.size>MAX_IMAGE_BYTES?sum:sum+f.size,0)>96*1024*1024) return reset('tooLarge');
      reset();
      setBatch(list);
      return;
    }
    if(files && files[0].size>MAX_IMAGE_BYTES) return reset('limit');
    reset('busy');
    try {
      const worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
      running.current=worker;
      worker.onmessage=({data})=>{ if(running.current===worker) reset(data.error??data.result); };
      worker.onerror=worker.onmessageerror=()=>{ if(running.current===worker) reset('failed'); };
      worker.postMessage({file:files?.[0],document:doc});
    } catch { reset('failed'); }
  }
  const errors={
    failed:en?'Could not process this file. Try again.':'파일을 처리하지 못했습니다. 다시 선택해 주세요.',
    unreadable:en?'Could not open the file. Save it to this device and select it again.':
      '파일을 열지 못했습니다. 기기에 내려받은 뒤 다시 선택하세요.',
    notPhoto:en?'This file does not contain a supported photo. Choose a JPG, PNG, WebP or HEIC photo, or export from your photo app. Renaming the extension does not convert the file.':
      '파일 내용이 JPG, PNG, WebP, HEIC 사진 형식과 다릅니다. 확장자만 바꾸지 말고 사진 앱에서 JPG나 PNG로 내보낸 뒤 선택하세요.',
    invalidJpeg:en?'The JPG is incomplete or uses an unsupported structure. Download it again or export a new JPG from your photo app.':
      'JPG를 끝까지 읽지 못했거나 지원하지 않는 구조입니다. 사진을 다시 내려받거나 사진 앱에서 새 JPG로 내보내세요.',
    invalidHeic:en?'Could not read this HEIC photo. The file may be damaged or use an unsupported HEIC format. Export as JPG or PNG from your photo app and try again.':
      'HEIC 사진을 읽지 못했습니다. 파일이 손상되었거나 지원하지 않는 HEIC 형식일 수 있습니다. 사진 앱에서 JPG나 PNG로 내보낸 뒤 다시 시도해 주세요.',
    legacyDoc:en?'Legacy binary formats (.hwp, .doc, .xls, .ppt) are not supported. Save as .hwpx, .docx, .xlsx, .pptx, or PDF first.':
      '구형 문서 형식(.hwp, .doc, .xls, .ppt)은 지원하지 않습니다. 한컴오피스나 오피스에서 최신 형식(.hwpx, .docx, .xlsx, .pptx) 또는 PDF로 저장한 뒤 이용해 주세요.',
    unsupported:en?'Unsupported or damaged file. Choose an unprotected file in a listed format.':
      doc?'형식이 맞지 않거나 문서를 읽을 수 없습니다. 암호나 서명이 없는 지원 파일을 선택하세요.':
      '손상되었거나 지원하지 않는 파일입니다. JPG, PNG, WebP, HEIC 정지 이미지를 선택하세요.',
    limit:en?'Choose a file up to 32 MiB.':'32 MiB 이하의 파일을 선택하세요.',
    offlineChunk:en?'You appear to be offline and this feature module is not cached yet. Connect briefly, reload once, and try again.':
      '현재 오프라인 상태이며 이 기능 모듈이 기기에 아직 저장되지 않았습니다. 인터넷에 잠시 연결해 새로고침한 뒤 다시 시도해 주세요.',
    tooMany:en?'Choose up to 20 files at a time.':'한 번에 20개까지 선택할 수 있어요. 파일을 나눠서 선택하세요.',
    tooLarge:en?'Keep the combined size within 96 MiB.':'전체 크기가 96 MiB를 넘습니다. 파일을 나눠서 선택하세요.',
  };
  return <div className="split-work clean-workspace">
    <section className="surface file-work">
      <h2 className="inline-icon"><Icon name={kind}/>{doc?(en?'Document':'문서 파일'):(en?'Photo':'사진 파일')}</h2>
      {batch.length>0?<BatchPanel files={batch} doc={doc} en={en} errors={errors} reset={()=>setBatch([])}/>:
        typeof state==='string' && state!=='busy'?<>
        <div className="file-zone" data-drag={drag}
          onDragOver={e=>{e.preventDefault();setDrag(true);}} onDragLeave={()=>setDrag(false)}
          onDrop={e=>{e.preventDefault();processFile(e.dataTransfer.files);}}>
          <ToolArt kind={kind}/>
          <strong>{en?'Drop files here':'이곳에 파일을 끌어 놓으세요'}</strong>
          <p>{formats}</p>
          <p className="file-limits">{en?'Up to 20 files · 32 MiB each · 96 MiB total':'최대 20개 · 파일당 32 MiB · 합계 96 MiB'}</p>
          <input ref={picker} type="file" multiple hidden accept={doc?'.pdf,.docx,.xlsx,.pptx,.hwpx':'.jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif'}
            onChange={e=>{if(e.target.files)processFile(e.target.files);e.target.value='';}}/>
          <button type="button" className="nuri-btn nuri-btn--primary" onClick={()=>picker.current?.click()}>
            <Icon name="upload" size={18}/>{en?'Choose files':'파일 선택'}
          </button>
        </div>
        {state!=='idle' && <p ref={alertRef} tabIndex={-1} role="alert">{errors[state]}</p>}
        <button type="button" className="text-action" onClick={()=>processFile()}>
          <Icon name="play" size={16}/>{doc?(en?'Try a sample PDF':'예시 문서로 해보기'):(en?'Try a sample photo':'예시 사진으로 해보기')}
        </button>
      </>:<div ref={resultRef} tabIndex={-1} className="photo-result" role="status">
        {state==='busy'?<p>{en?'Checking file…':'파일을 검사하고 있습니다…'}</p>:<>
          {!doc && previewUrl && !previewFailed && <img className="result-thumb" src={previewUrl}
            alt={en?`Preview of ${state.fileName}`:`${state.fileName} 미리보기`}
            onError={()=>setPreviewFailed(true)}/>}
          <strong className="inline-icon"><Icon name="saved"/>{state.fileName}</strong>
          <div className="findings">
            <b>{en?'Items to remove':'제거할 정보'} {state.removedFields.length}{!en && '개'}</b>
            {state.removedFields.length>0?<p>{fieldNames(state,en)}</p>:
              <p>{en?'No matching items found. Other information may remain.':'검사 범위 안에서 발견한 항목이 없습니다. 다른 정보는 남아 있을 수 있습니다.'}</p>}
            {heicConverted && <p className="result-note inline-icon"><Icon name="check" size={16}/>{en?
              'Converted your iPhone HEIC photo to a clean upright JPG copy with no camera or location info. Your original HEIC file stays untouched.':
              '아이폰 HEIC 사진을 촬영·위치 정보가 없는 정지 JPG 사본으로 변환했습니다. 원본 HEIC 파일은 그대로 남습니다.'}</p>}
            {orientationPreserved && <p className="result-note inline-icon"><Icon name="check" size={16}/>{en?
              'Photo orientation is preserved while removing camera and location info.':
              '세로 회전 방향은 유지하고 나머지 촬영·위치 정보만 지웠습니다.'}</p>}
            {stillOnly && <p>{en?'Only the first still photo will be saved. Any motion, extra images or HDR data after it will be omitted.':
              '첫 번째 정지 사진만 저장합니다. 사진 뒤에 붙은 동영상, 추가 사진, HDR 정보는 사본에 포함되지 않습니다.'}</p>}
          </div>
          {state.removedFields.length>0 && <>
            <div className="bytes"><span>{en?'Original':'원본'} <b>{state.originalBytes.toLocaleString()} B</b></span>
              <Icon name="arrow" size={16}/><span>{en?'Copy':'사본'} <b>{state.cleanedBytes.toLocaleString()} B</b></span></div>
            <button type="button" className="nuri-btn nuri-btn--primary" onClick={async()=>{
              try { await browser.exportFile(state.cleanedFileName,state.cleanedData);setSaved(true); } catch { reset('failed'); }
            }}><Icon name="download"/>{stillOnly?(en?'Save still photo only':'정지 사진만 저장'):heicConverted?(en?'Save clean JPG copy':'깨끗한 JPG 사본 저장'):(en?'Save a copy':'정보를 지운 사본 저장')}</button>
            {saved && <p>{en?'Saved to your browser Downloads folder. Check the copy before sharing.':'브라우저 기본 다운로드 폴더에 저장했습니다. 공유 전에 사본을 확인하세요.'}</p>}
          </>}
        </>}
        <button type="button" className="text-action" onClick={()=>reset()}>
          {state==='busy'?(en?'Cancel':'취소'):(en?'Choose another file':'다른 파일 선택')}
        </button>
      </div>}
      <p className="local-note inline-icon"><Icon name="shield"/>{en?'Your original stays on this device, unchanged.':'파일을 서버로 보내지 않으며 원본은 그대로 보관됩니다.'}</p>
    </section>
    <aside className="surface guide-aside">
      <h2 className="inline-icon"><Icon name="book"/>{en?'How to use':'사용 방법'}</h2>
      <ol className="steps">{instructions(kind,en).map(([title,body])=><li key={title}><div><strong>{title}</strong><p>{body}</p></div></li>)}</ol>
      <div className="caution"><strong className="inline-icon"><Icon name="alert" size={18}/>{en?'Before sharing':'공유하기 전에'}</strong><p>{notes(doc,en)}</p></div>
    </aside>
  </div>;
}
