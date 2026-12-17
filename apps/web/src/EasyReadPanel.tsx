import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Icon } from '@nuritools/ui';
import {
  extractReadableDocument,
  MAX_EASY_READ_BYTES,
  SAMPLE_READ_DOC,
} from './tools/easy-read';
import './tools.css';

type ReaderSurface = 'white' | 'cream' | 'dark' | 'yellow-black';
type TtsState = 'idle' | 'playing' | 'paused';

const LINE_HEIGHTS = [1.7, 2.0, 2.3] as const;
const LETTER_SPACINGS = [
  { value: '0em', ko: '기본', en: 'Normal' },
  { value: '0.03em', ko: '넓게', en: 'Wide' },
  { value: '0.06em', ko: '더 넓게', en: 'Extra' },
] as const;
const SPEECH_RATES = [0.7, 0.9, 1.0, 1.2, 1.5] as const;
const READER_SURFACES: { id: ReaderSurface; ko: string; en: string }[] = [
  { id: 'white', ko: '화이트', en: 'White' },
  { id: 'cream', ko: '크림', en: 'Cream' },
  { id: 'dark', ko: '다크', en: 'Dark' },
  { id: 'yellow-black', ko: '고대비 노랑/검정', en: 'Yellow / Black' },
];

export function easyReadInstructions(en: boolean): [string, string][] {
  return en
    ? [
        [
          'Paste text or open a local file',
          'Paste a web notice, HTML snippet, or open a .txt, .md, or .html file up to 4 MiB—or click “Try a sample notice”.',
        ],
        [
          'Adjust large-print & reading ruler',
          'Set text size (18–38px), line spacing, letter spacing, surface theme, and turn on the Reading Ruler to highlight one paragraph at a time.',
        ],
        [
          'Listen with built-in OS voice',
          'Use Read Aloud to hear each paragraph spoken locally through your device’s speech engine, with speed and pause controls.',
        ],
      ]
    : [
        [
          '글 붙여넣기 또는 파일 열기',
          '복잡한 웹페이지 글·HTML을 붙여 넣거나 .txt·.md·.html 파일(최대 4 MiB)을 여세요. “예시 공지문으로 해보기”로 바로 체험할 수도 있습니다.',
        ],
        [
          '큰 글씨·배경·읽기 자 맞추기',
          '글자 크기(18~38px), 줄 간격, 자간, 눈이 편한 바탕색(화이트·크림·다크·고대비 노랑/검정)과 읽기 자를 원하는 대로 조절하세요.',
        ],
        [
          '기기 내장 음성으로 듣기',
          '읽어주기 버튼을 누르면 현재 문단부터 기기 내장 음성(TTS)으로 차례대로 읽어 주며 속도 조절과 일시정지를 지원합니다.',
        ],
      ];
}

function pickPreferredVoice(voices: SpeechSynthesisVoice[], en: boolean): string {
  if (!voices.length) return '';
  const targetPrefix = en ? 'en' : 'ko';
  const matching = voices.filter((voice) => voice.lang.toLowerCase().startsWith(targetPrefix));
  const localMatch = matching.find((voice) => voice.localService);
  const chosen = localMatch ?? matching[0] ?? voices.find((voice) => voice.default) ?? voices[0];
  return chosen ? chosen.voiceURI : '';
}

