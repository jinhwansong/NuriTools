import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BrowserPlatformAdapter } from '@nuritools/core-sdk/browser';
import { Icon, ToolArt } from '@nuritools/ui';
import {
  applyMaskRegionsToPixels, clampRegion, hitTestRegion, type MaskRegion, type MaskShape, type MaskStyle,
} from './tools/face-shield';

const browser = new BrowserPlatformAdapter();
const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 };
type Photo = { name: string; image: ImageData };
type Edit = { regions: MaskRegion[]; style: MaskStyle; shape: MaskShape; strength: number };
const initial: Edit = { regions: [], style: 'mosaic', shape: 'rect', strength: 20 };
type Detector = new () => { detect(image: ImageData): Promise<{ boundingBox: DOMRectReadOnly }[]> };

export function faceShieldInstructions(en: boolean): [string, string][] {
  return en ? [
    ['Open a photo', 'Choose a group photo or try the four portraits in the sample.'],
    ['Cover faces', 'Drag over a face. Click its mask to show it with consent, or click again to cover it.'],
    ['Review your copy', 'Check every face before saving. The editing outlines stay out of the download.'],
  ] : [
    ['사진 열기', '단체 사진을 선택하거나 네 사람이 있는 예시로 시작하세요.'],
    ['얼굴 가리기', '얼굴 위를 드래그하세요. 공개에 동의한 사람은 클릭해 가림을 해제하고, 다시 클릭하면 가릴 수 있어요.'],
    ['사본 확인', '저장 전에 빠진 얼굴이 없는지 살펴보세요. 편집 테두리는 사본에 표시되지 않아요.'],
  ];
}

function samplePhoto() {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 600;
  const c = canvas.getContext('2d')!;
  function oval(x: number, y: number, rx: number, ry: number, color: string) {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = '#bfe4eb';
  c.fillRect(0, 0, 960, 600);
  oval(780, 106, 66, 66, '#ffedb6');
  for (const x of [80, 500, 880]) {
    oval(x, 96, 116, 18, '#f8fcf6');
    oval(x + 32, 82, 48, 28, '#f8fcf6');
  }
  oval(180, 375, 450, 210, '#659e9a');
  oval(820, 350, 390, 180, '#497b7b');
  c.fillStyle = '#8fcacc';
  c.fillRect(0, 320, 960, 280);
  const portraits = [
    [130, 280, '#d18c67', '#342a39', '#e7a336'],
    [366, 225, '#ffcfab', '#544039', '#265382'],
    [594, 298, '#f1ae81', '#262635', '#c84e46'],
    [830, 244, '#90533f', '#2a252c', '#176c63'],
  ] as const;
  const regions = portraits.map(([x, y, skin, hair, shirt], index): MaskRegion => {
    c.save();
    c.translate(x, y);
    oval(0, 20, 98, index === 2 ? 173 : 116, hair);
    if (index === 0) oval(-38, -101, 47, 44, hair);
    if (index === 3) {
      for (let i = 0; i <= 8; i++) oval(82 * Math.cos(i * Math.PI / 8), -90 * Math.sin(i * Math.PI / 8), 30, 36, hair);
    }
    oval(0, 269, 152, 151, shirt);
    c.fillStyle = shirt;
    c.fillRect(-152, 268, 304, 140);
    oval(0, 136, 58, 40, '#f7f3e9');
    c.fillStyle = skin;
    c.fillRect(-34, 72, 68, 65);
    oval(0, 137, 34, 21, skin);
    for (const side of [-1, 1]) oval(side * 80, 13, 14, 22, skin);
    oval(0, 6, 80, 98, skin);
    oval(index % 2 ? -36 : 36, -71, 57, 28, hair);
    for (const side of [-1, 1]) {
      oval(side * 32, 5, 6, 9, '#242532');
      if (index === 1) {
        c.beginPath();
        c.arc(side * 32, 6, 27, 0, Math.PI * 2);
        c.lineWidth = 5;
        c.strokeStyle = hair;
        c.stroke();
        c.fillStyle = hair;
        c.fillRect(-6, 2, 12, 5);
      }
    }
    c.beginPath();
    c.arc(0, 35, 24, 0.22, Math.PI - 0.22);
    c.strokeStyle = '#712f30';
    c.lineWidth = 5;
    c.stroke();
    c.restore();
    return { id: index + 1, x: x - 96, y: y - 96, w: 192, h: 208, active: true, shape: 'rect' };
  });
  return { photo: { name: 'group.png', image: c.getImageData(0, 0, 960, 600) }, regions };
}

function point(event: React.PointerEvent<HTMLCanvasElement>) {
  const canvas = event.currentTarget;
  const box = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - box.left) * canvas.width / box.width,
    y: (event.clientY - box.top) * canvas.height / box.height,
  };
}

