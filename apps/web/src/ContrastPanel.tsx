import React, {useEffect,useId,useRef,useState} from 'react';
import {Icon} from '@nuritools/ui';
import {contrast,parseColorInput,suggestContrastColor} from './contrast';

const presets = [
  {fg:'#152344',bg:'#b8e3ff',label:['기본 조합','Default']},
  {fg:'#f8fafc',bg:'#1e293b',label:['어두운 바탕','Dark surface']},
  {fg:'#8a94a6',bg:'#ffffff',label:['대비 부족 예시','Low contrast']},
] as const;

type CopyKey = 'fg' | 'bg' | 'css';
type CopyState =
  | {kind:'copied';key:CopyKey;label:string;text:string}
  | {kind:'fallback';key:CopyKey;label:string;text:string};
type UndoState = {fg:string;bg:string;changed:'fg'|'bg'};
type EyeDropperCtor = new () => {open:()=>Promise<{sRGBHex:string}>};
type WindowWithEyeDropper = Window & {EyeDropper?:EyeDropperCtor};

function ColorField({label,value,en,copied,hasEyeDropper,onCopy,onPickScreen,change}:{
  label:string;
  value:string;
  en:boolean;
  copied:boolean;
  hasEyeDropper:boolean;
  onCopy:()=>void;
  onPickScreen:()=>void;
  change:(hex:string)=>void;
}) {
  const [typed,setTyped]=useState<string>();
  const hintId=useId();
  useEffect(()=>{ setTyped(undefined); },[value]);
  const valid=typed===undefined || parseColorInput(typed,true)!==null;
  const upper=value.toUpperCase();
  function commit() {
    if(typed===undefined) return;
    const expanded=parseColorInput(typed,true);
    if(expanded) change(expanded);
    setTyped(undefined);
  }
  return <div className="color-field">
    <label>
      <input type="color" value={value} aria-label={en?label+' color picker':label+' 색상 선택'}
        onChange={e=>{setTyped(undefined);change(e.target.value.toLowerCase());}}/>
      <span>{label}</span>
    </label>
    <input type="text" aria-label={en?`${label} color code (HEX, RGB, HSL)`:`${label} 색상 코드 (HEX, RGB, HSL)`}
      aria-describedby={!valid?hintId:undefined}
      spellCheck={false} autoComplete="off" value={typed??upper} maxLength={32}
      aria-invalid={!valid} onBlur={commit} onKeyDown={e=>{
        if(e.key==='Enter') {
          const expanded=typed!==undefined?parseColorInput(typed,true):null;
          if(expanded) { change(expanded); setTyped(undefined); }
        } else if(e.key==='Escape') {
          setTyped(undefined);
        }
      }} onChange={e=>{
        const input=e.target.value;
        const normalized=parseColorInput(input,false);
        if(normalized) {
          change(normalized);
          setTyped(undefined);
        } else {
          setTyped(input);
        }
      }}/>
    <div className="color-field-actions">
      {hasEyeDropper && <button type="button" className="eyedropper-btn"
        aria-label={en?`Pick ${label} from screen`:`화면에서 ${label} 추출`}
        title={en?`Pick ${label} from screen`:`화면에서 ${label} 추출`}
        onClick={onPickScreen}>
        <Icon name="color" size={17}/>
      </button>}
      <button type="button" className="copy-icon-btn"
        aria-label={en?`Copy ${label} HEX (${upper})`:`${label} HEX 복사 (${upper})`}
        title={en?`Copy ${upper}`:`${upper} 복사`}
        onClick={onCopy}>
        <Icon name={copied?'check':'copy'} size={17}/>
      </button>
    </div>
    {!valid && <span id={hintId} className="color-hint" role="status">
      {en?'Use HEX (#152344 or #FFF), rgb(21, 35, 68), or hsl(222, 53%, 17%).':'HEX(#152344, #FFF), rgb(21, 35, 68), hsl(222, 53%, 17%) 형식으로 입력하세요.'}
    </span>}
  </div>;
}