export function EasyReadPanel({ en }: { en: boolean }) {
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState<string | undefined>();
  const [fileError, setFileError] = useState('');

  const [fontSize, setFontSize] = useState(24);
  const [lineHeight, setLineHeight] = useState<number>(2.0);
  const [letterSpacing, setLetterSpacing] = useState<string>('0.03em');
  const [surface, setSurface] = useState<ReaderSurface>('cream');
  const [rulerOn, setRulerOn] = useState(true);
  const [activeIndex, setActiveIndex] = useState(0);

  const [ttsChecked, setTtsChecked] = useState(false);
  const [ttsSupported, setTtsSupported] = useState(true);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState('');
  const [manualVoice, setManualVoice] = useState(false);
  const [rate, setRate] = useState<number>(1.0);
  const [ttsState, setTtsState] = useState<TtsState>('idle');
  const [ttsNotice, setTtsNotice] = useState('');
  const [copiedClean, setCopiedClean] = useState(false);

  const inputId = useId();
  const sizeSliderId = useId();
  const voiceSelectId = useId();
  const filePickerRef = useRef<HTMLInputElement>(null);
  const playSessionRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  const doc = useMemo(() => extractReadableDocument(rawText, fileName), [rawText, fileName]);
  const numberFmt = useMemo(() => new Intl.NumberFormat(en ? 'en-US' : 'ko-KR'), [en]);

  // Clamp active paragraph index whenever the document changes.
  useEffect(() => {
    setActiveIndex((prev) => {
      if (!doc.paragraphs.length) return 0;
      return Math.min(prev, doc.paragraphs.length - 1);
    });
  }, [doc.paragraphs.length]);

  // SSR-safe Web Speech API detection and voice loading.
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      setTtsSupported(false);
      setTtsChecked(true);
      return;
    }

    const synth = window.speechSynthesis;
    setTtsSupported(true);
    setTtsChecked(true);

    const loadVoices = () => {
      const list = synth.getVoices();
      setVoices(list);
      if (!manualVoice) {
        setSelectedVoiceUri(pickPreferredVoice(list, en));
      }
    };

    loadVoices();
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', loadVoices);
      return () => {
        synth.removeEventListener('voiceschanged', loadVoices);
      };
    }
    return undefined;
  }, [en, manualVoice]);

  // Always cancel speech and clear timers on unmount.
  useEffect(() => {
    return () => {
      playSessionRef.current++;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore browser cleanup quirks.
        }
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  function stopSpeech(clearMessage = true) {
    playSessionRef.current++;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser cancel errors.
      }
    }
    setTtsState('idle');
    if (clearMessage) setTtsNotice('');
  }

  function speakFrom(startIndex: number, nextRate = rate, nextVoiceUri = selectedVoiceUri) {
    if (!ttsSupported || !doc.paragraphs.length) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const synth = window.speechSynthesis;
    const clampedStart = Math.max(0, Math.min(startIndex, doc.paragraphs.length - 1));
    playSessionRef.current++;
    const sessionId = playSessionRef.current;

    try {
      synth.cancel();
    } catch {
      // Ignore cancel errors prior to fresh playback.
    }

    const chosenVoice = voices.find((voice) => voice.voiceURI === nextVoiceUri);

    const speakParagraph = (index: number) => {
      if (playSessionRef.current !== sessionId) return;
      if (index >= doc.paragraphs.length) {
        setTtsState('idle');
        setTtsNotice(en ? 'Finished reading the document.' : '문서 끝까지 모두 읽었습니다.');
        return;
      }

      setActiveIndex(index);
      setTtsState('playing');
      setTtsNotice(
        en
          ? `Reading paragraph ${index + 1} of ${doc.paragraphs.length}…`
          : `전체 ${doc.paragraphs.length}개 문단 중 ${index + 1}번째 문단을 읽고 있습니다…`,
      );

      const utterance = new SpeechSynthesisUtterance(doc.paragraphs[index]);
      utterance.rate = nextRate;
      utterance.lang = chosenVoice?.lang ?? (en ? 'en-US' : 'ko-KR');
      if (chosenVoice) utterance.voice = chosenVoice;

      utterance.onend = () => {
        if (playSessionRef.current !== sessionId) return;
        speakParagraph(index + 1);
      };
      utterance.onerror = (event) => {
        if (playSessionRef.current !== sessionId) return;
        if (event.error === 'canceled' || event.error === 'interrupted') return;
        setTtsState('idle');
        setTtsNotice(
          en
            ? 'Your browser could not speak this paragraph. Try choosing another system voice.'
            : '이 브라우저에서 음성을 재생하지 못했습니다. 다른 시스템 음성을 선택해 보세요.',
        );
      };

      synth.speak(utterance);
    };

    speakParagraph(clampedStart);
  }

  function togglePauseResume() {
    if (!ttsSupported || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    if (ttsState === 'playing') {
      synth.pause();
      setTtsState('paused');
      setTtsNotice(en ? 'Paused.' : '일시정지되었습니다.');
    } else if (ttsState === 'paused') {
      synth.resume();
      setTtsState('playing');
      setTtsNotice(
        en
          ? `Resumed paragraph ${activeIndex + 1} of ${doc.paragraphs.length}…`
          : `${activeIndex + 1}번째 문단부터 이어서 읽고 있습니다…`,
      );
    }
  }

  function handleRateChange(nextRate: number) {
    setRate(nextRate);
    if (ttsState === 'playing') {
      speakFrom(activeIndex, nextRate, selectedVoiceUri);
    }
  }

  function handleVoiceChange(nextUri: string) {
    setManualVoice(true);
    setSelectedVoiceUri(nextUri);
    if (ttsState === 'playing') {
      speakFrom(activeIndex, rate, nextUri);
    }
  }

  function selectParagraph(index: number) {
    setActiveIndex(index);
    if (ttsState === 'playing') {
      speakFrom(index);
    }
  }

  function moveParagraph(delta: number) {
    if (!doc.paragraphs.length) return;
    const next = Math.max(0, Math.min(doc.paragraphs.length - 1, activeIndex + delta));
    selectParagraph(next);
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setFileError('');
    if (file.size > MAX_EASY_READ_BYTES) {
      setFileError(
        en
          ? 'This file exceeds 4 MiB. Choose a smaller .txt, .md, or .html file.'
          : '파일 크기가 4 MiB를 넘습니다. 4 MiB 이하의 .txt, .md, .html 파일을 선택해 주세요.',
      );
      return;
    }

    try {
      const content = await file.text();
      stopSpeech();
      setFileName(file.name);
      setRawText(content);
      setActiveIndex(0);
    } catch {
      setFileError(
        en
          ? 'Could not read this file. Save it on your device and try again.'
          : '파일을 읽지 못했습니다. 기기에 저장한 뒤 다시 선택해 주세요.',
      );
    }
  }

  function loadSample() {
    stopSpeech();
    setFileError('');
    setFileName(en ? 'sample-notice.md' : '주민센터-공지-예시.md');
    setRawText(en ? SAMPLE_READ_DOC.en : SAMPLE_READ_DOC.ko);
    setActiveIndex(0);
  }

  function clearInput() {
    stopSpeech();
    setFileError('');
    setFileName(undefined);
    setRawText('');
    setActiveIndex(0);
  }

  async function copyCleanText() {
    if (!doc.paragraphs.length) return;
    const output = [doc.title, ...doc.paragraphs].filter(Boolean).join('\n\n');
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(output);
      setCopiedClean(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedClean(false), 2200);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }

  const hasContent = doc.paragraphs.length > 0;
  const readerStyle = {
    '--er-size': `${fontSize}px`,
    '--er-leading': String(lineHeight),
    '--er-tracking': letterSpacing,
  } as React.CSSProperties;

  return (
    <div className="split-work er-workspace">
      <section className="surface er-panel" aria-label={en ? 'EasyRead Companion' : '큰글씨 읽기 도우미'}>
        <div className="er-input-section">
          <div className="er-input-head">
            <label htmlFor={inputId} className="inline-icon">
              <Icon name="read" size={19} />
              <span>{en ? 'Source text or HTML' : '읽을 글 또는 HTML 붙여넣기'}</span>
            </label>
            <div className="er-input-actions">
              <input
                ref={filePickerRef}
                type="file"
                hidden
                accept=".txt,.md,.markdown,.html,.htm,text/plain,text/markdown,text/html"
                onChange={(e) => void handleFileChange(e)}
              />
              <button
                type="button"
                className="chip-btn"
                onClick={() => filePickerRef.current?.click()}
              >
                <Icon name="upload" size={16} />
                {en ? 'Open file' : '파일 열기'}
              </button>
              <button type="button" className="chip-btn" onClick={loadSample}>
                <Icon name="sparkles" size={16} />
                {en ? 'Try a sample notice' : '예시 공지문으로 해보기'}
              </button>
              {rawText && (
                <button type="button" className="chip-btn" onClick={clearInput}>
                  <Icon name="close" size={16} />
                  {en ? 'Clear' : '지우기'}
                </button>
              )}
            </div>
          </div>

          <textarea
            id={inputId}
            name="easy-read-source"
            autoComplete="off"
            rows={5}
            className="er-textarea"
            value={rawText}
            placeholder={
              en
                ? 'Paste a public notice, article text, Markdown, or messy HTML here…'
                : '주민센터 공지사항, 긴 안내문, 복사한 웹페이지 글이나 HTML을 붙여 넣으세요…'
            }
            onChange={(e) => {
              if (ttsState !== 'idle') stopSpeech();
              setFileError('');
              setFileName(undefined);
              setRawText(e.target.value);
            }}
          />

          <div className="er-input-meta">
            <span>
              {fileName
                ? en
                  ? `Loaded file: ${fileName}`
                  : `불러온 파일: ${fileName}`
                : en
                  ? 'Supports .txt, .md, .html up to 4 MiB · Processed locally'
                  : '.txt · .md · .html 지원 (최대 4 MiB) · 기기 안에서만 처리'}
            </span>
          </div>

          {fileError && (
            <p className="er-error" role="alert">
              {fileError}
            </p>
          )}
        </div>

        <div className="er-controls" aria-label={en ? 'Reading comfort controls' : '읽기 화면 조절'}>
          <div className="er-control-group er-size-control">
            <label htmlFor={sizeSliderId} className="er-control-label">
              {en ? 'Font size' : '글자 크기'}
              <strong className="er-num">{fontSize}px</strong>
            </label>
            <div className="er-size-row">
              <button
                type="button"
                className="chip-btn er-step-btn"
                aria-label={en ? 'Decrease font size' : '글자 크기 줄이기'}
                disabled={fontSize <= 18}
                onClick={() => setFontSize((v) => Math.max(18, v - 2))}
              >
                A-
              </button>
              <input
                id={sizeSliderId}
                type="range"
                min={18}
                max={38}
                step={2}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
              />
              <button
                type="button"
                className="chip-btn er-step-btn"
                aria-label={en ? 'Increase font size' : '글자 크기 키우기'}
                disabled={fontSize >= 38}
                onClick={() => setFontSize((v) => Math.min(38, v + 2))}
              >
                A+
              </button>
            </div>
          </div>

          <div className="er-control-row">
            <div className="er-control-group">
              <span className="er-control-label">{en ? 'Line spacing' : '줄 간격'}</span>
              <div className="er-btn-group" role="group" aria-label={en ? 'Line spacing' : '줄 간격'}>
                {LINE_HEIGHTS.map((lh) => (
                  <button
                    key={lh}
                    type="button"
                    className="chip-btn"
                    aria-pressed={lineHeight === lh}
                    onClick={() => setLineHeight(lh)}
                  >
                    {lh.toFixed(1)}
                  </button>
                ))}
              </div>
            </div>

            <div className="er-control-group">
              <span className="er-control-label">{en ? 'Letter spacing' : '자간'}</span>
              <div className="er-btn-group" role="group" aria-label={en ? 'Letter spacing' : '자간'}>
                {LETTER_SPACINGS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className="chip-btn"
                    aria-pressed={letterSpacing === item.value}
                    onClick={() => setLetterSpacing(item.value)}
                  >
                    {en ? item.en : item.ko}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="er-control-row">
            <div className="er-control-group">
              <span className="er-control-label">{en ? 'Reader surface' : '읽기 바탕색'}</span>
              <div className="er-btn-group" role="group" aria-label={en ? 'Reader surface theme' : '읽기 바탕색'}>
                {READER_SURFACES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="chip-btn er-surface-chip"
                    data-preview={item.id}
                    aria-pressed={surface === item.id}
                    onClick={() => setSurface(item.id)}
                  >
                    <span className="er-swatch" data-preview={item.id} aria-hidden="true" />
                    {en ? item.en : item.ko}
                  </button>
                ))}
              </div>
            </div>

            <div className="er-control-group">
              <span className="er-control-label">{en ? 'Reading focus' : '읽기 집중'}</span>
              <div className="er-btn-group">
                <button
                  type="button"
                  className="chip-btn"
                  aria-pressed={rulerOn}
                  onClick={() => setRulerOn((prev) => !prev)}
                >
                  <Icon name="sliders" size={16} />
                  {en ? 'Reading ruler' : '읽기 자'}
                </button>
                {hasContent && doc.paragraphs.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="chip-btn"
                      disabled={activeIndex <= 0}
                      aria-label={en ? 'Previous paragraph' : '이전 문단'}
                      onClick={() => moveParagraph(-1)}
                    >
                      {en ? 'Prev' : '이전 문단'}
                    </button>
                    <button
                      type="button"
                      className="chip-btn"
                      disabled={activeIndex >= doc.paragraphs.length - 1}
                      aria-label={en ? 'Next paragraph' : '다음 문단'}
                      onClick={() => moveParagraph(1)}
                    >
                      {en ? 'Next' : '다음 문단'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="er-tts-bar" aria-label={en ? 'Local voice playback' : '음성 읽어주기'}>
          <div className="er-tts-primary">
            <button
              type="button"
              className="nuri-btn nuri-btn--primary"
              disabled={!hasContent || !ttsSupported}
              onClick={() => {
                if (ttsState === 'playing' || ttsState === 'paused') {
                  togglePauseResume();
                } else {
                  speakFrom(activeIndex);
                }
              }}
            >
              <Icon name={ttsState === 'playing' ? 'pause' : 'play'} size={17} />
              {ttsState === 'playing'
                ? en
                  ? 'Pause'
                  : '일시정지'
                : ttsState === 'paused'
                  ? en
                    ? 'Resume'
                    : '이어서 읽기'
                  : en
                    ? 'Read aloud'
                    : '읽어주기'}
            </button>

            <button
              type="button"
              className="nuri-btn nuri-btn--outline"
              disabled={ttsState === 'idle'}
              onClick={() => stopSpeech()}
            >
              <Icon name="stop" size={16} />
              {en ? 'Stop' : '정지'}
            </button>

            <div className="er-rate-group" role="group" aria-label={en ? 'Reading speed' : '읽기 속도'}>
              {SPEECH_RATES.map((r) => (
                <button
                  key={r}
                  type="button"
                  className="chip-btn er-rate-btn"
                  aria-pressed={rate === r}
                  disabled={!ttsSupported}
                  onClick={() => handleRateChange(r)}
                >
                  {r.toFixed(1)}×
                </button>
              ))}
            </div>
          </div>

          {ttsSupported && voices.length > 0 && (
            <div className="er-voice-row">
              <label htmlFor={voiceSelectId}>{en ? 'System voice' : '기기 음성'}</label>
              <select
                id={voiceSelectId}
                className="er-voice-select"
                value={selectedVoiceUri}
                onChange={(e) => handleVoiceChange(e.target.value)}
              >
                {voices.map((voice) => (
                  <option key={voice.voiceURI} value={voice.voiceURI}>
                    {voice.name} ({voice.lang})
                  </option>
                ))}
              </select>
            </div>
          )}

          {ttsChecked && !ttsSupported && (
            <p className="er-tts-unsupported" role="status">
              <Icon name="alert" size={16} />
              {en
                ? 'Built-in browser speech (SpeechSynthesis) is unavailable here. You can still use the Large-Print Reader and Reading Ruler normally.'
                : '현재 브라우저에서는 기기 내장 음성 읽어주기(SpeechSynthesis)를 지원하지 않습니다. 큰 글씨 보기와 읽기 자 기능은 그대로 이용하실 수 있습니다.'}
            </p>
          )}

          {ttsNotice && (
            <p className="er-tts-status" role="status" aria-live="polite">
              <Icon name="volume" size={16} />
              <span>{ttsNotice}</span>
            </p>
          )}
        </div>

        {hasContent ? (
          <>
            <div className="er-meta-bar">
              <div className="er-stats">
                <span>
                  {en ? 'Paragraphs' : '문단'} <b className="er-num">{numberFmt.format(doc.paragraphs.length)}</b>
                </span>
                <span>
                  {en ? 'Characters' : '글자 수'} <b className="er-num">{numberFmt.format(doc.charCount)}</b>
                </span>
                <span>
                  {en ? 'Words' : '단어'} <b className="er-num">{numberFmt.format(doc.wordCount)}</b>
                </span>
                <span>
                  {en ? 'Est. read' : '예상 읽기'}{' '}
                  <b className="er-num">
                    {en ? `~${doc.readingMinutes} min` : `약 ${doc.readingMinutes}분`}
                  </b>
                </span>
              </div>
              <button type="button" className="chip-btn" onClick={() => void copyCleanText()}>
                <Icon name={copiedClean ? 'check' : 'copy'} size={15} />
                {copiedClean
                  ? en
                    ? 'Copied'
                    : '복사됨'
                  : en
                    ? 'Copy clean text'
                    : '정리된 글 복사'}
              </button>
            </div>

            <article
              className="er-reader"
              data-surface={surface}
              data-ruler={String(rulerOn)}
              style={readerStyle}
              aria-label={en ? 'Large-print reading view' : '큰 글씨 읽기 영역'}
            >
              {doc.title && <h3 className="er-doc-title">{doc.title}</h3>}
              <div className="er-paragraphs">
                {doc.paragraphs.map((paragraph, index) => {
                  const isActive = index === activeIndex;
                  const isSpeaking = ttsState === 'playing' && isActive;
                  return (
                    <button
                      key={`${index}-${paragraph.slice(0, 24)}`}
                      type="button"
                      className="er-para"
                      data-active={String(isActive)}
                      data-speaking={String(isSpeaking)}
                      aria-current={isActive ? 'location' : undefined}
                      onClick={() => selectParagraph(index)}
                    >
                      {paragraph}
                    </button>
                  );
                })}
              </div>
            </article>
          </>
        ) : (
          <div className="er-empty">
            <Icon name="read" size={28} />
            <strong>
              {en
                ? 'Paste any notice or open a file to start reading'
                : '글을 붙여 넣거나 파일을 열면 큰 글씨로 정리해 드려요'}
            </strong>
            <p>
              {en
                ? 'Menus, scripts, and clutter from copied web HTML are removed automatically—nothing leaves your device.'
                : '복잡한 웹 HTML의 메뉴·광고·스크립트는 자동으로 덜어내고 본문만 깔끔하게 보여 드립니다.'}
            </p>
            <button type="button" className="nuri-btn nuri-btn--primary" onClick={loadSample}>
              <Icon name="sparkles" size={17} />
              {en ? 'Try a sample notice' : '예시 공지문으로 해보기'}
            </button>
          </div>
        )}

        <p className="local-note inline-icon">
          <Icon name="shield" size={18} />
          {en
            ? 'Text and files stay in your browser—no external fetch, no server upload.'
            : '입력한 글과 파일은 외부로 전송되지 않으며 브라우저 안에서만 정리합니다.'}
        </p>
      </section>

      <aside className="surface guide-aside">
        <h2 className="inline-icon">
          <Icon name="book" />
          {en ? 'How to use' : '사용 방법'}
        </h2>
        <ol className="steps">
          {easyReadInstructions(en).map(([title, body]) => (
            <li key={title}>
              <div>
                <strong>{title}</strong>
                <p>{body}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="caution">
          <strong className="inline-icon">
            <Icon name="alert" size={18} />
            {en ? 'Local voice & limits' : '음성 안내 및 확인 사항'}
          </strong>
          <p>
            {en
              ? 'Read Aloud uses voices built into your operating system and browser, so available Korean or English voices may differ across Windows, macOS, and mobile devices. External web URLs are never fetched automatically.'
              : '읽어주기 기능은 현재 기기와 브라우저에 설치된 시스템 음성을 사용하므로 Windows·macOS·모바일 환경마다 선택 가능한 음성이 다를 수 있습니다. 외부 웹 주소(URL)를 대신 접속해 불러오지는 않습니다.'}
          </p>
        </div>
      </aside>
    </div>
  );
}
