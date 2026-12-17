import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BrowserPlatformAdapter } from '@nuritools/core-sdk/browser';
import { Icon, ToolArt } from '@nuritools/ui';
import {
  computeDHashHex, exportCleanupCsv, exportCleanupJson, groupExactDuplicates,
  groupSimilarPhotos, topLargestFiles, type ScannedFile,
} from './tools/clean-space';

const browser = new BrowserPlatformAdapter();
const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 };
const numbers: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };
const maxFiles = 500;

export function cleanSpaceInstructions(en: boolean): [string, string][] {
  return en ? [
    ['Choose files', 'Select one folder or up to 500 files. They stay on this device.'],
    ['Compare matches', 'Exact matches share a size and SHA-256 digest. Compare similar photos side by side before deciding.'],
    ['Save the list', 'Download CSV for a spreadsheet or JSON for another tool. Review each candidate yourself.'],
  ] : [
    ['파일 선택', '폴더 하나나 파일을 최대 500개까지 선택하세요. 이 기기에서만 검사해요.'],
    ['결과 비교', '크기와 SHA-256 값이 같으면 완전 중복이에요. 유사 사진은 나란히 놓고 직접 비교하세요.'],
    ['목록 저장', '스프레드시트용 CSV나 다른 도구에서 쓸 JSON으로 저장하세요. 정리할 파일은 직접 확인해 주세요.'],
  ];
}

function size(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const i = Math.min(4, Math.floor(Math.log2(bytes) / 10));
  return `${(bytes / 1024 ** i).toFixed(1)} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][i]}`;
}

function landscape(width: number, sunset: boolean, offset: number): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = width * 0.75;
  const c = canvas.getContext('2d')!;
  c.scale(width / 800, width / 800);
  if (sunset) {
    c.translate(800, 0);
    c.scale(-1, 1);
  }
  const sky = c.createLinearGradient(0, 0, 0, 405);
  sky.addColorStop(0, sunset ? '#b05a66' : '#549bc4');
  sky.addColorStop(1, sunset ? '#ffce8e' : '#f5faf1');
  c.fillStyle = sky;
  c.fillRect(0, 0, 800, 600);
  c.fillStyle = '#fff1bd';
  c.beginPath();
  c.arc(595, sunset ? 268 : 145, 68, 0, Math.PI * 2);
  c.fill();
  function ridge(color: string, points: number[][]) {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, 600);
    for (const [x, y] of points) c.lineTo(x, y);
    c.lineTo(800, 600);
    c.fill();
  }
  ridge(sunset ? '#915561' : '#6497a4', [[0, 290], [145, 212], [209, 233], [345, 120], [638, 339], [800, 250]]);
  ridge(sunset ? '#593e54' : '#285d68', [[0, 163], [254, 308], [400, 348], [608, 380], [800, 320]]);
  c.fillStyle = sunset ? '#da8060' : '#4eafbe';
  c.fillRect(0, 380, 800, 220);
  c.fillStyle = '#ffffff80';
  for (let i = 0; i < 20; i++) c.fillRect(544 + Math.sin(i * 4) * 53, 384 + i * 11, 105 - i * 4, 3);
  c.translate(offset, 0);
  c.fillStyle = '#fffbea';
  c.beginPath();
  c.moveTo(393, 302);
  c.lineTo(393, 438);
  c.lineTo(310, 438);
  c.fill();
  c.fillStyle = '#923e28';
  c.fillRect(305, 445, 112, 13);
  const name = sunset ? 'sunset.jpg' : `lake-${width}.jpg`;
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(new File([blob], name, { type: blob.type }));
    else reject(new Error());
  }, 'image/jpeg', 0.93));
}

async function sampleFiles() {
  const trip = 'Lake trail itinerary\r\n09:30 Meet at the station\r\n11:00 Walk along the lake\r\n12:30 Picnic\r\n';
  return [
    new File([trip], 'itinerary.txt', { type: 'text/plain' }),
    new File([trip], 'itinerary (1).txt', { type: 'text/plain' }),
    await landscape(800, false, 0),
    await landscape(400, false, 8),
    await landscape(640, true, 0),
    new File([new Uint8Array(4 * 1024 ** 2)], 'backup.bin', { type: 'application/octet-stream' }),
  ];
}

async function inspectImage(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 9;
    canvas.height = 8;
    const c = canvas.getContext('2d')!;
    c.imageSmoothingQuality = 'high';
    c.fillStyle = 'white';
    c.fillRect(0, 0, 9, 8);
    c.drawImage(bitmap, 0, 0, 9, 8);
    const pixels = c.getImageData(0, 0, 9, 8).data;
    const luma = new Uint8Array(72);
    for (let i = 0; i < luma.length; i++) {
      const k = i * 4;
      luma[i] = Math.round(0.299 * pixels[k] + 0.587 * pixels[k + 1] + 0.114 * pixels[k + 2]);
    }
    return { width: bitmap.width, height: bitmap.height, dhash: computeDHashHex(luma) };
  } finally {
    bitmap.close();
  }
}