export function FaceShieldPanel({ en }: { en: boolean }) {
  const [photo, setPhoto] = useState<Photo>();
  const [history, setHistory] = useState<Edit[]>([initial]);
  const edit = history[history.length - 1];
  const { regions, style, shape, strength } = edit;
  const [draft, setDraft] = useState<MaskRegion>();
  const [focused, setFocused] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState('');
  const [renderFailed, setRenderFailed] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useRef<{ x: number; y: number; pointer: number } | null>(null);
  const nextId = useRef(1);
  const sliderStart = useRef<Edit | null>(null);
  const pendingFocus = useRef<number | null>(null);
  const job = useRef(0);
  const width = photo?.image.width ?? 0;
  const height = photo?.image.height ?? 0;
  const DetectorClass = typeof window !== 'undefined' && 'FaceDetector' in window
    ? window.FaceDetector as Detector : undefined;

  useEffect(() => () => { job.current++; }, []);

  useLayoutEffect(() => {
    if (!photo || !canvas.current) return;
    const context = canvas.current.getContext('2d');
    try {
      if (!context) throw new Error();
      const pixels = applyMaskRegionsToPixels(photo.image.data, width, height, regions, style, strength);
      context.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
      setRenderFailed(false);
    } catch {
      context?.clearRect(0, 0, width, height);
      setRenderFailed(true);
    }
  }, [photo, regions, style, strength, width, height]);

  useLayoutEffect(() => {
    if (pendingFocus.current !== null) {
      document.getElementById(`fs-mask-${pendingFocus.current}`)?.focus({ preventScroll: true });
      pendingFocus.current = null;
    }
  }, [regions]);

  function change(patch: Partial<Edit>) {
    setMessage('');
    setHistory(previous => [...previous.slice(-50), { ...previous[previous.length - 1], ...patch }]);
  }

  function adjustStrength(value: number) {
    const before = sliderStart.current;
    if (!before || before === edit) change({ strength: value });
    else setHistory(previous => [...previous.slice(0, -1), { ...before, strength: value }]);
  }

  function replace(region: MaskRegion) {
    change({ regions: regions.map(r => r.id === region.id ? region : r) });
  }

  function remove(id: number) {
    const remaining = regions.filter(r => r.id !== id);
    pendingFocus.current = remaining[0]?.id ?? 0;
    change({ regions: remaining });
  }

  function open(source: Photo, masks: MaskRegion[]) {
    setPhoto(source);
    nextId.current = masks.length + 1;
    setHistory([{ ...initial, regions: masks }]);
    setDraft(undefined);
    start.current = null;
    setFocused(undefined);
    setMessage('');
  }

  async function choose(files: FileList | null) {
    setDragging(false);
    if (!files?.length || busy) return;
    const file = files[0];
    if (files.length !== 1 || file.size > 32 * 1024 ** 2 || !/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setMessage(en ? 'Choose one JPG, PNG or WebP up to 32 MiB.' : '32 MiB 이하의 JPG, PNG, WebP 한 장을 선택하세요.');
      return;
    }
    const current = ++job.current;
    setBusy(true);
    setMessage('');
    try {
      const bitmap = await createImageBitmap(file);
      try {
        if (job.current !== current) return;
        const buffer = document.createElement('canvas');
        buffer.width = bitmap.width;
        buffer.height = bitmap.height;
        const context = buffer.getContext('2d')!;
        context.drawImage(bitmap, 0, 0);
        open({ name: file.name, image: context.getImageData(0, 0, buffer.width, buffer.height) }, []);
      } finally {
        bitmap.close();
      }
    } catch {
      if (job.current === current) setMessage(en ? 'Cannot open this photo. Try a smaller or different image.' : '사진을 열 수 없어요. 더 작거나 다른 사진을 선택하세요.');
    } finally {
      if (job.current === current) setBusy(false);
    }
  }

  async function detect() {
    if (!photo || !DetectorClass || busy) return;
    const current = ++job.current;
    setBusy(true);
    try {
      const faces = await new DetectorClass().detect(photo.image);
      if (current !== job.current) return;
      const masks = faces.map(({ boundingBox: b }) => clampRegion({
        id: nextId.current++, active: true, shape, x: b.x - b.width * 0.1, y: b.y - b.height * 0.1,
        w: b.width * 1.2, h: b.height * 1.2,
      }, width, height));
      if (masks.length) change({ regions: [...regions, ...masks] });
      setMessage(en ? `Added ${masks.length} masks. Check for missed faces.` : `가림 영역 ${masks.length}개를 추가했어요. 빠진 얼굴을 확인하세요.`);
    } catch {
      if (current === job.current) setMessage(en ? 'Detection failed. Drag to mask faces manually.' : '탐지하지 못했어요. 드래그해서 직접 가려 주세요.');
    } finally {
      if (current === job.current) setBusy(false);
    }
  }

  function addCentered() {
    const size = Math.min(width, height) / 4;
    const id = nextId.current++;
    pendingFocus.current = id;
    change({ regions: [...regions, clampRegion({
      id, x: (width - size) / 2, y: (height - size) / 2, w: size, h: size, shape, active: true,
    }, width, height)] });
  }

  function adjust(event: React.KeyboardEvent, r: MaskRegion) {
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(r.id);
      return;
    }
    const step = event.shiftKey ? 10 : 1;
    const dx = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0;
    const dy = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      replace(clampRegion({ ...r, w: Math.max(8, r.w + dx), h: Math.max(8, r.h + dy) }, width, height));
    } else {
      replace({ ...r, x: Math.min(width - r.w, Math.max(0, r.x + dx)), y: Math.min(height - r.h, Math.max(0, r.y + dy)) });
    }
  }

  function draw(event: React.PointerEvent<HTMLCanvasElement>, finish: boolean) {
    const origin = start.current;
    if (!origin || origin.pointer !== event.pointerId) return;
    const { x, y } = point(event);
    const w = x - origin.x, h = y - origin.y;
    const mask = clampRegion({ id: nextId.current, shape, active: true, x: origin.x, y: origin.y, w, h }, width, height);
    if (!finish) {
      setDraft(mask);
      return;
    }
    start.current = null;
    setDraft(undefined);
    if (Math.hypot(w, h) * event.currentTarget.getBoundingClientRect().width / width < 4) {
      const hit = hitTestRegion(regions, origin.x, origin.y);
      if (hit) replace({ ...hit, active: !hit.active });
    } else {
      nextId.current++;
      change({ regions: [...regions, mask] });
    }
  }

  async function save(format: 'png' | 'jpg') {
    const target = canvas.current;
    if (!photo || !target || busy || renderFailed) return;
    const current = ++job.current;
    setBusy(true);
    try {
      const blob = await new Promise<Blob | null>(resolve => target.toBlob(resolve, format === 'jpg' ? 'image/jpeg' : 'image/png', 0.95));
      if (!blob) throw new Error();
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (current !== job.current) return;
      await browser.exportFile(`${photo.name.replace(/\.[^.]*$/, '')}.masked.${format}`, bytes);
      setMessage(en ? 'Check the copy in your downloads.' : '다운로드 폴더에서 사본을 확인하세요.');
    } catch {
      if (current === job.current) setMessage(en ? 'Could not save the copy. Try again.' : '사본을 저장하지 못했어요. 다시 시도하세요.');
    } finally {
      if (current === job.current) setBusy(false);
    }
  }

  return <div className="split-work fs-workspace">
    <section className="surface file-work fs-panel" aria-label={en ? 'Photo masking' : '사진 가리기'}
      onDragOver={event => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={event => { event.preventDefault(); void choose(event.dataTransfer.files); }}>
      <fieldset disabled={busy} style={{ minWidth: 0, border: 0, padding: 0, margin: 0, display: 'grid', gap: 16 }}>
        <div className={photo ? 'fs-source' : 'file-zone'} data-drag={dragging} style={photo ? row : undefined}>
          {photo ? <strong style={{ flex: '1 1 12rem', overflowWrap: 'anywhere' }}><bdi>{photo.name}</bdi> · {width} × {height}</strong> : <>
            <ToolArt kind="blur"/>
            <strong>{en ? 'Drop a photo here' : '사진 한 장을 끌어 놓으세요'}</strong>
            <p className="file-limits">JPG · PNG · WebP · {en ? 'Up to 32 MiB' : '최대 32 MiB'}</p>
          </>}
          <input ref={picker} type="file" hidden accept="image/jpeg,image/png,image/webp"
            onChange={event => { void choose(event.target.files); event.target.value = ''; }}/>
          <button type="button" className={photo ? 'chip-btn' : 'nuri-btn nuri-btn--primary'} onClick={() => picker.current?.click()}>
            <Icon name="upload" size={18}/>{photo ? (en ? 'Change photo' : '사진 변경') : (en ? 'Choose a photo' : '사진 선택')}
          </button>
        </div>
        {!photo ? <button type="button" className="text-action" onClick={() => {
          const sample = samplePhoto();
          open(sample.photo, sample.regions);
        }}><Icon name="play" size={16}/>{en ? 'Try a sample group photo' : '예시 단체 사진으로 해보기'}</button> : <>
          <div className="fs-controls" style={{ ...row, justifyContent: 'space-between' }}>
            <div role="group" aria-label={en ? 'Mask style' : '가림 방식'} style={row}>
              {(['mosaic', 'blur', 'solid'] as const).map((value, i) =>
                <button type="button" key={value} className="chip-btn" aria-pressed={style === value} onClick={() => change({ style: value })}>
                  {style === value && <Icon name="check" size={16}/>}{(en ? ['Mosaic', 'Blur', 'Solid'] : ['모자이크', '블러', '단색'])[i]}
                </button>)}
            </div>
            <div role="group" aria-label={en ? 'Mask shape' : '가림 모양'} style={row}>
              {(['rect', 'ellipse'] as const).map((value, i) =>
                <button type="button" key={value} className="chip-btn" aria-pressed={shape === value}
                  onClick={() => change({ shape: value, regions: regions.map(r => ({ ...r, shape: value })) })}>
                  {shape === value && <Icon name="check" size={16}/>}{(en ? ['Rectangle', 'Ellipse'] : ['사각형', '원형'])[i]}
                </button>)}
            </div>
          </div>
          <label className="fs-strength" style={row}>
            <Icon name="sliders" size={18}/>{en ? 'Strength' : '강도'}
            <input type="range" min={6} max={32} value={strength} disabled={style === 'solid'} style={{ flex: 1, minWidth: 64 }}
              onPointerDown={() => { sliderStart.current = edit; }}
              onPointerUp={() => { sliderStart.current = null; }}
              onPointerCancel={() => { sliderStart.current = null; }}
              onBlur={() => { sliderStart.current = null; }}
              onChange={event => adjustStrength(Number(event.target.value))}/>
            <output style={{ fontVariantNumeric: 'tabular-nums' }}>{strength}</output>
          </label>
          <div className="fs-stage" style={{ position: 'relative', margin: 'auto', width: `min(100%, ${width}px, ${60 * width / height}vh)` }}>
            <canvas ref={canvas} width={width} height={height} aria-label={en ? 'Masked photo preview' : '가림 사진 미리보기'}
              style={{ display: 'block', width: '100%', height: 'auto', touchAction: 'none', cursor: 'crosshair' }}
              onPointerDown={event => {
                if (busy || !event.isPrimary || event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                start.current = { ...point(event), pointer: event.pointerId };
              }}
              onPointerMove={event => draw(event, false)} onPointerUp={event => draw(event, true)}
              onLostPointerCapture={() => { start.current = null; setDraft(undefined); }}/>
            <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} width="100%" height="100%"
              style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
              {[...regions, ...(draft ? [draft] : [])].map(r =>
                <g key={r.id} fill="none" strokeDasharray={r.active ? undefined : '5 5'}>
                  {['#172735', '#fff'].map((color, i) => <rect key={color} x={r.x} y={r.y} width={r.w} height={r.h}
                    rx={r.shape === 'ellipse' ? r.w / 2 : 0} ry={r.shape === 'ellipse' ? r.h / 2 : 0}
                    stroke={color} strokeWidth={(r.id === focused || r === draft ? 5 : 3) - 2 * i} vectorEffect="non-scaling-stroke"/>)}
                </g>)}
            </svg>
          </div>
          {renderFailed && <p role="alert">{en ? 'Cannot render masks. Open a smaller photo.' : '가림 처리를 할 수 없어요. 더 작은 사진을 열어 주세요.'}</p>}
          <p className="file-limits" style={{ margin: 0 }}>{en ? 'Drag to draw. Click a face to show or hide it.' : '드래그해서 가리세요. 얼굴을 클릭하면 가림을 해제하거나 다시 가려요.'}</p>
          <div className="fs-actions" style={row}>
            <button id="fs-mask-0" type="button" className="chip-btn" onClick={addCentered}>{en ? 'Add mask (+)' : '가림 영역 추가 (+)'}</button>
            {DetectorClass && <button type="button" className="chip-btn" onClick={detect}>{en ? 'Detect faces' : '자동 얼굴 탐지'}</button>}
            <button type="button" className="chip-btn" disabled={history.length <= 1}
              onClick={() => { setHistory(h => h.slice(0, -1)); setMessage(''); }}>
              <Icon name="undo" size={16}/>{en ? 'Undo' : '실행 취소'}
            </button>
            <button type="button" className="chip-btn" disabled={!regions.length} onClick={() => change({ regions: [] })}>{en ? 'Clear all' : '모두 지우기'}</button>
          </div>
          {!!regions.length && <div className="fs-regions" style={{ display: 'grid', gap: 8, textAlign: 'start' }}>
            <strong aria-live="polite">{en ? 'Faces covered' : '가린 영역'} {regions.filter(r => r.active).length} / {regions.length}</strong>
            <p id="fs-keys" className="file-limits" style={{ margin: 0 }}>{en
              ? 'Focus a checkbox. Use arrows to move, Ctrl + arrows to resize, Shift for 10 px steps and Delete to remove.'
              : '체크박스에서 방향키로 이동, Ctrl + 방향키로 크기 변경, Shift로 10px씩 조절, Delete로 삭제하세요.'}</p>
            {regions.map(r => <div key={r.id} className="fs-region" style={row}>
              <label style={{ ...row, flex: '1 1 12rem' }}>
                <input type="checkbox" id={`fs-mask-${r.id}`} checked={r.active} aria-describedby="fs-keys"
                  aria-label={en ? `Cover region ${r.id}` : `영역 ${r.id} 가리기`}
                  onFocus={() => setFocused(r.id)} onBlur={() => setFocused(undefined)}
                  onKeyDown={event => adjust(event, r)} onChange={() => replace({ ...r, active: !r.active })}/>
                {en ? 'Mask' : '영역'} {r.id} · {r.active ? (en ? 'Show with consent' : '동의자 해제') : (en ? 'Mask again' : '다시 가리기')}
              </label>
              <small style={{ fontVariantNumeric: 'tabular-nums' }}>x {r.x} y {r.y} · {r.w} × {r.h}</small>
              <button type="button" className="chip-btn" onClick={() => remove(r.id)} aria-label={en ? `Delete mask ${r.id}` : `영역 ${r.id} 삭제`}>
                <Icon name="trash" size={16}/>{en ? 'Delete' : '삭제'}
              </button>
            </div>)}
          </div>}
          <div className="fs-export" style={row}>
            {(['png', 'jpg'] as const).map(format =>
              <button key={format} type="button" disabled={renderFailed || !regions.some(r => r.active)}
                className={format === 'png' ? 'nuri-btn nuri-btn--primary' : 'chip-btn'} onClick={() => save(format)}>
                <Icon name="download" size={18}/>{en ? `Save ${format.toUpperCase()} copy` : `${format.toUpperCase()} 사본 저장`}
              </button>)}
          </div>
        </>}
      </fieldset>
      <div role="status">{busy ? (en ? 'Processing…' : '처리 중…') : message}</div>
      {!DetectorClass && <p className="file-limits">{en ? 'Automatic detection is unavailable here. Manual masking works offline.' : '이 브라우저에서는 자동 탐지를 지원하지 않아요. 오프라인에서도 직접 드래그해 가릴 수 있어요.'}</p>}
      <p className="local-note inline-icon"><Icon name="shield"/>{en ? 'Your photo stays on this device. The original is unchanged.' : '사진은 이 기기에서만 처리하며 원본은 그대로 유지해요.'}</p>
    </section>
    <aside className="surface guide-aside">
      <h2 className="inline-icon"><Icon name="book"/>{en ? 'How to use' : '사용 방법'}</h2>
      <ol className="steps">{faceShieldInstructions(en).map(([title, body]) =>
        <li key={title}><div><strong>{title}</strong><p>{body}</p></div></li>)}</ol>
      <div className="caution">
        <strong className="inline-icon"><Icon name="alert" size={18}/>{en ? 'Before sharing' : '공유하기 전에'}</strong>
        <p>{en ? 'A mosaic or blur can leave features recognizable. Use a solid rectangle to cover sensitive details completely.' : '모자이크나 블러로도 얼굴을 알아볼 수 있어요. 민감한 부분은 단색 사각형으로 넉넉히 덮어 주세요.'}</p>
      </div>
    </aside>
  </div>;
}
