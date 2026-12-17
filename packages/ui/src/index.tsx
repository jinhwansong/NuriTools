import React, { useId, useRef } from 'react';

export type ThemeMode = 'light' | 'dark';

export type AccessibilitySettings = {
  fontScale: 100 | 115 | 130;
  highContrast: boolean;
  reduceMotion: boolean;
};

export function AccessibilityToolbar({
  value,
  onChange,
  compact = false,
  en = false,
}: {
  value: AccessibilitySettings;
  onChange: (value: AccessibilitySettings) => void;
  compact?: boolean;
  en?: boolean;
}) {
  return (
    <fieldset className={`nuri-toolbar${compact ? ' nuri-toolbar--compact' : ''}`}>
      <legend>{en ? 'Accessibility' : '접근성 설정'}</legend>
      <div className="nuri-toolbar__group" role="group" aria-label={en ? 'Text settings' : '글자 크기 조절'}>
        <label className="nuri-toolbar__select-label">
          <span>{en ? 'Text size' : '글자 크기'}</span>
          <select
            aria-label={en ? 'Text size' : '글자 크기'}
            value={value.fontScale}
            onChange={(e) =>
              onChange({
                ...value,
                fontScale: Number(e.target.value) as 100 | 115 | 130,
              })
            }
          >
            <option value={100}>{en ? 'Default' : '기본'} (100%)</option>
            <option value={115}>{en ? 'Large' : '크게'} (115%)</option>
            <option value={130}>{en ? 'Extra large' : '아주 크게'} (130%)</option>
          </select>
        </label>
      </div>
      <label className="nuri-toolbar__check">
        <input
          type="checkbox"
          checked={value.highContrast}
          onChange={(e) => onChange({ ...value, highContrast: e.target.checked })}
        />
        <span>{en ? 'High contrast' : '고대비 모드'}</span>
      </label>
      <label className="nuri-toolbar__check">
        <input
          type="checkbox"
          checked={value.reduceMotion}
          onChange={(e) => onChange({ ...value, reduceMotion: e.target.checked })}
        />
        <span>{en ? 'Reduce motion' : '움직임 줄이기'}</span>
      </label>
    </fieldset>
  );
}

export function AppShell({
  children,
  settings,
  theme = 'light',
  header,
  footer,
  mainId = 'main-content',
  skipLabel = '본문 바로가기',
  fullBleed = false,
}: {
  children: React.ReactNode;
  settings: AccessibilitySettings;
  theme?: ThemeMode;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  mainId?: string;
  skipLabel?: string;
  fullBleed?: boolean;
}) {
  return (
    <div
      className={`nuri-shell${fullBleed ? ' nuri-shell--full' : ''}`}
      data-theme={theme}
      data-contrast={String(settings.highContrast)}
      data-reduce-motion={String(settings.reduceMotion)}
      style={settings.fontScale === 100 ? undefined : { fontSize: `${settings.fontScale}%` }}
    >
      <a className="nuri-skip-link" href={`#${mainId}`}>
        {skipLabel}
      </a>
      {header}
      <main id={mainId} tabIndex={-1}>
        {children}
      </main>
      {footer}
    </div>
  );
}

const STATUS_META = {
  released: { symbol: '●', label: '출시됨' },
  beta: { symbol: '◐', label: '베타' },
  planned: { symbol: '○', label: '개발 예정' },
} as const;

export function StatusBadge({ status }: { status: 'released' | 'beta' | 'planned' }) {
  const meta = STATUS_META[status];
  return (
    <span className="nuri-badge nuri-status-badge" data-status={status}>
      <span className="nuri-badge__symbol" aria-hidden="true">
        {meta.symbol}
      </span>{' '}
      {meta.label}
    </span>
  );
}

const PLATFORM_META = {
  'web-only': { symbol: '⚡', label: '웹 즉시 실행' },
  'desktop-only': { symbol: '▣', label: '데스크톱 전용' },
  hybrid: { symbol: '✦', label: '하이브리드(웹+데스크톱)' },
  windows: { symbol: '⊞', label: 'Windows' },
  macos: { symbol: '⌘', label: 'macOS' },
  web: { symbol: '🌐', label: 'Web 브라우저' },
} as const;

export function PlatformBadge({
  platform,
}: {
  platform: 'web-only' | 'desktop-only' | 'hybrid' | 'windows' | 'macos' | 'web';
}) {
  const meta = PLATFORM_META[platform];
  return (
    <span className="nuri-badge nuri-platform-badge" data-platform={platform}>
      <span className="nuri-badge__symbol" aria-hidden="true">
        {meta.symbol}
      </span>{' '}
      {meta.label}
    </span>
  );
}

