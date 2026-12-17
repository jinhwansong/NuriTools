import { useId, useRef, useState } from 'react';
import { BrowserPlatformAdapter } from '@nuritools/core-sdk/browser';
import { Icon } from '@nuritools/ui';
import {
  cleanFileName, createCleanZip, createDemoRiskyZip, inspectZipArchive,
  MAX_ARCHIVE_BYTES, MAX_ARCHIVE_FILES, ZipArchiveError, type ArchiveEntry,
} from './tools/clean-archive';

const browser = new BrowserPlatformAdapter();
type Archive = ReturnType<typeof inspectZipArchive>;
type ArchiveMode = 'inspect' | 'create';

const issueLabels: Record<ArchiveEntry['issues'][number], [string, string]> = {
  zipSlip: ['경로 탈출 차단', 'Unsafe extraction path blocked'],
  doubleExt: ['위장 실행파일', 'Disguised executable'],
  executable: ['실행파일', 'Executable'],
  hiddenMacro: ['매크로 지원 문서', 'Macro-enabled document'],
  unsafeName: ['안전하지 않은 파일명', 'Unsafe filename'],
  specialFile: ['링크 또는 특수 파일', 'Link or special file'],
  unsupported: ['암호화 또는 미지원 압축 형식', 'Encrypted or unsupported compression'],
};

export function cleanArchiveInstructions(en: boolean): [string, string][] {
  return en ? [
    ['Choose a ZIP or try the example', 'See which names can be repaired and which entries are flagged.'],
    ['Save the files you need', 'Download an allowed file or save all unflagged files in a new ZIP.'],
    ['Create a ZIP from your files', 'Choose up to 50 files and pick a compression level.'],
  ] : [
    ['ZIP이나 예시 파일 선택하기', '복원할 수 있는 파일명과 위험 표시가 붙은 항목을 확인하세요.'],
    ['필요한 파일 저장하기', '허용된 파일을 하나씩 받거나 표시가 없는 파일만 새 ZIP에 담으세요.'],
    ['내 파일로 ZIP 만들기', '최대 50개 파일을 고르고 압축 방식을 선택하세요.'],
  ];
}

function archiveError(error: unknown, en: boolean): string {
  if (error instanceof ZipArchiveError) {
    const messages: Record<ZipArchiveError['code'], [string, string]> = {
      bomb: ['압축 해제 용량이나 압축률이 한도를 초과하여 중단했습니다.', 'Stopped because the ZIP exceeds the expansion or compression ratio limit.'],
      count: ['파일은 최대 50개까지 처리할 수 있습니다.', 'Choose up to 50 files.'],
      size: ['원본과 결과 ZIP은 각각 최대 96 MiB입니다. 더 작은 파일 묶음으로 나누어 보세요.', 'Each input and output ZIP can be up to 96 MiB. Try a smaller batch.'],
      invalid: ['손상되었거나 형식이 올바르지 않은 ZIP입니다. 원본을 다시 받아 보세요.', 'The ZIP is malformed or damaged. Try a fresh copy of the original.'],
      unsupported: ['지원하지 않는 ZIP 형식 또는 항목입니다.', 'This ZIP format or entry is unsupported.'],
    };
    return messages[error.code][en ? 1 : 0];
  }
  return en ? 'Could not read or save the file. Try again.' : '파일을 읽거나 저장하지 못했습니다. 다시 시도하세요.';
}

