import { useEffect, useId, useRef, useState } from 'react';
import { BrowserPlatformAdapter } from '@nuritools/core-sdk/browser';
import { Icon } from '@nuritools/ui';
import { analyzeLink, type LinkAnalysis } from './tools/qr-link';

const browser = new BrowserPlatformAdapter();
const maxImageBytes = 16 * 1024 * 1024;
const maxPayloadLength = 1000;
const riskyExample = 'http://xn--kb-bank-9z1a.com/download/security-update.apk';
const safeExample = 'https://www.gov.kr/portal/main';
const qrOptions = { margin: 4, scale: 6 };
type Correction = 'M' | 'Q' | 'H';

const findingLabels: Record<LinkAnalysis['findings'][number]['code'], [string, string]> = {
  scheme: ['실행이나 로컬 파일 접근에 쓰이는 주소 형식입니다.', 'This scheme can run code or access local data.'],
  punycode: ['도메인에 퓨니코드(xn--)가 있어 익숙한 이름으로 보일 수 있습니다.', 'The domain uses Punycode (xn--) and may resemble a familiar name.'],
  unicodeHost: ['도메인에 다른 문자와 비슷해 보일 수 있는 문자가 있습니다.', 'The domain contains non-ASCII characters that can resemble other letters.'],
  ipHost: ['도메인 이름 대신 IP 주소를 사용합니다.', 'The address uses an IP address instead of a domain name.'],
  credentials: ['주소에 @가 포함되어 실제 접속 주소를 가릴 수 있습니다.', 'An @ in the address can obscure the destination.'],
  executable: ['실행 파일이나 설치 프로그램으로 이어지는 확장자입니다.', 'The path includes an executable or installer extension.'],
  shortener: ['단축 주소라서 최종 목적지를 확인할 수 없습니다.', 'The short link hides the final destination.'],
  redirect: ['쿼리 매개변수에 다른 주소가 들어 있습니다.', 'A query parameter points to another address.'],
  port: ['일반적인 웹 연결과 다른 포트를 사용합니다.', 'The address uses a non-standard web port.'],
  http: ['연결을 암호화하지 않는 HTTP 주소입니다.', 'The address uses unencrypted HTTP.'],
  subdomains: ['실제 도메인 앞에 주소 구간이 여러 개 붙어 있습니다.', 'Several domain labels can make the destination harder to read.'],
};

const riskLabels: Record<LinkAnalysis['riskLevel'], [string, string]> = {
  safe: ['탐지된 위험 신호 없음', 'No risk signals detected'],
  caution: ['열기 전 확인 필요', 'Check before opening'],
  danger: ['위험 신호 감지', 'Risk signal detected'],
  text: ['텍스트 또는 연결 정보', 'Text or connection details'],
};

export function qrLinkInstructions(en: boolean): [string, string][] {
  return en ? [
    ['Inspect a link or QR code', 'Paste a link, choose a QR image, or try an example.'],
    ['Read the actual domain', 'Compare it with the address you expected and review any risk signals.'],
    ['Save your own QR code', 'Enter the exact content you want to share and save it as SVG or PNG.'],
  ] : [
    ['링크나 QR 검사하기', '주소를 붙여 넣거나 QR 이미지 또는 예시를 선택하세요.'],
    ['실제 도메인 확인하기', '예상한 주소와 일치하는지 비교하고 위험 신호를 살펴보세요.'],
    ['내 QR 저장하기', '공유할 내용을 입력하고 SVG 또는 PNG로 저장하세요.'],
  ];
}

async function decodeQrImage(image: Blob): Promise<string | null> {
  const { default: jsQR } = await import('jsqr');
  const bitmap = await createImageBitmap(image);
  try {
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas unavailable');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
  } finally {
    bitmap.close();
  }
}

function canvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not create the PNG.')), 'image/png');
  });
}