export function FileDropZone({
  onFiles,
  accept,
  label = '파일을 선택하거나 여기에 끌어다 놓으세요',
  hint = '선택한 파일은 외부 서버로 전송되지 않고 현재 기기 메모리에서만 처리됩니다.',
  multiple = true,
}: {
  onFiles: (files: File[]) => void;
  accept?: string;
  label?: string;
  hint?: string;
  multiple?: boolean;
}) {
  const id = useId();
  const hintId = useId();
  const [dragging, setDragging] = React.useState(false);

  return (
    <div
      className={`nuri-drop${dragging ? ' nuri-drop--active' : ''}`}
      data-dragging={String(dragging)}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files.length) onFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <label className="nuri-drop__label" htmlFor={id}>
        {label}
      </label>
      {hint && (
        <p id={hintId} className="nuri-drop__hint">
          {hint}
        </p>
      )}
      <input
        id={id}
        aria-describedby={hint ? hintId : undefined}
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}

export function JobProgressPanel({
  percent,
  message,
  onCancel,
  error,
  status,
  children,
}: {
  percent: number;
  message: string;
  onCancel?: () => void;
  error?: string;
  status?: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  children?: React.ReactNode;
}) {
  const id = useId();
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? Math.round(percent) : 0));
  const hasError = Boolean(error) || status === 'failed';

  return (
    <section
      className="nuri-panel nuri-progress-panel"
      data-job-status={status ?? (hasError ? 'failed' : clamped >= 100 ? 'succeeded' : 'running')}
      aria-live="polite"
    >
      <div className="nuri-progress-panel__header">
        <label htmlFor={id}>작업 진행률</label>
        <strong className="nuri-progress-panel__percent">{clamped}%</strong>
      </div>
      <progress id={id} max={100} value={clamped} />
      <p className="nuri-progress-panel__message">
        {message} ({clamped}%)
      </p>
      {hasError && (
        <div className="nuri-progress-panel__error" role="alert">
          <strong>오류 안내:</strong> {error ?? message}
        </div>
      )}
      {onCancel && status !== 'succeeded' && status !== 'failed' && status !== 'cancelled' && (
        <div className="nuri-progress-panel__actions">
          <button type="button" className="nuri-btn nuri-btn--secondary" onClick={onCancel}>
            작업 취소
          </button>
        </div>
      )}
      {children && <div className="nuri-progress-panel__result">{children}</div>}
    </section>
  );
}

export function DesktopBridgeBanner({
  href,
  feature,
  ctaLabel = '데스크톱 독립 설치판 살펴보기',
}: {
  href: string;
  feature: string;
  ctaLabel?: string;
}) {
  return (
    <aside className="nuri-panel nuri-bridge-banner" aria-label="데스크톱 확장 기능 안내">
      <div className="nuri-bridge-banner__body">
        <strong className="nuri-bridge-banner__eyebrow">▣ 데스크톱 독립 설치판 안내 (선택 사항)</strong>
        <p>
          <strong>{feature}</strong> 기능이 필요하신가요? 통합 런처 없이도 단독 실행되는 데스크톱 버전에서
          제한 없이 무료로 이용하실 수 있습니다.
        </p>
      </div>
      <a className="nuri-btn nuri-btn--outline" href={href}>
        {ctaLabel}
      </a>
    </aside>
  );
}

export function QualityParityNotice({
  children,
  title = '플랫폼 간 처리 품질·일치성 안내',
}: {
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <aside className="nuri-panel nuri-parity-notice" aria-label={title}>
      <strong>✦ {title}</strong>
      <p>{children}</p>
    </aside>
  );
}

export function LicenseNoticeCard({
  codeLicense,
  modelLicenses,
}: {
  codeLicense: string;
  modelLicenses: string[];
}) {
  return (
    <section className="nuri-panel nuri-license-card">
      <h2>오픈소스 코드 및 AI 모델 라이선스 분리 검증</h2>
      <dl className="nuri-license-card__list">
        <div>
          <dt>소프트웨어 코드 라이선스</dt>
          <dd>{codeLicense}</dd>
        </div>
        <div>
          <dt>AI 모델 가중치 라이선스</dt>
          <dd>{modelLicenses.length ? modelLicenses.join(', ') : '해당 없음 (비AI 결정론적 알고리즘)'}</dd>
        </div>
      </dl>
    </section>
  );
}

export function ConfirmDialog({
  open,
  title,
  children,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  React.useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open && typeof d.showModal === 'function') d.showModal();
    else if (!open && d.open && typeof d.close === 'function') d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="nuri-dialog"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <h2 id={id}>{title}</h2>
      <div className="nuri-dialog__body">{children}</div>
      <div className="nuri-dialog__actions">
        <button type="button" className="nuri-btn nuri-btn--secondary" onClick={onCancel}>
          취소
        </button>
        <button type="button" className="nuri-btn nuri-btn--primary" onClick={onConfirm}>
          확인
        </button>
      </div>
    </dialog>
  );
}


export { Icon, ToolArt, type ToolKind, type IconName } from './icons.js';
import { Icon } from './icons.js';