export function CleanArchivePanel({ en }: { en: boolean }) {
  const [mode, setMode] = useState<ArchiveMode>('inspect');
  const [sourceName, setSourceName] = useState('');
  const [archive, setArchive] = useState<Archive>();
  const [files, setFiles] = useState<File[]>([]);
  const [level, setLevel] = useState<0 | 6>(6);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const levelId = useId();
  const inspect = mode === 'inspect';
  const modeLabel = en ? 'ZIP tool modes' : 'ZIP 도구 모드';
  const allowedCount = archive?.entries.filter(entry => entry.risk === 'safe' && !entry.directory).length ?? 0;
  const fileCount = archive?.entries.filter(entry => !entry.directory).length ?? 0;

  async function run(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (error) {
      setError(archiveError(error, en));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function inspectZip(file?: File) {
    await run(async () => {
      setArchive(undefined);
      setSourceName('');
      if (file && !/\.zip$/i.test(file.name)) {
        setError(en ? 'Choose a ZIP file.' : 'ZIP 파일을 선택하세요.');
        return;
      }
      if (file && file.size > MAX_ARCHIVE_BYTES) throw new ZipArchiveError('size', 'Input limit exceeded.');
      const result = inspectZipArchive(file ? await browser.readFile(file) : createDemoRiskyZip());
      setSourceName(file?.name ?? (en ? 'ZIP example' : '예시 ZIP'));
      setArchive(result);
    });
  }

  function choose(selected: FileList) {
    setDrag(false);
    if (running.current || selected.length === 0) return;
    if (inspect) {
      if (selected.length === 1) {
        void inspectZip(selected[0]);
      } else {
        setError(en ? 'Choose one ZIP at a time.' : 'ZIP은 한 번에 하나씩 선택하세요.');
      }
      return;
    }
    setError('');
    setMessage('');
    const next = [...files, ...selected];
    if (next.length > MAX_ARCHIVE_FILES) {
      setError(en ? 'Choose up to 50 files.' : '파일은 최대 50개까지 선택할 수 있습니다.');
    } else if (next.reduce((total, file) => total + file.size, 0) > MAX_ARCHIVE_BYTES) {
      setError(en ? 'The selected files exceed 96 MiB in total.' : '선택한 파일의 총 용량이 96 MiB를 초과했습니다.');
    } else {
      setFiles(next);
    }
  }

  function switchMode(next: ArchiveMode) {
    if (running.current || mode === next) return;
    setMode(next);
    setError('');
    setMessage('');
    setDrag(false);
  }

  async function save(name: string, data: Uint8Array) {
    await browser.exportFile(name, data);
    setMessage(en ? 'Download started.' : '다운로드를 시작했습니다.');
  }

  async function saveCreatedZip() {
    await run(async () => {
      const contents = await Promise.all(files.map(async file => ({ name: file.name, data: await browser.readFile(file) })));
      await save('clean-files.zip', createCleanZip(contents, level));
    });
  }

  return <div className="split-work arc-workspace">
    <section className="surface file-work arc-panel" aria-label={modeLabel}>
      <div className="pdf-modes tool-tabs arc-modes" role="group" aria-label={modeLabel}>
        <button type="button" className="chip-btn" aria-pressed={inspect} disabled={busy} onClick={() => switchMode('inspect')}>
          <Icon name="shield" size={18}/>{en ? 'Inspect and extract ZIP' : 'ZIP 안심 검사·해제'}
        </button>
        <button type="button" className="chip-btn" aria-pressed={!inspect} disabled={busy} onClick={() => switchMode('create')}>
          <Icon name="archive" size={18}/>{en ? 'Create clean ZIP' : '깨끗한 ZIP 만들기'}
        </button>
      </div>
      <div className="file-zone arc-file-zone" data-drag={drag}
        onDragOver={event => { event.preventDefault(); if (!busy) setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={event => { event.preventDefault(); choose(event.dataTransfer.files); }}>
        <strong className="inline-icon"><Icon name={inspect ? 'archive' : 'folder'} size={20}/>
          {inspect ? (en ? 'Drop one ZIP here' : 'ZIP 한 개를 끌어 놓으세요')
            : (en ? 'Drop files to add to the ZIP' : 'ZIP에 담을 파일을 끌어 놓으세요')}
        </strong>
        <p className="file-limits">{inspect ? (en ? 'Up to 96 MiB' : '최대 96 MiB')
          : (en ? 'Up to 50 files, 96 MiB total' : '최대 50개 · 합계 96 MiB')}</p>
        <input key={mode} ref={picker} type="file" hidden multiple={!inspect}
          accept={inspect ? '.zip,application/zip,application/x-zip-compressed' : undefined}
          onChange={event => {
            if (event.currentTarget.files) choose(event.currentTarget.files);
            event.currentTarget.value = '';
          }}/>
        <button type="button" className="nuri-btn nuri-btn--primary" disabled={busy} onClick={() => picker.current?.click()}>
          <Icon name="upload" size={18}/>{inspect ? (en ? 'Choose ZIP' : 'ZIP 선택') : (en ? 'Choose files' : '파일 선택')}
        </button>
      </div>
      {inspect ? <>
        <button type="button" className="text-action" disabled={busy} onClick={() => void inspectZip()}>
          <Icon name="play" size={16}/>{en ? 'Try a sample ZIP (name repair and disguised file)' : '예시 ZIP으로 해보기 (한글 복원·위장 파일 검사)'}
        </button>
        {archive && <section className="arc-result" aria-label={en ? 'ZIP inspection results' : 'ZIP 검사 결과'}>
          <h2 className="inline-icon"><Icon name="archive"/><bdi style={{ overflowWrap: 'anywhere' }}>{sourceName}</bdi></h2>
          <dl className="arc-stats" aria-live="polite">
            <div><dt>{en ? 'Files' : '파일 수'}</dt><dd>{fileCount}</dd></div>
            <div><dt>{en ? 'Repaired names' : '한글 복원 수'}</dt><dd>{archive.fixedCount}</dd></div>
            <div><dt>{en ? 'Risk warnings' : '위험 경고 수'}</dt><dd>{archive.dangerCount + archive.warnCount}</dd></div>
          </dl>
          <ul className="pdf-list arc-entries" aria-label={en ? 'Archive entries' : 'ZIP 항목'}>
            {archive.entries.map(entry => <li key={entry.id} data-risk={entry.risk}>
              <div className="pdf-filename arc-filename">
                <strong><bdi style={{ overflowWrap: 'anywhere' }}>{entry.name}</bdi></strong>
                {entry.encodingFixed && <p>
                  <span className="arc-repair">
                    {entry.encodingFixed === 'nfd' ? (en ? 'NFC restored' : '한글 NFC 복원') : (en ? 'CP949 restored' : 'CP949 복원')}
                  </span>{' '}
                  <span>{en ? 'Original' : '원래 이름'} <bdi style={{ overflowWrap: 'anywhere' }}>{entry.originalName}</bdi></span>
                </p>}
                {entry.issues.length > 0 && <ul className="arc-issues">
                  {entry.issues.map(issue => <li key={issue}>
                    <span className="arc-threat" data-risk={entry.risk}>
                      {issue === 'doubleExt' || issue === 'executable' ? (en ? 'Danger: ' : '위험: ') : ''}
                      {issueLabels[issue][en ? 1 : 0]}
                    </span>
                  </li>)}
                </ul>}
              </div>
              {!entry.directory && entry.risk === 'safe' && <button type="button" className="chip-btn" disabled={busy}
                aria-label={(en ? 'Save ' : '저장 ') + entry.name}
                onClick={() => void run(() => save(cleanFileName(entry.name), archive.extractEntry(entry.id)))}>
                <Icon name="download" size={18}/>{en ? 'Save file' : '파일 저장'}
              </button>}
            </li>)}
          </ul>
          <button type="button" className="nuri-btn nuri-btn--primary" disabled={busy || !allowedCount}
            onClick={() => void run(() => save('inspected.clean.zip', archive.rebuildCleanZip()))}>
            <Icon name="download" size={18}/>{en ? 'Save unflagged files as a clean ZIP' : '안전한 파일만 깨끗한 ZIP으로 다시 저장'}
          </button>
        </section>}
      </> : <>
        {files.length > 0 && <ul className="pdf-list arc-entries" aria-label={en ? 'Selected files' : '선택한 파일'}>
          {files.map((file, index) => {
            const repaired = cleanFileName(file.name);
            return <li key={index}>
              <div className="pdf-filename arc-filename">
                <strong><bdi style={{ overflowWrap: 'anywhere' }}>{file.name}</bdi></strong>
                {repaired !== file.name && <p>{en ? 'Clean name' : '정리한 이름'} <bdi style={{ overflowWrap: 'anywhere' }}>{repaired}</bdi></p>}
              </div>
              <button type="button" className="chip-btn" disabled={busy}
                aria-label={(en ? 'Remove ' : '목록에서 빼기 ') + file.name}
                onClick={() => { setFiles(previous => previous.filter((_, position) => position !== index)); setError(''); setMessage(''); }}>
                <Icon name="close" size={18}/>{en ? 'Remove' : '빼기'}
              </button>
            </li>;
          })}
        </ul>}
        <div className="arc-compression">
          <label htmlFor={levelId}>{en ? 'Compression' : '압축 방식'}</label>{' '}
          <select id={levelId} value={level} disabled={busy} onChange={event => setLevel(event.target.value === '0' ? 0 : 6)}>
            <option value={0}>{en ? 'Fast (no compression)' : '빠른 무압축'}</option>
            <option value={6}>{en ? 'Standard compression' : '표준 압축'}</option>
          </select>
        </div>
        <button type="button" className="nuri-btn nuri-btn--primary" disabled={busy || files.length === 0}
          onClick={() => void saveCreatedZip()}>
          <Icon name="download" size={18}/>{en ? 'Create and save ZIP' : 'ZIP 만들어 저장하기'}
        </button>
      </>}
      {busy && <p className="arc-status" role="status">{en ? 'Processing on this device…' : '이 기기에서 처리 중…'}</p>}
      {message && <p className="arc-status" role="status">{message}</p>}
      {error && <p className="arc-status" role="alert">{error}</p>}
    </section>
    <aside className="surface guide-aside">
      <h2 className="inline-icon"><Icon name="book"/>{en ? 'How to use' : '사용 방법'}</h2>
      <ol className="steps">{cleanArchiveInstructions(en).map(([title, body]) =>
        <li key={title}><div><strong>{title}</strong><p>{body}</p></div></li>)}
      </ol>
      <div className="caution">
        <strong className="inline-icon"><Icon name="shieldAlert" size={18}/>{en ? 'What the check covers' : '검사 범위'}</strong>
        <p>{en ? 'ZIP checks run on this device and look for risky names, paths, and sizes. They do not scan file contents for malware.'
          : '이 기기에서 위험한 파일명, 경로, 용량을 살펴봅니다. 파일 내용의 악성코드 여부는 검사하지 않습니다.'}</p>
      </div>
    </aside>
  </div>;
}
