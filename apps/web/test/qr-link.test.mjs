import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeLink, parseWifiPayload } from '../src/tools/qr-link.ts';

const codes = result => result.findings.map(finding => finding.code);

test('reports a Punycode label anywhere in the host as dangerous', () => {
  const result = analyzeLink('https://login.xn--kb-bank-9z1a.com/account');
  assert.equal(result.riskLevel, 'danger');
  assert.ok(codes(result).includes('punycode'));
});

test('detects Cyrillic and Greek lookalikes and non-ASCII hosts that normalize to ASCII', () => {
  for (const url of ['https://аpple.com', 'https://gοv.kr', 'https://ｅxample.com', 'https://%D0%B0pple.com']) {
    const result = analyzeLink(url);
    assert.equal(result.riskLevel, 'danger', url);
    assert.ok(codes(result).includes('unicodeHost'), url);
  }
});

test('finds an APK in a percent-encoded URL path before a query string', () => {
  const result = analyzeLink('https://example.com/update%2EAPK?v=1');
  assert.equal(result.riskLevel, 'danger');
  assert.deepEqual(codes(result), ['executable']);
});

test('detects IPv4, alternate IPv4 notation, and IPv6', () => {
  for (const url of ['https://192.0.2.1', 'https://0x7f000001', 'https://[2001:db8::1]', '[2001:db8::2]:8443']) {
    const result = analyzeLink(url);
    assert.equal(result.riskLevel, 'danger', url);
    assert.ok(codes(result).includes('ipHost'), url);
  }
});

test('extracts the real host and flags both nonempty and empty userinfo', () => {
  for (const address of ['https://gov.kr:login@example.com/', 'https://@example.com/', 'user:pass@example.com/']) {
    const result = analyzeLink(address);
    assert.equal(result.riskLevel, 'danger');
    assert.equal(result.hostname, 'example.com');
    assert.ok(codes(result).includes('credentials'));
  }
  assert.equal(analyzeLink('https://example.com/path/@public').riskLevel, 'safe');
});

test('recognizes a bare URL shortener and normalized hostname', () => {
  const result = analyzeLink('BIT.LY./example');
  assert.equal(result.riskLevel, 'caution');
  assert.equal(result.hostname, 'bit.ly');
  assert.deepEqual(codes(result), ['shortener']);
});

test('flags redirect-style parameters with encoded web destinations', () => {
  const result = analyzeLink('https://example.com/login?RETURN=%2F%2Felsewhere.example&dest=local');
  assert.equal(result.riskLevel, 'caution');
  assert.deepEqual(codes(result), ['redirect']);
  assert.equal(analyzeLink('https://example.com/login?next=%2Faccount').riskLevel, 'safe');
});

test('reports HTTP, non-standard ports, and deep subdomain chains together', () => {
  const result = analyzeLink('http://kbstar.com.login.verify.example.xyz:8080/');
  assert.equal(result.riskLevel, 'caution');
  assert.equal(result.port, '8080');
  assert.deepEqual(codes(result), ['port', 'http', 'subdomains']);
  assert.equal(analyzeLink('https://example.com:80/').riskLevel, 'safe');
  assert.equal(analyzeLink('example.com:8443').port, '8443');
});

test('extracts practical registrable domains for common two-part suffixes', () => {
  for (const host of ['example.co.kr', 'example.or.kr', 'example.go.kr', 'example.ac.kr',
    'example.co.uk', 'example.co.jp', 'example.com.au']) {
    const result = analyzeLink('https://www.' + host + '/');
    assert.equal(result.hostname, 'www.' + host);
    assert.equal(result.registrableDomain, host);
  }
});

test('blocks active schemes, even with casing or embedded whitespace', () => {
  for (const url of [' JAVASCRIPT:void(0)', 'java\tscript:void(0)', 'data:text/plain,hi',
    'vbscript:example', 'file:///notes.txt', 'blob:https://example.com/example']) {
    const result = analyzeLink(url);
    assert.equal(result.kind, 'blocked');
    assert.equal(result.riskLevel, 'danger');
    assert.deepEqual(codes(result), ['scheme']);
  }
});

test('parses Wi-Fi escapes and leaves phone, email, and plain text as text risks', () => {
  const payload = 'WIFI:T:WPA;S:Coffee\\;Guest;P:p\\:a\\\\ss;H:true;;';
  assert.deepEqual(parseWifiPayload(payload), { ssid: 'Coffee;Guest', security: 'WPA', password: 'p:a\\ss', hidden: true });
  assert.deepEqual(analyzeLink(payload).wifi, parseWifiPayload(payload));
  assert.equal(analyzeLink(payload).riskLevel, 'text');
  assert.equal(parseWifiPayload('WIFI:T:nopass;S:Guest;;').security, 'nopass');
  assert.equal(parseWifiPayload('WIFI:P:password;;'), null);
  assert.equal(analyzeLink('WIFI:P:password;;').text, '');
  assert.equal(analyzeLink('mailto:hello%40example.com?subject=Hi').text, 'hello@example.com');
  assert.equal(analyzeLink('tel:+821012345678').kind, 'phone');
  assert.equal(analyzeLink('read this note. today').riskLevel, 'text');
});

test('parses clean HTTPS and bare links without network access', context => {
  const fetch = context.mock.method(globalThis, 'fetch', () => assert.fail('Link analysis must not fetch.'));
  const result = analyzeLink('https://www.gov.kr/portal/main?view=1');
  assert.deepEqual(result, {
    kind: 'web', riskLevel: 'safe', findings: [], hostname: 'www.gov.kr', registrableDomain: 'gov.kr',
    protocol: 'https:', port: '', pathname: '/portal/main', query: '?view=1',
  });
  assert.equal(analyzeLink('example.com/news').riskLevel, 'safe');
  assert.equal(fetch.mock.callCount(), 0);
});
