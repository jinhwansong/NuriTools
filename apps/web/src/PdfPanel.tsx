import React, { useEffect, useRef, useState } from 'react';
import { BrowserPlatformAdapter } from '@nuritools/core-sdk/browser';
import { MAX_SPLIT_PAGES, parsePageRanges, PdfError, type PdfErrorCode, type Rotation } from '@nuritools/pdf-core';
import { Icon, ToolArt } from '@nuritools/ui';
import type { PdfInput, PdfReply, PdfRequest } from './pdf-worker';
import type { PdfThumbSession } from './pdf-thumbs';
import './pdf.css';

const browser = new BrowserPlatformAdapter();
const AUTO_THUMB_MAX_PAGES = 24;
type PageRow = { pageIndex: number; keep: boolean; rotateDelta: Rotation };
type Problem = Extract<PdfReply, { error: unknown }>['error'] | 'download';

export function pdfInstructions(en: boolean): [string, string][] {
  return en ? [
    ['Choose a task', 'Open one PDF to edit pages or choose two or more to merge. You can try the samples first.'],
    ['Arrange the pages', 'Uncheck pages to leave them out. Use the arrows to move pages or files up and down.'],
    ['Save a copy', 'Open the download and check the page order and rotation. To split a file, save each range separately.'],
  ] : [
    ['작업 선택', '한 파일의 쪽을 정리하거나 여러 PDF를 합칠 수 있어요. 예시 파일로 먼저 해보세요.'],
    ['순서 정리', '빼고 싶은 쪽은 선택을 해제하세요. 화살표로 쪽이나 파일을 위아래로 옮길 수 있어요.'],
    ['사본 저장', '내려받은 사본의 순서와 방향을 확인하세요. 파일을 나누려면 범위별로 사본을 저장하세요.'],
  ];
}

function message(code: Problem, en: boolean) {
  if (code === 'single') return en ? 'Choose one PDF to edit.' : '페이지를 정리할 PDF 한 개만 선택하세요.';
  if (code === 'download') return en ? 'Could not start the download. Try saving again.' : '다운로드를 시작하지 못했습니다. 다시 저장하세요.';
  if (code === 'unreadable') return en ? 'Save the file on this device and try again.' : '기기에 파일을 내려받은 뒤 다시 선택하세요.';
  if (code === 'offline') return en ? 'You appear to be offline and this PDF module is not cached yet. Connect briefly, reload once, and try again.' : '현재 오프라인 상태이며 PDF 처리 모듈이 기기에 저장되지 않았습니다. 인터넷에 잠시 연결해 새로고침한 뒤 다시 시도해 주세요.';
  if (code === 'failed') return en ? 'Could not process the PDF. Try again.' : 'PDF를 처리하지 못했습니다. 다시 시도하세요.';
  if (!en) return new PdfError(code).message;
  const errors: Record<PdfErrorCode, string> = {
    invalid: 'This PDF is damaged or unsupported. Choose another file.',
    encrypted: 'Password-protected PDFs are not supported.',
    signed: 'Digitally signed PDFs are not supported.',
    oversized: 'Choose PDFs up to 32 MiB each.',
    total: 'Keep the combined size within 96 MiB.',
    count: 'Choose 2 to 20 PDFs to merge.',
    range: 'Enter page numbers or ranges such as 1-3, 5.',
    bounds: 'Use page numbers from the original PDF.',
    empty: 'Select at least one page to save.',
    rotation: 'Use a rotation of 0°, 90°, 180° or 270°.',
    splitCount: 'Choose a PDF with 2 to 100 pages to split into a ZIP.',
  };
  return errors[code];
}

function moved<T>(rows: T[], index: number, step: number) {
  const copy = rows.slice();
  const next = index + step;
  [copy[index], copy[next]] = [copy[next], copy[index]];
  return copy;
}

function MoveButtons({ en, name, index, count, move }: {
  en: boolean; name: string; index: number; count: number; move: (step: number) => void;
}) {
  return <>{[-1, 1].map(step => {
    const up = step === -1;
    const label = en ? `Move ${name} ${up ? 'up' : 'down'}` : `${name} ${up ? '위로' : '아래로'} 이동`;
    return <button key={step} type="button" className="chip-btn pdf-icon" aria-label={label} title={label}
      disabled={up ? index === 0 : index === count - 1} onClick={() => move(step)}>
      <span className={up ? 'pdf-up' : undefined}><Icon name="down"/></span>
    </button>;
  })}</>;
}