function AnalysisResult({ result, en }: { result: LinkAnalysis; en: boolean }) {
  const [showPassword, setShowPassword] = useState(false);
  const language = en ? 1 : 0;
  let rows: [string, string][] = [];
  if (result.kind === 'web') {
    rows = [
      [en ? 'Actual domain' : '실제 도메인', result.registrableDomain],
      [en ? 'Full hostname' : '전체 호스트 이름', result.hostname],
      [en ? 'Protocol' : '프로토콜', result.protocol.slice(0, -1).toUpperCase()],
      [en ? 'Path' : '경로', result.pathname],
      [en ? 'Query' : '쿼리', result.query || '—'],
    ];
    if (result.port) rows.splice(3, 0, [en ? 'Port' : '포트', result.port]);
  } else if (result.kind === 'wifi') {
    rows = [
      [en ? 'Network name (SSID)' : '네트워크 이름 (SSID)', result.wifi.ssid],
      [en ? 'Security' : '보안 방식', result.wifi.security === 'nopass' ? (en ? 'Open' : '개방형') : result.wifi.security],
      [en ? 'Hidden network' : '숨겨진 네트워크', result.wifi.hidden ? (en ? 'Yes' : '예') : (en ? 'No' : '아니요')],
    ];
  } else if (result.kind === 'blocked') {
    rows = [[en ? 'Scheme' : '주소 형식', result.protocol]];
  } else {
    const label = result.kind === 'phone' ? (en ? 'Phone number' : '전화번호')
      : result.kind === 'email' ? (en ? 'Email address' : '이메일 주소') : (en ? 'Text' : '텍스트');
    rows = [[label, result.text || (en ? 'No readable content' : '표시할 내용 없음')]];
  }
  const password = result.kind === 'wifi' ? result.wifi.password : '';

  return <section className="qr-result" aria-label={en ? 'Inspection result' : '검사 결과'}>
    <div className="qr-risk inline-icon" data-risk={result.riskLevel} role="status">
      <Icon name={result.riskLevel === 'safe' ? 'shield' : result.riskLevel === 'text' ? 'qr' : 'shieldAlert'}/>
      <strong>{riskLabels[result.riskLevel][language]}</strong>
    </div>
    <table className="qr-anatomy">
      <tbody>
        {rows.map(([label, value]) => <tr key={label}>
          <th scope="row">{label}</th>
          <td><bdi style={{ overflowWrap: 'anywhere' }}>{value}</bdi></td>
        </tr>)}
        {password && <tr>
          <th scope="row">{en ? 'Password' : '비밀번호'}</th>
          <td>
            {showPassword ? <bdi style={{ overflowWrap: 'anywhere' }}>{password}</bdi> : <span aria-label={en ? 'Hidden' : '숨김'}>••••••••</span>}{' '}
            <button className="chip-btn" type="button" onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? (en ? 'Hide password' : '비밀번호 숨기기') : (en ? 'Show password' : '비밀번호 보기')}
            </button>
          </td>
        </tr>}
      </tbody>
    </table>
    {result.findings.length > 0 && <ul className="qr-findings">
      {result.findings.map(({ code, severity }) => <li key={code}>
        <strong className="qr-severity" data-severity={severity === 'warn' ? 'caution' : severity}>
          {severity === 'danger' ? (en ? 'Danger' : '위험') : (en ? 'Caution' : '주의')}
        </strong>{' '}{findingLabels[code][language]}
      </li>)}
    </ul>}
  </section>;
}