export function ToolShell({ children, home = false, navigation, footer }: {
  navigation?: (en:boolean)=>React.ReactNode;
  footer?: (en:boolean)=>React.ReactNode;
  children: (en: boolean) => React.ReactNode;
  home?: boolean;
}) {
  const [settings,setSettings] = React.useState<AccessibilitySettings>({
    fontScale:100, highContrast:false, reduceMotion:false,
  });
  const [theme,setTheme] = React.useState<ThemeMode>('light');
  const [en,setEn] = React.useState(false);
  function syncDocumentPrefs(next: AccessibilitySettings, english: boolean, nextTheme: ThemeMode) {
    const root = document.documentElement;
    root.lang = english ? 'en-US' : 'ko-KR';
    root.dataset.nuriScale = String(next.fontScale);
    root.dataset.nuriContrast = String(next.highContrast);
    root.dataset.nuriMotion = String(next.reduceMotion);
    root.dataset.nuriTheme = nextTheme;
    root.style.colorScheme = next.highContrast ? 'light' : nextTheme;
  }
  React.useEffect(() => {
    try {
      const preferences = JSON.parse(localStorage.getItem('nuri-access') ?? '{}');
      const nextEn = typeof preferences.en === 'boolean' ? preferences.en : false;
      const nextTheme: ThemeMode = preferences.theme === 'dark' ? 'dark' : 'light';
      const nextSettings: AccessibilitySettings = [100,115,130].includes(preferences.fontScale)
        ? {
            fontScale: preferences.fontScale,
            highContrast: preferences.highContrast === true,
            reduceMotion: preferences.reduceMotion === true,
          }
        : { fontScale: 100, highContrast: false, reduceMotion: false };
      if (nextEn) setEn(true);
      if (nextTheme === 'dark') setTheme('dark');
      if (nextSettings.fontScale !== 100 || nextSettings.highContrast || nextSettings.reduceMotion) {
        setSettings(nextSettings);
      }
      syncDocumentPrefs(nextSettings, nextEn, nextTheme);
    } catch { /* Preferences are optional. */ }
  }, []);
  function update(next: AccessibilitySettings, english: boolean, nextTheme: ThemeMode = theme) {
    setSettings(next);
    setEn(english);
    setTheme(nextTheme);
    syncDocumentPrefs(next, english, nextTheme);
    try { localStorage.setItem('nuri-access', JSON.stringify({...next,en:english,theme:nextTheme})); } catch { /* Private browsing */ }
  }
  const panel=useRef<HTMLDetailsElement>(null);
  React.useEffect(()=>{
    function outside(event:Event) {
      if(panel.current && !panel.current.contains(event.target as Node)) panel.current.open=false;
    }
    function escape(event:KeyboardEvent) {
      if(event.key==='Escape' && panel.current?.open) {
        panel.current.open=false;
        panel.current.querySelector('summary')?.focus();
      }
    }
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',escape);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('focusin',outside);
      document.removeEventListener('keydown',escape);
    };
  },[]);
  const brand=<><svg className="brand-mark" width="28" height="28" viewBox="0 0 64 64" aria-hidden="true">
    <rect x="1" y="1" width="62" height="62" rx="16" fill="#4056e9"/>
    <path d="M12 14h16v10h-6v7c0 5 4 10 9 10v10c-10 0-19-9-19-20zm24 0h16v17c0 9-6 16-14 19V39c3-2 4-5 4-8v-7h-6z" fill="white"/>
    <circle cx="32" cy="31" r="5.5" fill="#baff88"/>
  </svg><span translate="no">{en?'NuriTools':'누리도구'}</span></>;
  const isDark = theme === 'dark' && !settings.highContrast;
  return <AppShell settings={settings} theme={theme} skipLabel={en ? 'Skip to content' : '본문 바로가기'}
    footer={footer?.(en)}
    header={<header className="tool-header"><div className="top-inner">
      {home ? <a href="/" className="wordmark">{brand}</a> : <strong className="wordmark">{brand}</strong>}
      {navigation && <nav aria-label={en?'Main':'주 메뉴'}>{navigation(en)}</nav>}
      <div className="preferences">
        <button
          className="theme-toggle"
          type="button"
          aria-pressed={isDark}
          aria-label={isDark ? (en ? 'Switch to light mode' : '라이트 모드로 전환') : (en ? 'Switch to dark mode' : '다크 모드로 전환')}
          title={isDark ? (en ? 'Light mode' : '라이트 모드') : (en ? 'Dark mode' : '다크 모드')}
          onClick={()=>update(settings,en,theme==='dark'?'light':'dark')}
        >
          <Icon name={isDark?'sun':'moon'} size={18}/>
        </button>
        <button className="language" type="button" lang={en?'ko':'en'} onClick={()=>update(settings,!en)}>
          <Icon name="globe" size={17}/><span>{en?'한국어':'EN'}</span>
        </button>
        <details ref={panel}>
          <summary aria-label={en?'Display settings':'화면 설정'}>
            <Icon name="settings" size={17}/><span>{en?'Display':'화면 설정'}</span>
          </summary>
          <AccessibilityToolbar value={settings} en={en} compact onChange={next=>update(next,en)}/>
        </details>
      </div>
    </div></header>}>
    {children(en)}
  </AppShell>;
}