export function ContrastPanel({en}:{en:boolean}) {
  const [fg,setFg]=useState('#152344');
  const [bg,setBg]=useState('#b8e3ff');
  const [previewText,setPreviewText]=useState('');
  const [undoState,setUndoState]=useState<UndoState|null>(null);
  const [actionNote,setActionNote]=useState('');
  const [copyState,setCopyState]=useState<CopyState|null>(null);
  const [hasEyeDropper,setHasEyeDropper]=useState(false);
  const previewId=useId();
  const fallbackRef=useRef<HTMLInputElement>(null);

  useEffect(()=>{
    setHasEyeDropper(typeof window!=='undefined' && 'EyeDropper' in window);
  },[]);

  useEffect(()=>{
    if(copyState?.kind==='fallback') {
      fallbackRef.current?.focus();
      fallbackRef.current?.select();
    }
  },[copyState]);

  const {ratio,aa,aaa}=contrast(fg,bg);
  const largeAa=ratio>=3;
  const verdict=(pass:boolean)=>pass?(en?'Pass':'충족'):(en?'Fail':'미달');
  const suggested=aa?null:suggestContrastColor(fg,bg,4.5);
  const suggestedBg=aa?null:suggestContrastColor(bg,fg,4.5);
  const customText=previewText.trim();
  const fgUpper=fg.toUpperCase();
  const bgUpper=bg.toUpperCase();
  const cssSnippet=`color: ${fgUpper}; background-color: ${bgUpper};`;

  function updateFg(next:string) {
    setFg(next);
    setUndoState(null);
    setActionNote('');
    setCopyState(null);
  }
  function updateBg(next:string) {
    setBg(next);
    setUndoState(null);
    setActionNote('');
    setCopyState(null);
  }
  function swapColors() {
    setFg(bg);
    setBg(fg);
    setUndoState(null);
    setActionNote('');
    setCopyState(null);
  }
  function applyPreset(nextFg:string,nextBg:string) {
    setFg(nextFg);
    setBg(nextBg);
    setUndoState(null);
    setActionNote('');
    setCopyState(null);
  }
  function applySuggestion() {
    if(!suggested) return;
    setUndoState({fg,bg,changed:'fg'});
    setFg(suggested);
    setCopyState(null);
    setActionNote(en
      ?`Adjusted text color to ${suggested.toUpperCase()} to pass normal AA.`
      :`일반 AA 기준에 맞춰 글자색을 ${suggested.toUpperCase()}로 조정했습니다.`);
  }
  function applyBgSuggestion() {
    if(!suggestedBg) return;
    setUndoState({fg,bg,changed:'bg'});
    setBg(suggestedBg);
    setCopyState(null);
    setActionNote(en
      ?`Adjusted background color to ${suggestedBg.toUpperCase()} to pass normal AA.`
      :`일반 AA 기준에 맞춰 배경색을 ${suggestedBg.toUpperCase()}로 조정했습니다.`);
  }
  function undoSuggestion() {
    if(!undoState) return;
    const restored=undoState;
    setFg(restored.fg);
    setBg(restored.bg);
    setUndoState(null);
    setCopyState(null);
    const restoredColor=(restored.changed==='bg'?restored.bg:restored.fg).toUpperCase();
    setActionNote(restored.changed==='bg'
      ?(en?`Restored previous background color (${restoredColor}).`:`이전 배경색(${restoredColor})으로 되돌렸습니다.`)
      :(en?`Restored previous text color (${restoredColor}).`:`이전 글자색(${restoredColor})으로 되돌렸습니다.`));
  }
  async function pickFromScreen(apply:(hex:string)=>void) {
    const EyeDropperApi=(window as WindowWithEyeDropper).EyeDropper;
    if(!EyeDropperApi) return;
    try {
      const {sRGBHex}=await new EyeDropperApi().open();
      const normalized=parseColorInput(sRGBHex,true);
      if(normalized) apply(normalized);
    } catch {
      // Ignore user cancellation (AbortError) or display access errors.
    }
  }
  async function handleCopy(key:CopyKey,label:string,text:string) {
    try {
      if(!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      setCopyState({kind:'copied',key,label,text});
    } catch {
      setCopyState({kind:'fallback',key,label,text});
    }
  }

  const undoColor=undoState?(undoState.changed==='bg'?undoState.bg:undoState.fg).toUpperCase():null;

  return <div className="surface contrast">
    <h2 className="inline-icon"><Icon name="color"/>{en?'Live preview':'미리보기'}</h2>
    <div className="specimen" style={{color:fg,backgroundColor:bg}}>
      <div className="specimen-copy">
        <strong>{customText||(en?'Easy to read':'읽기 좋은 글자')}</strong>
        <p className="specimen-body" style={{color:fg}}>
          {customText||(en?'Check that normal body text stays clear against this background.':'일반 본문 글자(16px)에서도 배경과 또렷하게 구분되는지 확인하세요.')}
        </p>
      </div>
      <span aria-hidden="true">가Aa</span>
    </div>
    <div className="preview-input">
      <label htmlFor={previewId}>{en?'Preview text (optional, stays on this device)':'미리보기 문구 (선택 · 기기 안에서만 표시)'}</label>
      <div className="preview-input-row">
        <input id={previewId} type="text" maxLength={120} value={previewText}
          placeholder={en?'Type a heading, button, or sentence to test':'직접 확인할 제목이나 문장을 입력해 보세요'}
          onChange={e=>setPreviewText(e.target.value)}/>
        {previewText && <button type="button" className="preview-clear-btn"
          aria-label={en?'Clear preview text':'미리보기 문구 지우기'}
          onClick={()=>setPreviewText('')}><Icon name="close" size={16}/></button>}
      </div>
    </div>
    <div className="colors">
      <ColorField label={en?'Text':'글자색'} value={fg} en={en}
        copied={copyState?.kind==='copied' && copyState.key==='fg'}
        hasEyeDropper={hasEyeDropper}
        onCopy={()=>void handleCopy('fg',en?'Text HEX':'글자색 HEX',fgUpper)}
        onPickScreen={()=>void pickFromScreen(updateFg)}
        change={updateFg}/>
      <button type="button" className="swap-btn" aria-label={en?'Swap text and background colors':'글자색과 배경색 맞바꾸기'}
        onClick={swapColors}><Icon name="switch"/></button>
      <ColorField label={en?'Background':'배경색'} value={bg} en={en}
        copied={copyState?.kind==='copied' && copyState.key==='bg'}
        hasEyeDropper={hasEyeDropper}
        onCopy={()=>void handleCopy('bg',en?'Background HEX':'배경색 HEX',bgUpper)}
        onPickScreen={()=>void pickFromScreen(updateBg)}
        change={updateBg}/>
    </div>
    <div className="contrast-presets" role="group" aria-label={en?'Sample color combinations':'예시 색상 조합'}>
      <span className="presets-label">{en?'Try a sample':'예시 조합'}</span>
      {presets.map(preset=>{
        const active=fg===preset.fg && bg===preset.bg;
        return <button key={preset.fg+preset.bg} type="button" className="chip-btn" aria-pressed={active}
          onClick={()=>applyPreset(preset.fg,preset.bg)}>
          <span className="swatch-dot" aria-hidden="true" style={{backgroundColor:preset.bg,color:preset.fg}}>A</span>
          {preset.label[en?1:0]}
        </button>;
      })}
    </div>
    <div className="copy-bar">
      <button type="button" className="chip-btn copy-css-btn"
        onClick={()=>void handleCopy('css',en?'CSS colors':'CSS 코드',cssSnippet)}>
        <Icon name={copyState?.kind==='copied' && copyState.key==='css'?'check':'copy'} size={15}/>
        {en?'Copy CSS':'CSS 복사'}
      </button>
      <div className="copy-status" aria-live="polite">
        {copyState?.kind==='copied' && <span className="copy-confirmed">
          <Icon name="check" size={16}/>
          {en?`Copied ${copyState.label}: ${copyState.text}`:`${copyState.label} 복사됨: ${copyState.text}`}
        </span>}
      </div>
    </div>
    {copyState?.kind==='fallback' && <div className="copy-fallback" role="region" aria-label={en?'Manual copy':'직접 복사'}>
      <p role="status">
        {en?`Could not copy ${copyState.label} automatically. Select and copy it below (Ctrl+C or Cmd+C).`:
          `클립보드에 ${copyState.label}을(를) 바로 복사하지 못했습니다. 아래 값을 선택해 복사(Ctrl+C)하세요.`}
      </p>
      <div className="copy-fallback-row">
        <input ref={fallbackRef} type="text" readOnly value={copyState.text}
          aria-label={en?`${copyState.label} value to copy`:`복사할 ${copyState.label} 값`}
          onFocus={e=>e.currentTarget.select()} onClick={e=>e.currentTarget.select()}/>
        <button type="button" className="chip-btn" onClick={()=>setCopyState(null)}>
          {en?'Close':'닫기'}
        </button>
      </div>
    </div>}
    <output aria-live="polite"><strong>{(Math.floor(ratio*100)/100).toFixed(2)}:1</strong>
      {([
        [en?'AA (Normal)':'일반 AA',aa],
        [en?'AAA (Normal)':'일반 AAA',aaa],
        [en?'AA (Large)':'큰 글자 AA',largeAa],
      ] as const).map(([type,pass])=>
        <span key={type} data-pass={pass}><Icon name={pass?'success':'alert'} size={18}/>{type} {verdict(pass)}</span>)}
    </output>
    <p>{en?'Normal text needs 4.5:1 for AA and 7:1 for AAA; large text (18pt+ or bold 14pt+) needs 3:1 for AA. Solid colors only—gradients and photo backgrounds are not evaluated.':
      '일반 본문은 AA 4.5:1 · AAA 7:1 이상, 큰 글자(18pt 또는 굵은 14pt 이상)는 AA 3:1 이상이 권장됩니다. 단색 조합 기준이며 배경 사진·그라데이션은 따로 확인하세요.'}</p>
    {!aa && (suggested || suggestedBg) && <div className="aa-suggestions">
      {suggested && <button type="button" className="text-action" onClick={applySuggestion}>
        <span className="swatch-dot" aria-hidden="true" style={{backgroundColor:bg,color:suggested}}>A</span>
        {en?`Use closest AA text color (${suggested.toUpperCase()})`:`비슷한 색감으로 AA 맞추기 (${suggested.toUpperCase()})`}
        <Icon name="arrow" size={16}/>
      </button>}
      {suggestedBg && <button type="button" className="chip-btn bg-suggest-btn" onClick={applyBgSuggestion}>
        <span className="swatch-dot" aria-hidden="true" style={{backgroundColor:suggestedBg,color:fg}}>A</span>
        {en?`Adjust background for AA (${suggestedBg.toUpperCase()})`:`배경색을 AA에 맞추기 (${suggestedBg.toUpperCase()})`}
      </button>}
    </div>}
    {(undoState || actionNote) && <div className="undo-bar" aria-live="polite">
      {actionNote && <span>{actionNote}</span>}
      {undoState && undoColor && <button type="button" className="chip-btn undo-btn" onClick={undoSuggestion}>
        <Icon name="refresh" size={15}/>
        {en?`Undo (${undoColor})`:`되돌리기 (${undoColor})`}
      </button>}
    </div>}
  </div>;
}