function turn(angle: number): Rotation {
  return (angle % 360) as Rotation;
}

function PdfPageThumb({ pageIndex, rotateDelta, thumb, ready, rootRef, onVisible }: {
  pageIndex: number;
  rotateDelta: Rotation;
  thumb: string | null | undefined;
  ready: boolean;
  rootRef: React.RefObject<HTMLOListElement | null>;
  onVisible: (pageIndex: number) => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const onVisibleRef = useRef(onVisible);
  onVisibleRef.current = onVisible;

  useEffect(() => {
    if (!ready || thumb !== undefined) return;
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      onVisibleRef.current(pageIndex);
      return;
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          observer.disconnect();
          onVisibleRef.current(pageIndex);
        }
      },
      { root: rootRef.current, rootMargin: '160px 0px', threshold: 0.01 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageIndex, ready, thumb, rootRef]);

  return (
    <span className="pdf-thumb" ref={ref} aria-hidden="true" data-loaded={thumb ? 'true' : 'false'}>
      {thumb ? (
        <img
          src={thumb}
          alt=""
          decoding="async"
          style={rotateDelta ? { transform: `rotate(${rotateDelta}deg)` } : undefined}
        />
      ) : (
        <Icon name="document" size={20}/>
      )}
    </span>
  );
}