export function QrLinkPanel({ en }: { en: boolean }) {
  const [mode, setMode] = useState<'inspect' | 'create'>('inspect');
  const [input, setInput] = useState('');
  const [analysis, setAnalysis] = useState<{ id: number; value: LinkAnalysis }>();
  const [scanMessage, setScanMessage] = useState('');
  const [scanning, setScanning] = useState(false);
  const [drag, setDrag] = useState(false);
  const [payload, setPayload] = useState('');
  const [correction, setCorrection] = useState<Correction>('M');
  const [preview, setPreview] = useState<{ payload: string; correction: Correction; svg: string }>();
  const [generateError, setGenerateError] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const scanId = useRef(0);
  const inputId = useId();
  const payloadId = useId();
  const correctionId = useId();
  const modeLabel = en ? 'QR and link tool modes' : 'QR·링크 도구 모드';
  const currentSvg = preview?.payload === payload && preview.correction === correction ? preview.svg : '';

  useEffect(() => {
    let active = true;
    if (!payload.trim()) return;
    void import('qrcode').then(({ default: qr }) => qr.toString(payload, {
      ...qrOptions, type: 'svg', errorCorrectionLevel: correction,
    })).then(svg => {
      if (active) setPreview({ payload, correction, svg });
    }).catch(() => {
      if (active) setGenerateError(true);
    });
    return () => { active = false; };
  }, [payload, correction]);

  function inspect(value: string) {
    const id = ++scanId.current;
    const result = analyzeLink(value);
    const hidePayload = result.kind === 'wifi' || (result.kind === 'text' && !result.text);
    setInput(hidePayload ? '' : value);
    setScanning(false);
    setScanMessage('');
    setAnalysis({ id, value: result });
  }

  async function inspectImage(file?: File) {
    const id = ++scanId.current;
    setDrag(false);
    setAnalysis(undefined);
    setInput('');
    setScanMessage('');
    setScanning(false);
    if (file && (file.size > maxImageBytes || (file.type && !file.type.startsWith('image/')))) {
      setScanMessage(en ? 'Choose an image up to 16 MiB.' : '16 MiB 이하 이미지 파일을 선택하세요.');
      return;
    }
    setScanning(true);
    try {
      let image: Blob;
      if (file) {
        image = file;
      } else {
        const { default: qr } = await import('qrcode');
        image = await canvasPng(await qr.toCanvas(riskyExample, qrOptions));
      }
      const value = await decodeQrImage(image);
      if (scanId.current !== id) return;
      if (value === null) {
        setScanMessage(en ? 'No QR code found. Try a clearer image with the entire code visible.'
          : 'QR을 찾지 못했습니다. QR 전체가 보이는 선명한 이미지를 선택하세요.');
      } else {
        inspect(value);
      }
    } catch {
      if (scanId.current === id) setScanMessage(en ? 'This image could not be read. Try a PNG or JPEG.'
        : '이미지를 읽을 수 없습니다. PNG나 JPEG 파일을 선택하세요.');
    } finally {
      if (scanId.current === id) setScanning(false);
    }
  }

  async function save(format: 'svg' | 'png') {
    if (!currentSvg) return;
    setDownloadError(false);
    setSaving(true);
    try {
      if (format === 'svg') {
        await browser.exportFile('qr-code.svg', new TextEncoder().encode(currentSvg));
      } else {
        const { default: qr } = await import('qrcode');
        const blob = await canvasPng(await qr.toCanvas(payload, { ...qrOptions, errorCorrectionLevel: correction }));
        await browser.exportFile('qr-code.png', new Uint8Array(await blob.arrayBuffer()));
      }
    } catch {
      setDownloadError(true);
    } finally {
      setSaving(false);
    }
  }

  return <div className="split-work qr-workspace">
    <section className="surface file-work qr-panel" aria-label={modeLabel}>
      <div className="pdf-modes tool-tabs qr-modes" role="group" aria-label={modeLabel}>
        <button type="button" className="chip-btn" aria-pressed={mode === 'inspect'} onClick={() => setMode('inspect')}>
          <Icon name="shield" size={18}/>{en ? 'Inspect link or QR' : '링크·QR 안전 검사'}
        </button>
        <button type="button" className="chip-btn" aria-pressed={mode === 'create'} onClick={() => setMode('create')}>
          <Icon name="qr" size={18}/>{en ? 'Create permanent QR' : '만료 없는 무료 QR 만들기'}
        </button>
      </div>
      {mode === 'inspect' ? <>
        <form className="qr-inspect" onSubmit={event => { event.preventDefault(); inspect(input); }}>
          <div className="preview-input">
            <label htmlFor={inputId}>{en ? 'Link or QR text' : '링크 또는 QR 텍스트'}</label>
            <div className="preview-input-row">
              <input id={inputId} type="text" autoComplete="off" spellCheck={false}
                value={input} placeholder="https://"
                onChange={event => {
                  scanId.current++;
                  setInput(event.target.value);
                  setAnalysis(undefined);
                  setScanMessage('');
                  setScanning(false);
                }}/>
              <button className="nuri-btn nuri-btn--primary" type="submit" disabled={!input.trim()}>
                <Icon name="search" size={18}/>{en ? 'Inspect' : '검사하기'}
              </button>
            </div>
          </div>
        </form>
        <div className="qr-samples">
          <button type="button" className="chip-btn" onClick={() => inspect(riskyExample)}>
            {en ? 'Try a suspicious link' : '예시 큐싱 링크 체험'}
          </button>{' '}
          <button type="button" className="chip-btn" onClick={() => inspect(safeExample)}>
            {en ? 'Try a normal link' : '예시 정상 링크 체험'}
          </button>
        </div>
        <div className="file-zone qr-file-zone" data-drag={drag}
          onDragOver={event => { event.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={event => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) void inspectImage(file); else setDrag(false); }}>
          <strong className="inline-icon"><Icon name="qr" size={20}/>{en ? 'Drop a QR image here' : 'QR 이미지를 끌어 놓으세요'}</strong>
          <p className="file-limits">{en ? 'One image, up to 16 MiB' : '이미지 1장 · 최대 16 MiB'}</p>
          <input ref={picker} hidden type="file" accept="image/*" onChange={event => {
            const file = event.currentTarget.files?.[0];
            if (file) void inspectImage(file);
            event.currentTarget.value = '';
          }}/>
          <button type="button" className="chip-btn" onClick={() => picker.current?.click()}>
            <Icon name="upload" size={18}/>{en ? 'Choose image' : '이미지 선택'}
          </button>
        </div>
        <button type="button" className="text-action" onClick={() => void inspectImage()}>
          <Icon name="play" size={16}/>{en ? 'Try a sample QR image' : '예시 QR 이미지로 해보기'}
        </button>
        {scanning && <p className="qr-status" role="status">{en ? 'Reading QR image…' : 'QR 이미지 읽는 중…'}</p>}
        {scanMessage && <p className="qr-status" role="alert">{scanMessage}</p>}
        {analysis && <AnalysisResult key={analysis.id} result={analysis.value} en={en}/>}
      </> : <div className="qr-create">
        <div className="preview-input">
          <label htmlFor={payloadId}>{en ? 'Text, link, or Wi-Fi payload' : '텍스트, 링크 또는 Wi-Fi 정보'}</label>
          <textarea id={payloadId} rows={4} maxLength={maxPayloadLength} autoComplete="off" spellCheck={false}
            style={{ boxSizing: 'border-box' }}
            value={payload} onChange={event => { setPreview(undefined); setGenerateError(false); setDownloadError(false); setPayload(event.target.value); }}/>
          <span className="file-limits">{payload.length} / {maxPayloadLength}</span>
        </div>
        <div className="qr-correction">
          <label htmlFor={correctionId}>{en ? 'Error correction' : '오류 복원 수준'}</label>{' '}
          <select id={correctionId} value={correction} onChange={event => {
            setPreview(undefined);
            setGenerateError(false);
            setDownloadError(false);
            setCorrection(event.target.value as Correction);
          }}>
            <option value="M">{en ? 'M (standard)' : 'M (표준)'}</option>
            <option value="Q">{en ? 'Q (high)' : 'Q (높음)'}</option>
            <option value="H">{en ? 'H (highest)' : 'H (가장 높음)'}</option>
          </select>
        </div>
        {generateError && <p role="alert">{en ? 'This content does not fit at this correction level. Shorten it or choose a lower level.'
          : '이 복원 수준에서는 내용을 모두 담을 수 없습니다. 입력을 줄이거나 복원 수준을 낮추세요.'}</p>}
        {currentSvg && <figure className="qr-preview">
          <img src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(currentSvg)} width={260} height={260}
            style={{ display: 'block', maxWidth: '100%', height: 'auto' }} alt={en ? 'Generated QR code preview' : '생성한 QR 코드 미리보기'}/>
        </figure>}
        <div className="qr-downloads">
          <button type="button" className="nuri-btn nuri-btn--primary" disabled={!currentSvg || saving} onClick={() => void save('svg')}>
            <Icon name="download" size={18}/>{en ? 'Save SVG' : 'SVG 저장'}
          </button>{' '}
          <button type="button" className="chip-btn" disabled={!currentSvg || saving} onClick={() => void save('png')}>
            <Icon name="download" size={18}/>{en ? 'Save PNG' : 'PNG 저장'}
          </button>
        </div>
        {downloadError && <p role="alert">{en ? 'Could not start the download. Try again.' : '다운로드를 시작하지 못했습니다. 다시 시도하세요.'}</p>}
      </div>}
    </section>
    <aside className="surface guide-aside">
      <h2 className="inline-icon"><Icon name="book"/>{en ? 'How to use' : '사용 방법'}</h2>
      <ol className="steps">{qrLinkInstructions(en).map(([title, body]) =>
        <li key={title}><div><strong>{title}</strong><p>{body}</p></div></li>)}
      </ol>
      <div className="caution">
        <strong className="inline-icon"><Icon name="shieldAlert" size={18}/>{en ? 'Before opening a link' : '링크를 열기 전에'}</strong>
        <p>{en ? 'This tool never opens links automatically. It checks the text on this device and cannot verify who runs the site.'
          : '링크를 절대 자동으로 열지 않습니다. 이 기기에서 주소의 형태만 검사하므로 사이트 운영자는 확인할 수 없습니다.'}</p>
      </div>
    </aside>
  </div>;
}
