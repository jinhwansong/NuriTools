type FindingCode =
  | 'scheme' | 'punycode' | 'unicodeHost' | 'ipHost' | 'credentials' | 'executable'
  | 'shortener' | 'redirect' | 'port' | 'http' | 'subdomains';

type Finding = { code: FindingCode; severity: 'danger' | 'warn' };
type WifiPayload = { ssid: string; security: string; password: string; hidden: boolean };

export type LinkAnalysis =
  | {
    kind: 'web';
    riskLevel: 'safe' | 'caution' | 'danger';
    findings: Finding[];
    hostname: string;
    registrableDomain: string;
    protocol: string;
    port: string;
    pathname: string;
    query: string;
  }
  | { kind: 'blocked'; riskLevel: 'danger'; findings: Finding[]; protocol: string }
  | { kind: 'wifi'; riskLevel: 'text'; findings: Finding[]; wifi: WifiPayload }
  | { kind: 'email' | 'phone' | 'text'; riskLevel: 'text'; findings: Finding[]; text: string };

const dangerousSchemes = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'blob:']);
const shorteners = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'han.gl', 'me2.do', 'vo.la', 'cutt.ly',
  'is.gd', 'rebrand.ly', 'shorturl.at', 'rb.gy', 'ow.ly', 'goo.gl',
]);
const redirectKeys = new Set(['url', 'redirect', 'redirect_url', 'next', 'target', 'goto', 'return', 'dest', 'continue']);
const twoPartSuffixes = new Set(['co.kr', 'or.kr', 'go.kr', 'ac.kr', 'co.uk', 'co.jp', 'com.au']);
const installer = /\.(apk|exe|scr|msi|bat|cmd|vbs|ps1|dmg|pkg|lnk|hta|jar)[.\s]*$/i;

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseWifiPayload(raw: string): WifiPayload | null {
  const input = raw.trim();
  if (!/^wifi:/i.test(input)) return null;

  const fields = new Map<string, string>();
  let field = '';
  for (let index = 5; index <= input.length; index++) {
    const char = input[index];
    if (char === '\\' && index + 1 < input.length) {
      field += input[++index];
    } else if (char === ';' || char === undefined) {
      const separator = field.indexOf(':');
      if (separator > 0) {
        const key = field.slice(0, separator).toUpperCase();
        if (!fields.has(key)) fields.set(key, field.slice(separator + 1));
      }
      field = '';
    } else {
      field += char;
    }
  }

  const ssid = fields.get('S');
  if (!ssid) return null;
  return {
    ssid,
    security: fields.get('T') || 'nopass',
    password: fields.get('P') ?? '',
    hidden: /^true$/i.test(fields.get('H') ?? ''),
  };
}

export function analyzeLink(raw: string): LinkAnalysis {
  const input = raw.trim();
  const text = (): LinkAnalysis => ({ kind: 'text', riskLevel: 'text', findings: [], text: input });
  // The URL parser ignores these characters even when they appear inside a scheme.
  const normalized = input.replace(/[\t\n\r]/g, '').replace(/^[\u0000-\u0020]+/, '');
  const scheme = /^[a-z][a-z0-9+.-]*:/i.exec(normalized)?.[0].toLowerCase();
  if (scheme && dangerousSchemes.has(scheme)) {
    return { kind: 'blocked', riskLevel: 'danger', protocol: scheme, findings: [{ code: 'scheme', severity: 'danger' }] };
  }
  if (scheme === 'wifi:') {
    const wifi = parseWifiPayload(input);
    return wifi ? { kind: 'wifi', riskLevel: 'text', findings: [], wifi }
      : { kind: 'text', riskLevel: 'text', findings: [], text: '' };
  }
  if (scheme === 'mailto:' || scheme === 'tel:') {
    return { kind: scheme === 'mailto:' ? 'email' : 'phone', riskLevel: 'text', findings: [],
      text: decode(input.slice(input.indexOf(':') + 1).split('?')[0]) };
  }

  const explicitWeb = scheme === 'http:' || scheme === 'https:';
  const webAddress = explicitWeb ? normalized : input;
  const address = (explicitWeb ? webAddress.slice(scheme.length) : webAddress).replace(/^[/\\]+/, '');
  const authority = address.split(/[/\\?#]/, 1)[0];
  const rawHost = authority.slice(authority.lastIndexOf('@') + 1);
  const bareHost = rawHost.startsWith('[') ? rawHost : rawHost.replace(/:\d+$/, '');
  const decodedHost = decode(bareHost);
  const looksLikeBareHost = !/\s/.test(input) && !input.startsWith('\\')
    && (decodedHost.startsWith('[') || /[.\u3002\uff0e\uff61]/.test(decodedHost.replace(/\.$/, '')))
    && (!scheme || authority.includes('@') || /^[^:/\\]+:\d+(?:[/\\?#]|$)/.test(input));
  if (!explicitWeb && !looksLikeBareHost) return text();

  let url: URL;
  try {
    url = new URL(explicitWeb ? webAddress : `https://${address}`);
  } catch {
    return text();
  }

  const hostname = url.hostname.replace(/\.$/, '');
  const labels = hostname.split('.');
  const isIp = hostname.startsWith('[') || /^\d+(?:\.\d+){3}$/.test(hostname);
  const findings: Finding[] = [];
  const add = (code: FindingCode, severity: Finding['severity']) => findings.push({ code, severity });

  if (labels.some(label => label.startsWith('xn--'))) add('punycode', 'danger');
  if (/[^\x00-\x7f]/.test(decodedHost)) add('unicodeHost', 'danger');
  if (isIp) add('ipHost', 'danger');
  if (authority.includes('@') || url.username || url.password) add('credentials', 'danger');
  if (decode(url.pathname).split(/[\/\\;]/).some(segment => installer.test(segment))) add('executable', 'danger');
  if (shorteners.has(hostname.replace(/^www\./, ''))) add('shortener', 'warn');
  if ([...url.searchParams].some(([key, value]) => redirectKeys.has(key.toLowerCase()) && /http|\/\//i.test(decode(value)))) {
    add('redirect', 'warn');
  }
  if (url.port && url.port !== '80' && url.port !== '443') add('port', 'warn');
  if (url.protocol === 'http:') add('http', 'warn');
  if (!isIp && labels.length >= 4) add('subdomains', 'warn');

  const suffixLength = twoPartSuffixes.has(labels.slice(-2).join('.')) ? 2 : 1;
  return {
    kind: 'web',
    riskLevel: findings.some(finding => finding.severity === 'danger') ? 'danger' : findings.length ? 'caution' : 'safe',
    findings,
    hostname,
    registrableDomain: isIp ? hostname : labels.slice(-(suffixLength + 1)).join('.'),
    protocol: url.protocol,
    port: url.port,
    pathname: url.pathname,
    query: url.search,
  };
}