export function PdfPanel({ en }: { en: boolean }) {
  const [merge, setMerge] = useState(false);
  const [source, setSource] = useState<PdfInput>();
  const [files, setFiles] = useState<(PdfInput & { id: number })[]>([]);
  const [rows, setRows] = useState<PageRow[]>([]);
  const [range, setRange] = useState('');
  const [strip, setStrip] = useState(true);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState<PdfRequest['action']>();
  const [problem, setProblem] = useState<Problem>();
  const [saved, setSaved] = useState('');
  const [position, setPosition] = useState<{ name: string; number: number }>();
  const [showThumbs, setShowThumbs] = useState(true);
  const [thumbs, setThumbs] = useState<Record<number, string | null>>({});
  const [thumbSessionReady, setThumbSessionReady] = useState(false);
  const running = useRef<Worker | null>(null);
  const thumbSession = useRef<PdfThumbSession | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const loaded = merge ? files.length > 0 : !!source;
  const total = files.reduce((sum, item) => sum + item.file.size, 0);
  const count = merge ? files.reduce((sum, item) => sum + item.info.pageCount, 0) : rows.filter(row => row.keep).length;
  const pageCount = (n: number) => en ? `${n} ${n === 1 ? 'page' : 'pages'}` : `${n}쪽`;
  const size = (n: number) => n < 1024 * 1024 ? `${Math.ceil(n / 1024)} KiB` : `${(n / 1024 / 1024).toFixed(1)} MiB`;
  const rangeError = problem === 'range' || problem === 'bounds';
  const pendingRange = !merge && range.trim() !== '';

  function stop() {
    running.current?.terminate();
    running.current = null;
  }
  useEffect(() => stop, []);

  useEffect(() => {
    if (merge || !source || !showThumbs) {
      thumbSession.current?.destroy();
      thumbSession.current = null;
      setThumbSessionReady(false);
      setThumbs({});
      return;
    }
    let active = true;
    const controller = new AbortController();
    setThumbs({});
    setThumbSessionReady(false);
    import('./pdf-thumbs')
      .then(({ openPdfThumbSession }) => openPdfThumbSession(source.file, controller.signal))
      .then(session => {
        if (!active || !session) {
          session?.destroy();
          return;
        }
        thumbSession.current = session;
        setThumbSessionReady(true);
      })
      .catch(() => {
        // Silently fall back to icon badges if PDF.js fails to load or render.
      });
    return () => {
      active = false;
      controller.abort();
      thumbSession.current?.destroy();
      thumbSession.current = null;
      setThumbSessionReady(false);
      setThumbs({});
    };
  }, [source, merge, showThumbs]);

  function requestThumb(pageIndex: number) {
    const session = thumbSession.current;
    if (!session) return;
    void session.renderPage(pageIndex).then(url => {
      if (thumbSession.current !== session) return;
      setThumbs(previous => (pageIndex in previous ? previous : { ...previous, [pageIndex]: url }));
    });
  }

  function clearNotice() {
    setProblem(undefined);
    setSaved('');
    setPosition(undefined);
  }

  function cancel() {
    stop();
    clearNotice();
    setBusy(undefined);
    setDrag(false);
  }

  function reset() {
    cancel();
    if (merge) setFiles([]);
    else {
      setSource(undefined);
      setRows([]);
      setRange('');
    }
  }

  function run(request: PdfRequest) {
    if (running.current) return;
    clearNotice();
    setBusy(request.action);
    try {
      const worker = new Worker(new URL('./pdf-worker.ts', import.meta.url), { type: 'module' });
      running.current = worker;
      worker.onerror = worker.onmessageerror = () => {
        if (worker !== running.current) return;
        cancel();
        setProblem('failed');
      };
      worker.onmessage = async ({ data }: MessageEvent<PdfReply>) => {
        if (worker !== running.current) return;
        if ('error' in data) setProblem(data.error);
        else if ('inputs' in data) {
          if (merge) {
            const additions = data.inputs.map(item => ({ ...item, id: nextId.current++ }));
            setFiles(previous => [...previous, ...additions]);
          } else {
            const item = data.inputs[0];
            setSource(item);
            setRange('');
            setShowThumbs(item.info.pageCount <= AUTO_THUMB_MAX_PAGES);
            setRows(item.info.pageRotations.map((_, pageIndex) => ({ pageIndex, keep: true, rotateDelta: 0 })));
          }
          requestAnimationFrame(() => summaryRef.current?.focus());
        } else {
          try {
            await browser.exportFile(data.result.fileName, data.result.data);
            if (worker === running.current) setSaved(data.result.fileName);
          } catch {
            if (worker === running.current) setProblem('download');
          }
        }
        if (worker === running.current) {
          stop();
          setBusy(undefined);
        }
      };
      worker.postMessage(request);
    } catch {
      cancel();
      setProblem('failed');
    }
  }

  function choose(list?: FileList) {
    setDrag(false);
    if (list && !list.length) return;
    run({ action: 'inspect', files: list ? Array.from(list) : undefined, merge,
      existingCount: merge ? files.length : 0, existingBytes: merge ? total : 0 });
  }

  function updateRows(next: PageRow[]) {
    clearNotice();
    setRows(next);
  }

  function applyRange() {
    try {
      const selection = parsePageRanges(range, rows.length);
      const byIndex = new Map(rows.map(row => [row.pageIndex, row]));
      const selected = selection.map(index => {
        const row = byIndex.get(index)!;
        byIndex.delete(index);
        return { ...row, keep: true };
      });
      updateRows([...selected, ...Array.from(byIndex.values(), row => ({ ...row, keep: false }))]);
      setRange('');
    } catch (error) {
      setSaved('');
      setProblem(error instanceof PdfError ? error.code : 'range');
    }
  }

  function save() {
    if (merge) run({ action: 'merge', files: files.map(item => item.file), stripMetadata: strip });
    else if (source) run({ action: 'edit', file: source.file, stripMetadata: strip,
      plan: rows.filter(row => row.keep).map(({ pageIndex, rotateDelta }) => ({ pageIndex, rotateDelta })) });
  }

  function splitToZip() {
    if (!source) return;
    const plan = rows.filter(row => row.keep).map(({ pageIndex, rotateDelta }) => ({ pageIndex, rotateDelta }));
    if (plan.length < 2 || plan.length > MAX_SPLIT_PAGES) return;
    run({ action: 'split', file: source.file, plan, stripMetadata: strip });
  }

  const modeLabel = en ? 'PDF task' : 'PDF 작업';
  const summary = merge
    ? `${en ? `${files.length} PDF${files.length === 1 ? '' : 's'}` : `PDF ${files.length}개`} · ${pageCount(count)} · ${size(total)}`
    : (en ? `${count} of ${rows.length} pages selected` : `전체 ${rows.length}쪽 중 ${count}쪽 선택`);
  return <div className="split-work pdf-workspace">
    <section className="surface file-work pdf-panel" aria-label={modeLabel}>
      <div className="pdf-modes" role="group" aria-label={modeLabel}>
        {[false, true].map(isMerge => <button type="button" key={String(isMerge)} className="chip-btn"
          aria-pressed={merge === isMerge} onClick={() => { if (merge !== isMerge) { cancel(); setMerge(isMerge); } }}>
          {isMerge ? (en ? 'Merge PDFs' : 'PDF 합치기') : (en ? 'Split, rotate & delete' : '페이지 정리 (나누기·회전·삭제)')}
        </button>)}
      </div>

      <fieldset disabled={!!busy} aria-label={modeLabel}>
        {(!loaded || merge) && <div className={loaded ? 'pdf-add' : 'file-zone'} data-drag={drag}
          onDragOver={event => { event.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={event => { event.preventDefault(); choose(event.dataTransfer.files); }}>
          {!loaded && <>
            <ToolArt kind="pdf"/>
            <strong>{merge ? (en ? 'Drop PDFs here' : '합칠 PDF를 끌어 놓으세요') : (en ? 'Drop one PDF here' : 'PDF 한 개를 끌어 놓으세요')}</strong>
          </>}
          <p className="file-limits">{merge
            ? (en ? '2–20 files · 32 MiB each · 96 MiB total' : '2~20개 · 파일당 32 MiB · 합계 96 MiB')
            : (en ? 'Up to 32 MiB' : '최대 32 MiB')}</p>
          <input type="file" ref={picker} multiple={merge} accept=".pdf,application/pdf" hidden
            onChange={event => { if (event.target.files) choose(event.target.files); event.target.value = ''; }}/>
          <button type="button" className={loaded ? 'chip-btn' : 'nuri-btn nuri-btn--primary'} onClick={() => picker.current?.click()}>
            <Icon name="upload" size={18}/>{loaded ? (en ? 'Add files' : '파일 더 추가') : (en ? 'Choose files' : '파일 선택')}
          </button>
        </div>}
        {!loaded && <button type="button" className="text-action" onClick={() => choose()}>
          <Icon name="play" size={16}/>{merge ? (en ? 'Try two sample PDFs' : '예시 PDF 2개로 해보기') : (en ? 'Try a sample PDF' : '예시 PDF로 해보기')}
        </button>}
        {loaded && <div className="pdf-editor">
          <div ref={summaryRef} tabIndex={-1} className="pdf-summary">
            {!merge && <strong className="inline-icon"><Icon name="document"/><bdi>{source?.file.name}</bdi></strong>}
            <strong aria-live="polite">{summary}</strong>
          </div>
          {merge ? <>
            <ol className="pdf-list" aria-label={en ? 'File order' : '파일 순서'}>
              {files.map(({ file, info, id }, index) => {
                const name = `${index + 1}. ${file.name}`;
                const remove = en ? `Remove ${name}` : `${name} 목록에서 삭제`;
                return <li key={id}>
                  <div className="pdf-filename"><strong>{index + 1}. <bdi>{file.name}</bdi></strong>
                    <p>{pageCount(info.pageCount)} · {size(file.size)}</p>
                  </div>
                  <div className="pdf-actions">
                    <MoveButtons en={en} name={name} index={index} count={files.length}
                      move={step => {
                        clearNotice();
                        setFiles(moved(files, index, step));
                        setPosition({ name: file.name, number: index + step + 1 });
                      }}/>
                    <button type="button" className="chip-btn pdf-icon" title={remove} aria-label={remove}
                      onClick={() => { clearNotice(); setFiles(files.filter(item => item.id !== id)); }}><Icon name="trash" size={18}/></button>
                  </div>
                </li>;
              })}
            </ol>
            {files.length < 2 && <p>{en ? 'Add another PDF to merge.' : '합칠 PDF를 하나 더 추가하세요.'}</p>}
          </> : source && <>
            <div className="pdf-range">
              <label htmlFor="pdf-range">{en ? 'Original page numbers' : '원본 쪽 번호'}</label>
              <div className="pdf-actions">
                <input id="pdf-range" value={range} placeholder="1-2, 3" aria-invalid={rangeError}
                  aria-describedby={rangeError ? 'pdf-range-help pdf-range-error' : 'pdf-range-help'}
                  onChange={event => { clearNotice(); setRange(event.target.value); }}
                  onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); applyRange(); } }}/>
                <button type="button" className="chip-btn" onClick={applyRange}>{en ? 'Apply range' : '범위 적용'}</button>
              </div>
              <p id="pdf-range-help">{en ? 'Try 3-2, 1. Pages follow your order. Repeated numbers count once.'
                : '3-2, 1처럼 거꾸로도 쓸 수 있어요. 입력한 순서대로 각 쪽을 한 번만 넣습니다.'}</p>
              {rangeError && <p id="pdf-range-error" role="alert">{message(problem, en)}</p>}
            </div>
            <div className="pdf-actions">
              <button type="button" className="chip-btn" onClick={() => updateRows(rows.map(row => ({ ...row, keep: true })))}>
                {en ? 'Select all' : '모두 선택'}
              </button>
              <button type="button" className="chip-btn"
                onClick={() => updateRows(rows.map(row => ({ ...row, rotateDelta: turn(row.rotateDelta + 90) })))}>
                <Icon name="refresh" size={18}/>{en ? 'Rotate all 90°' : '모두 90° 회전'}
              </button>
              <button type="button" className="chip-btn pdf-thumb-toggle" aria-pressed={showThumbs}
                onClick={() => setShowThumbs(value => !value)}>
                <Icon name="photo" size={18}/>
                {showThumbs
                  ? (en ? 'Hide previews' : '미리보기 숨기기')
                  : (en ? 'Show previews' : '미리보기 보기')}
              </button>
            </div>
            <ol className="pdf-list" ref={listRef} aria-label={en ? 'Page order' : '쪽 순서'}>
              {rows.map((row, index) => {
                const name = en ? `Page ${row.pageIndex + 1}` : `${row.pageIndex + 1}쪽`;
                const angle = turn(source.info.pageRotations[row.pageIndex] + row.rotateDelta);
                const rotate = en ? `Rotate ${name} clockwise 90°` : `${name} 시계 방향으로 90° 회전`;
                const change = (patch: Partial<PageRow>) => updateRows(rows.map(item => item === row ? { ...item, ...patch } : item));
                return <li key={row.pageIndex} data-keep={row.keep}>
                  <label className="pdf-check">
                    <input type="checkbox" checked={row.keep} aria-label={en ? `Keep ${name}` : `${name} 포함`}
                      onChange={event => change({ keep: event.target.checked })}/>
                    {showThumbs && (
                      <PdfPageThumb
                        pageIndex={row.pageIndex}
                        rotateDelta={row.rotateDelta}
                        thumb={thumbs[row.pageIndex]}
                        ready={thumbSessionReady}
                        rootRef={listRef}
                        onVisible={requestThumb}
                      />
                    )}
                    <strong>{name}</strong>
                    <span className="pdf-angle"><span style={{ transform: `rotate(${angle}deg)` }}><Icon name="document" size={18}/></span>{angle}°</span>
                  </label>
                  <div className="pdf-actions">
                    <button type="button" className="chip-btn" aria-label={rotate} title={rotate}
                      onClick={() => change({ rotateDelta: turn(row.rotateDelta + 90) })}>
                      <Icon name="refresh" size={18}/>+90°
                    </button>
                    <MoveButtons en={en} name={name} index={index} count={rows.length}
                      move={step => {
                        updateRows(moved(rows, index, step));
                        setPosition({ name, number: index + step + 1 });
                      }}/>
                  </div>
                </li>;
              })}
            </ol>
            {!count && <p role="alert">{message('empty', en)}</p>}
          </>}
          <label className="pdf-check">
            <input type="checkbox" checked={strip} onChange={event => { clearNotice(); setStrip(event.target.checked); }}/>
            {en ? 'Remove basic properties such as author' : '작성자 등 기본 속성도 함께 지우기'}
          </label>
          {pendingRange && <p>{en ? 'Apply or clear the range before saving.' : '저장하기 전에 입력한 범위를 적용하거나 지우세요.'}</p>}
          <button type="button" className="nuri-btn nuri-btn--primary" disabled={merge ? files.length < 2 : !count || pendingRange || rangeError} onClick={save}>
            <Icon name="download"/>
            {merge ? (en ? (files.length < 2 ? 'Merge and save' : `Merge and save ${files.length} PDFs`) : `${files.length}개 PDF 합쳐서 저장`)
              : (en ? `Save a new PDF (${pageCount(count)})` : `새 PDF 사본 저장 (${count}쪽)`)}
          </button>
          {!merge && source && source.info.pageCount >= 2 && (
            <div className="pdf-extra-actions">
              {count <= MAX_SPLIT_PAGES ? (
                <button type="button" className="chip-btn pdf-split-zip"
                  disabled={count < 2 || pendingRange || rangeError} onClick={splitToZip}>
                  <Icon name="pdf" size={18}/>
                  {en ? `Split ${count} selected pages into ZIP` : `선택한 ${count}쪽 개별 PDF로 나누기 (ZIP)`}
                </button>
              ) : (
                <p className="file-limits">{en
                  ? `Split to ZIP supports 2–${MAX_SPLIT_PAGES} selected pages at a time. Select ${MAX_SPLIT_PAGES} or fewer pages above to split into a ZIP.`
                  : `개별 PDF(ZIP) 분할은 한 번에 2~${MAX_SPLIT_PAGES}쪽까지 지원합니다. 위에서 ${MAX_SPLIT_PAGES}쪽 이하로 선택하면 ZIP으로 나눌 수 있어요.`}</p>
              )}
            </div>
          )}
        </div>}
      </fieldset>
      {problem && !rangeError && <p role="alert">{message(problem, en)}</p>}
      <div role="status" aria-live="polite">
        {busy && (busy === 'inspect'
          ? (en ? 'Checking PDFs…' : 'PDF를 확인하고 있습니다…')
          : busy === 'split'
            ? (en ? 'Splitting selected pages into a ZIP…' : '선택한 쪽을 개별 PDF(ZIP)로 나누고 있습니다…')
            : (en ? 'Preparing the copy…' : '사본을 만들고 있습니다…'))}
        {saved && <p>{en ? 'Saved to your browser Downloads folder:' : '브라우저 기본 다운로드 폴더에 저장했습니다:'} <bdi>{saved}</bdi></p>}
        {position && <p><bdi>{position.name}</bdi>{en ? ` moved to position ${position.number}.` : ` 순서를 ${position.number}번째로 옮겼습니다.`}</p>}
      </div>
      {(busy || loaded) && <button type="button" className="text-action" onClick={busy ? cancel : reset}>
        {busy ? (en ? 'Cancel' : '취소') : merge ? (en ? 'Clear list' : '목록 비우기') : (en ? 'Choose another file' : '다른 파일 선택')}
      </button>}
      <p className="local-note inline-icon"><Icon name="shield"/>{en ? 'Files stay on this device. Originals are unchanged.' : '서버에 파일을 보내지 않으며 원본은 그대로 유지됩니다.'}</p>
    </section>
    <aside className="surface guide-aside">
      <h2 className="inline-icon"><Icon name="book"/>{en ? 'How to use' : '사용 방법'}</h2>
      <ol className="steps">{pdfInstructions(en).map(([title, body]) =>
        <li key={title}><div><strong>{title}</strong><p>{body}</p></div></li>)}</ol>
      <div className="caution">
        <strong className="inline-icon"><Icon name="alert" size={18}/>{en ? 'Before saving' : '저장하기 전에'}</strong>
        <p>{en ? 'Encrypted and signed PDFs are unsupported. Keep PDF/A originals for archiving. Forms and bookmarks may change. Removing basic properties does not redact text or comments.'
          : '암호화하거나 서명한 PDF는 지원하지 않습니다. PDF/A 보존용 원본은 따로 보관하세요. 양식이나 책갈피가 달라질 수 있습니다. 기본 속성을 지워도 본문과 댓글은 남을 수 있습니다.'}</p>
        <p>{en ? 'Your originals are never uploaded or modified.' : '원본은 서버에 올리거나 수정하지 않습니다.'}</p>
      </div>
    </aside>
  </div>;
}
