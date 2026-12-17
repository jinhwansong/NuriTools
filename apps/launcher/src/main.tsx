import React, {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {invoke,isTauri} from '@tauri-apps/api/core';
import {getCatalogProducts} from '@nuritools/catalog';
import {ToolShell,StatusBadge,ToolArt,Icon} from '@nuritools/ui';
import '@nuritools/ui/styles.css';
import './launcher.css';

type State='unavailable'|'absent'|'installed'|'update'|'modified';
type Action='install'|'remove'|'update'|'repair'|'launch';
const actions:Record<Action,[string,string]>={
  install:['설치','Install'], update:['업데이트','Update'], repair:['복구(다시 설치)','Repair'], remove:['제거','Remove'], launch:['실행','Open'],
};

function ManagedApp({en}:{en:boolean}) {
  const [status,setStatus]=useState<State>('unavailable');
  const [pending,setPending]=useState<Action>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  useEffect(()=>{
    if(isTauri()) invoke<State>('cleaner',{action:'status',confirmed:false}).then(setStatus).catch(()=>setError(true));
  },[]);
  async function perform(action:Action) {
    setBusy(true);setError(false);setPending(undefined);
    try {
      setStatus(await invoke<State>('cleaner',{action,confirmed:true}));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const operation=(action:Action,secondary=false)=><button disabled={busy} type="button"
    className={'nuri-btn '+(secondary?'nuri-btn--outline':'nuri-btn--primary')}
    onClick={()=>action==='launch'?perform(action):setPending(action)}>
    <Icon name={action==='launch'?'play':action==='remove'?'trash':'download'} size={18}/>{actions[action][en?1:0]}
  </button>;
  return <section className="surface managed">
    <div className="package-line">
      <ToolArt kind="photo"/>
      <div><h2>{en?'NuriClean':'누리클린'}</h2>
        <p>{en?'Remove photo and document metadata.':'사진과 문서에서 숨은 정보를 지우고 사본을 저장합니다.'}</p></div>
      {!pending && <div className="actions">
        {status==='absent' && operation('install')}
        {status==='installed' && operation('launch')}
        {status==='update' && operation('update')}
        {status==='modified' && operation('repair')}
        {(status==='installed'||status==='update'||status==='modified') && operation('remove',true)}
      </div>}
    </div>
    {pending && <div role="group" className="confirm-change">
      <strong>{pending==='remove'?(en?'Remove the launcher copy? Your files will be kept.':'런처가 설치한 앱을 제거할까요? 사용자가 저장한 파일은 유지됩니다.'):
        pending==='repair'?(en?'Replace the modified local copy with the verified bundled app?':'변경되거나 손상된 설치 파일을 런처에 포함된 검증본으로 다시 설치할까요?'):
        (en?'Install the verified bundled app in your local app folder?':'함께 제공된 앱의 무결성을 확인하고 이 PC의 사용자 폴더에 설치할까요?')}</strong>
      <div className="actions">
        <button className="nuri-btn nuri-btn--outline" onClick={()=>setPending(undefined)}>{en?'Cancel':'취소'}</button>
        <button className="nuri-btn nuri-btn--primary confirm" onClick={()=>perform(pending)}>{en?'Confirm':'확인'}</button>
      </div>
    </div>}
    <p role="status" className="inline-icon"><Icon name="shield"/>
      {status==='unavailable'?(en?'App management is available in the bundled Windows build.':'앱 설치와 실행은 누리클린이 포함된 Windows 런처에서 가능합니다.'):
        status==='modified'?(en?'Unexpected changes found (e.g. antivirus quarantine). Launch is blocked; use Repair or Remove (%LOCALAPPDATA%\\org.nuritools.launcher\\cleaner).':'파일 변경이 감지되어 실행을 차단했습니다(백신 격리 등). 복구(다시 설치) 또는 제거로 정리할 수 있습니다(%LOCALAPPDATA%\\org.nuritools.launcher\\cleaner).'):
        status==='installed'?(en?'Installed · SHA-256 verified':'설치됨 · SHA-256 확인 완료'):
        status==='update'?(en?'A different version is bundled.':'이 런처에 포함된 버전으로 변경할 수 있습니다.'):
        (en?'Included in this launcher. No download needed.':'런처에 포함된 앱으로 인터넷 연결 없이 설치할 수 있습니다.')}
    </p>
    {error && <p role="alert">{en?'Check the installation or close NuriClean and retry.':'누리클린을 종료하고 설치 폴더 상태를 확인한 뒤 다시 시도해 주세요.'}</p>}
  </section>;
}

function Directory({en}:{en:boolean}) {
  const [filter,setFilter]=useState('');
  const products=getCatalogProducts().filter(p=>
    [p.name,p.id,p.category].some(value=>value.toLowerCase().includes(filter.trim().toLowerCase())));
  return <>
    <div className="work-heading">
      <h1>{en?'App management':'앱 관리'}</h1>
      <p>{en?'Manage NuriClean separately from other programs on your PC.':'런처에서 설치한 누리클린은 별도로 설치한 프로그램과 독립적으로 관리됩니다.'}</p>
    </div>
    <ManagedApp en={en}/>
    <div className="directory-title">
      <h2>{en?'Tool directory':'도구별 개발 현황'}</h2>
      <label className="search-field"><Icon name="search"/><input type="search" aria-label={en?'Search':'도구 검색'}
        placeholder={en?'Search':'도구 검색'} value={filter} onChange={e=>setFilter(e.target.value)}/></label>
    </div>
    {!products.length?<p role="status">{en?'No results':'검색 결과가 없습니다.'}</p>:
      <ul className="surface tool-list">{products.map(p=><li key={p.id}>
        <div><strong>{en?p.id:p.name}</strong><small>{en?(p.webSupport.available?'Web preview':'Planned') : p.category}</small></div>
        {en?<span>{p.devStatus}</span>:<StatusBadge status={p.devStatus}/>}
      </li>)}</ul>}
  </>;
}

function Launcher() {
  const [guide,setGuide]=useState(false);
  return <ToolShell navigation={en=><>
    <button aria-pressed={!guide} onClick={()=>setGuide(false)}>{en?'Apps':'앱 관리'}</button>
    <button aria-pressed={guide} onClick={()=>setGuide(true)}>{en?'Guide':'사용 가이드'}</button>
  </>}>{en=>guide?<div className="surface"><h1>{en?'Using the launcher':'런처 사용 방법'}</h1>
    <ol className="steps">{(en?[
      ['Install','Choose Install and confirm. This installs a separate local copy.'],
      ['Run','Open the installed app and choose a photo or document.'],
      ['Update or remove','Close the app first. Only the copy managed by this launcher changes.'],
    ]:[
      ['누리클린 설치','앱 관리에서 설치를 누르고 확인하세요. 함께 제공된 파일로 이 PC에 앱을 설치합니다.'],
      ['실행과 파일 선택','실행을 누른 뒤 사진이나 문서 메뉴를 선택하세요. 결과는 사본으로 저장됩니다.'],
      ['업데이트와 제거','누리클린을 먼저 종료하세요. 다른 버전이 포함된 런처에서 업데이트하거나, 런처가 설치한 앱만 제거할 수 있습니다.'],
    ]).map(([title,body])=><li key={title}><div><strong>{title}</strong><p>{body}</p></div></li>)}</ol>
  </div>:<Directory en={en}/>}</ToolShell>;
}
createRoot(document.getElementById('root')!).render(<Launcher/>);
