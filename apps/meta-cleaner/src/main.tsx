import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Icon,ToolShell} from '@nuritools/ui';
import '@nuritools/ui/styles.css';
import {Workspace} from './Workspace';

function Cleaner() {
  const [doc,setDoc]=useState(false);
  return <ToolShell navigation={en=><>
    <button type="button" aria-pressed={!doc} onClick={()=>setDoc(false)}><Icon name="photo"/>{en?'Photos':'사진 정보 지우기'}</button>
    <button type="button" aria-pressed={doc} onClick={()=>setDoc(true)}><Icon name="document"/>{en?'Documents':'문서 정보 지우기'}</button>
  </>}>{en=><>
    <div className="work-heading"><h1>{en?'NuriClean':'누리클린'}</h1>
      <p>{doc?(en?'Remove identifying properties from a document copy.':'문서 속성에 남은 작성자와 편집 정보를 지운 사본을 만듭니다.'):
        (en?'Remove metadata from a separate photo copy.':'사진에 담긴 촬영 정보와 메모를 지운 사본을 만듭니다.')}</p></div>
    <Workspace en={en} kind={doc?'document':'photo'} key={String(doc)}/>
  </>}</ToolShell>;
}
createRoot(document.getElementById('root')!).render(<Cleaner/>);