async function scanFile(file: File, id: number, signal: AbortSignal): Promise<ScannedFile> {
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  signal.throwIfAborted();
  const sha256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(file.name);
  const result = { id, name: file.name, path: file.webkitRelativePath || file.name, size: file.size, sha256, isImage };
  if (!isImage) return result;
  try {
    return { ...result, ...await inspectImage(file) };
  } catch {
    // Even corrupt or unsupported photos can still be compared byte for byte.
    return result;
  }
}

function Thumbnail({ file }: { file: File }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const image = ref.current!;
    image.src = url;
    return () => {
      image.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
  }, [file]);
  return <img ref={ref} alt="" loading="lazy" decoding="async" className="cs-thumb"
    style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'contain', display: 'block' }}/>;
}

export function CleanSpacePanel({ en }: { en: boolean }) {
  const folder = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const [sources, setSources] = useState<File[]>([]);
  const [files, setFiles] = useState<ScannedFile[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState(0);
  const [distance, setDistance] = useState(8);
  const exact = useMemo(() => groupExactDuplicates(files), [files]);
  const similar = useMemo(() => groupSimilarPhotos(files, distance), [files, distance]);
  const largest = useMemo(() => topLargestFiles(files), [files]);
  const summary = {
    fileCount: files.length, totalBytes: files.reduce((sum, f) => sum + f.size, 0),
    reclaimableBytes: [...exact, ...similar].reduce((sum, g) => sum + g.reclaimableBytes, 0),
    exactGroups: exact.length, similarGroups: similar.length, threshold: distance,
    skippedImages: files.filter(f => f.isImage && !f.dhash).length,
  };
  const tabs = en ? ['Exact duplicates', 'Similar photos', 'Largest 20'] : ['완전 중복', '유사 사진', '대용량 Top 20'];
  const groups = tab === 0 ? exact : similar;
  const loaded = files.length > 0;
  useEffect(() => () => active.current?.abort(), []);

  function cancel() {
    active.current?.abort();
    active.current = null;
    setProgress(undefined);
    setMessage(en ? 'Scan cancelled.' : '검사를 취소했어요.');
  }

  async function scan(selection?: FileList) {
    if (active.current || selection?.length === 0) return;
    if (selection && selection.length > maxFiles) {
      setMessage(en ? 'Choose up to 500 files at once.' : '한 번에 최대 500개까지 선택하세요.');
      return;
    }
    if (!globalThis.crypto?.subtle) {
      setMessage(en ? 'SHA-256 is unavailable. Open this tool over HTTPS or localhost.' : 'SHA-256을 사용할 수 없어요. HTTPS 또는 localhost에서 열어 주세요.');
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setProgress({ done: 0, total: selection?.length ?? 6 });
    setFiles([]);
    setSources([]);
    setMessage('');
    try {
      const inputs = selection ? Array.from(selection) : await sampleFiles();
      const results: ScannedFile[] = [];
      for (const [id, file] of inputs.entries()) {
        signal.throwIfAborted();
        results.push(await scanFile(file, id, signal));
        signal.throwIfAborted();
        setProgress({ done: id + 1, total: inputs.length });
      }
      setSources(inputs);
      setFiles(results);
      setDistance(8);
      setTab(0);
    } catch {
      if (!signal.aborted) setMessage(en ? 'Cannot read this selection. Check access and try smaller files.' : '파일을 읽지 못했어요. 접근 권한을 확인하거나 더 작은 파일로 시도하세요.');
    } finally {
      if (active.current === controller) {
        active.current = null;
        setProgress(undefined);
      }
    }
  }

  function select(event: React.ChangeEvent<HTMLInputElement>) {
    if (event.target.files) void scan(event.target.files);
    event.target.value = '';
  }

  async function save(format: 'csv' | 'json') {
    try {
      const content = format === 'csv' ? '\ufeff' + exportCleanupCsv(exact, similar) : exportCleanupJson(summary, exact, similar);
      await browser.exportFile(`cleanup.${format}`, new TextEncoder().encode(content));
      setMessage(en ? 'Check the list in your downloads.' : '다운로드 폴더에서 목록을 확인하세요.');
    } catch {
      setMessage(en ? 'Could not save the list. Try again.' : '목록을 저장하지 못했어요. 다시 시도하세요.');
    }
  }

  return <div className="split-work cs-workspace">
    <section className="surface file-work cs-panel" aria-label={en ? 'File comparison' : '파일 비교'}
      style={{ minWidth: 0, display: 'grid', gap: 16 }}>
      <input ref={folder} type="file" hidden multiple {...{ webkitdirectory: '' }} onChange={select}/>
      <input ref={picker} type="file" hidden multiple onChange={select}/>
      {!progress && <>
        <div className={loaded ? 'cs-source' : 'file-zone'} style={loaded ? row : undefined}>
          {!loaded && <>
            <ToolArt kind="space"/>
            <strong>{en ? 'Compare files on this device' : '이 기기의 파일을 비교하세요'}</strong>
            <p className="file-limits">{en ? 'One folder or up to 500 files per scan' : '폴더 또는 파일 선택 · 한 번에 최대 500개'}</p>
          </>}
          <div className="cs-choose" style={{ ...row, justifyContent: 'center' }}>
            <button type="button" className={loaded ? 'chip-btn' : 'nuri-btn nuri-btn--primary'} onClick={() => folder.current?.click()}>
              <Icon name="folder" size={18}/>{en ? 'Choose folder' : '폴더 선택'}
            </button>
            <button type="button" className="chip-btn" onClick={() => picker.current?.click()}>
              <Icon name="upload" size={18}/>{en ? 'Choose files' : '파일 선택'}
            </button>
          </div>
          {loaded && <button type="button" className="text-action" onClick={() => { setFiles([]); setSources([]); setMessage(''); }}>
            <Icon name="close" size={16}/>{en ? 'Clear results' : '결과 지우기'}
          </button>}
        </div>
        {!loaded && <button type="button" className="text-action" onClick={() => scan()}>
          <Icon name="play" size={16}/>{en ? 'Try sample duplicates and similar photos' : '예시 중복·유사 사진 세트로 해보기'}
        </button>}
      </>}
      {progress && <div className="cs-progress" style={row}>
        <label style={{ ...row, flex: '1 1 12rem', ...numbers }}>
          {en ? 'Scanning' : '검사 중'} {progress.done} / {progress.total}
          <progress max={progress.total} value={progress.done} style={{ flex: 1, minWidth: 64 }}/>
        </label>
        <button type="button" className="chip-btn" onClick={cancel}><Icon name="stop" size={16}/>{en ? 'Cancel' : '취소'}</button>
      </div>}
      <div role="status" style={{ overflowWrap: 'anywhere', display: message ? 'block' : 'contents' }}>{message}</div>
      {loaded && <>
        <dl className="cs-summary" aria-live="polite" style={{ ...numbers, display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(7rem, 100%), 1fr))', textAlign: 'start', margin: 0, gap: 12 }}>
          {[
            [en ? 'Files scanned' : '스캔 파일 수', summary.fileCount],
            [en ? 'Total size' : '전체 용량', size(summary.totalBytes)],
            [en ? 'Potential savings' : '절약 가능 용량', size(summary.reclaimableBytes)],
            [en ? 'Exact groups' : '중복 그룹', exact.length],
            [en ? 'Similar groups' : '유사 사진 그룹', similar.length],
          ].map(([label, value]) => <div key={label}><dt><small>{label}</small></dt>
            <dd style={{ margin: 0 }}><strong>{value}</strong></dd></div>)}
        </dl>
        <p className="file-limits" style={{ margin: 0, textAlign: 'start' }}>{en
          ? 'Potential savings include similar photos. Each file counts once.'
          : '유사 사진 후보까지 포함한 예상치예요. 같은 파일은 한 번만 계산해요.'}</p>
        {summary.skippedImages > 0 && <p className="file-limits">{en
          ? `${summary.skippedImages} images could not be decoded. Only exact matches were checked for these files.`
          : `사진 ${summary.skippedImages}개는 열 수 없어 완전 중복만 확인했어요.`}</p>}
        <div className="cs-tabs" role="tablist" aria-label={en ? 'Scan results' : '검사 결과'} style={row}>
          {tabs.map((name, i) => <button key={i} type="button" className="chip-btn" role="tab"
            id={`cs-tab-${i}`} aria-selected={tab === i} tabIndex={tab === i ? 0 : -1} aria-controls="cs-results"
            onClick={() => setTab(i)} onKeyDown={event => {
              const next = event.key === 'ArrowRight' ? (i + 1) % 3 : event.key === 'ArrowLeft' ? (i + 2) % 3
                : event.key === 'Home' ? 0 : event.key === 'End' ? 2 : undefined;
              if (next === undefined) return;
              event.preventDefault();
              setTab(next);
              document.getElementById(`cs-tab-${next}`)?.focus();
            }}>
            {tab === i && <Icon name="check" size={16}/>}{name}
          </button>)}
        </div>
        <div id="cs-results" className="cs-results" role="tabpanel" tabIndex={0} aria-labelledby={`cs-tab-${tab}`}
          style={{ display: 'grid', minWidth: 0, gap: 16, overflowWrap: 'anywhere', textAlign: 'start' }}>
          {tab === 1 && <>
            <label className="cs-threshold" style={row}>
              {en ? 'Allowed difference' : '유사도 기준 · 허용 차이'}
              <input type="range" min={0} max={14} value={distance} onChange={event => setDistance(Number(event.target.value))}
                style={{ flex: 1, minWidth: 64 }}/>
              <output style={numbers}>{distance} / 64</output>
            </label>
            <p className="file-limits" style={{ margin: 0 }}>{en
              ? 'Lower values are stricter. A group can include photos linked by intermediate matches.'
              : '값이 작을수록 더 비슷한 사진만 찾아요. 중간 사진을 통해 이어지는 사진도 한 그룹으로 묶어요.'}</p>
          </>}
          {tab === 2 ? <ol className="cs-largest" style={{ margin: 0, paddingInlineStart: '2em', ...numbers }}>
            {largest.map(file => <li key={file.id}>
              <div style={{ ...row, paddingBlock: 8 }}><bdi style={{ flex: '1 1 10rem' }}>{file.path}</bdi><strong>{size(file.size)}</strong></div>
            </li>)}
          </ol> : groups.length === 0 ? <p>{tab === 0
            ? (en ? 'No exact duplicates found.' : '완전히 중복된 파일이 없어요.')
            : (en ? 'No similar photos at this threshold.' : '이 기준에 맞는 유사 사진이 없어요.')}</p>
            : groups.map((group, index) => <section key={group.key} className="cs-group" style={{ display: 'grid', minWidth: 0, gap: 12 }}>
              <h3 style={{ ...row, ...numbers, justifyContent: 'space-between', margin: 0 }}>
                <span>{en ? 'Group' : '그룹'} {index + 1} · {tab === 0 ? 'SHA-256' : 'dHash'}</span>
                <small>{en ? 'Potential savings' : '절약 가능'} {size(group.reclaimableBytes)}</small>
              </h3>
              <div className={tab === 1 ? 'cs-comparison' : 'cs-files'} style={{
                display: 'grid', gap: 12, gridTemplateColumns: tab === 1 ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
              }}>
                {group.items.map(file => <div key={file.id} className="cs-file" data-keep={file.id === group.keepId}
                  style={{ ...row, alignContent: 'start', minWidth: 0 }}>
                  {tab === 1 && <Thumbnail file={sources[file.id]}/>}
                  <strong className="inline-icon">{file.id === group.keepId
                    ? <><Icon name="check" size={16}/>{en ? 'Recommended to keep' : '원본 보존 추천'}</>
                    : (en ? 'Review candidate' : '정리 후보')}</strong>
                  <bdi style={{ flex: '1 1 12rem' }}>{file.path}</bdi>
                  <small style={numbers}>{file.width && file.height ? `${file.width} × ${file.height} · ` : ''}{size(file.size)}</small>
                </div>)}
              </div>
            </section>)}
        </div>
        <div className="cs-export" style={row}>
          <button type="button" className="nuri-btn nuri-btn--primary" onClick={() => save('csv')}>
            <Icon name="download" size={18}/>{en ? 'Save cleanup list as CSV' : '정리 목록 CSV 저장'}
          </button>
          <button type="button" className="chip-btn" onClick={() => save('json')}>
            <Icon name="download" size={18}/>{en ? 'Save JSON' : 'JSON 저장'}
          </button>
        </div>
      </>}
      <p className="local-note inline-icon"><Icon name="shield"/>{en
        ? 'Your browser checks selected files locally. It never deletes files from disk or moves them to the Trash.'
        : '브라우저에서 선택한 파일만 로컬로 검사해요. 디스크의 파일을 삭제하거나 휴지통으로 보내지 않아요.'}</p>
    </section>
    <aside className="surface guide-aside">
      <h2 className="inline-icon"><Icon name="book"/>{en ? 'How to use' : '사용 방법'}</h2>
      <ol className="steps">{cleanSpaceInstructions(en).map(([title, body]) =>
        <li key={title}><div><strong>{title}</strong><p>{body}</p></div></li>)}</ol>
      <div className="caution">
        <strong className="inline-icon"><Icon name="alert" size={18}/>{en ? 'Before cleanup' : '정리하기 전에'}</strong>
        <p>{en ? 'Similar photos may capture different moments. We recommend the largest resolution, then the largest file. Check expressions and focus yourself.'
          : '비슷해도 다른 순간일 수 있어요. 해상도가 높고, 해상도가 같으면 용량이 큰 사진을 추천해요. 표정과 초점은 직접 확인하세요.'}</p>
        <p>{en ? 'Reports include names and relative paths. Check before sharing.' : '저장한 목록에는 파일명과 상대 경로가 포함돼요. 공유 전 확인하세요.'}</p>
      </div>
    </aside>
  </div>;
}
