import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeHtmlEntities,
  extractReadableDocument,
  SAMPLE_READ_DOC,
  splitSentences,
} from '../src/tools/easy-read.ts';

test('extractReadableDocument strips script, style, nav, header, footer, aside, form, and comments safely', () => {
  const messyHtml = `<!doctype html>
<html lang="ko">
<head>
  <title>누리동 주민센터 공지 - 사이트명</title>
  <style>body { color: red; } .ad { display: block; }</style>
  <script>window.alert("xss"); const x = "<h1>fake</h1>";</script>
</head>
<body>
  <!-- hidden comment with <p>secret</p> -->
  <header>
    <nav><a href="/">홈</a><a href="/about">소개</a></nav>
    <h1>2026년 어르신 복지 안내</h1>
  </header>
  <aside>사이드바 광고 배너</aside>
  <main>
    <article>
      <p>첫 번째 안내 문단입니다. 두 번째 문장도 이어집니다!</p>
      <p>준비물은 신분증 &amp; 복지카드입니다. 문의는 &quot;보건복지팀&quot;으로 주세요.</p>
      <noscript>자바스크립트를 켜세요.</noscript>
      <form><input type="text" value="검색" /><button>제출</button></form>
    </article>
  </main>
  <footer>Copyright 2026</footer>
</body>
</html>`;

  const doc = extractReadableDocument(messyHtml, 'notice.html');
  assert.equal(doc.sourceKind, 'html');
  assert.equal(doc.title, '2026년 어르신 복지 안내');
  assert.equal(doc.paragraphs.length, 2);
  assert.equal(doc.paragraphs[0], '첫 번째 안내 문단입니다. 두 번째 문장도 이어집니다!');
  assert.equal(doc.paragraphs[1], '준비물은 신분증 & 복지카드입니다. 문의는 "보건복지팀"으로 주세요.');
  const joined = doc.paragraphs.join(' ');
  assert.doesNotMatch(joined, /xss|alert|color:\s*red|사이드바|Copyright|자바스크립트|제출|secret|홈소개/i);
  assert.deepEqual(doc.sentences[0], ['첫 번째 안내 문단입니다.', '두 번째 문장도 이어집니다!']);
});

test('decodeHtmlEntities decodes named and numeric entities in a single pass without double-unescaping', () => {
  assert.equal(
    decodeHtmlEntities('A&nbsp;&amp;&nbsp;&lt;tag&gt; &quot;hi&quot; &#39;ok&#39; &#65; &#xAC00;'),
    'A & <tag> "hi" \'ok\' A 가',
  );
  // Single-pass safety: &amp;lt; must become &lt;, never <
  assert.equal(decodeHtmlEntities('&amp;lt;script&amp;gt;'), '&lt;script&gt;');
  // Rejects surrogate / invalid control codepoints cleanly
  assert.equal(decodeHtmlEntities('ok&#0;test&#xD800;end'), 'oktestend');
});

test('extractReadableDocument handles Markdown headings, links, bold syntax, and list items', () => {
  const md = `# 주민센터 이용 안내

**운영 시간**은 평일 오전 9시부터 오후 6시까지입니다. 자세한 내용은 [안내 페이지](https://example.org)를 참고하세요.

- 신분증을 꼭 지참해 주세요.
- 문의: 02-000-1234`;

  const doc = extractReadableDocument(md, 'guide.md');
  assert.equal(doc.sourceKind, 'markdown');
  assert.equal(doc.title, '주민센터 이용 안내');
  assert.equal(doc.paragraphs.length, 3);
  assert.equal(
    doc.paragraphs[0],
    '운영 시간은 평일 오전 9시부터 오후 6시까지입니다. 자세한 내용은 안내 페이지를 참고하세요.',
  );
  assert.equal(doc.paragraphs[1], '• 신분증을 꼭 지참해 주세요.');
  assert.equal(doc.paragraphs[2], '• 문의: 02-000-1234');
  assert.equal(doc.sentences[0].length, 2);
});

test('splitSentences preserves decimal numbers, abbreviations, and numbered list markers', () => {
  assert.deepEqual(
    splitSentences('Dr. Kim checked 3.5 liters. Then he noted 2.0 more! Ready?'),
    ['Dr. Kim checked 3.5 liters.', 'Then he noted 2.0 more!', 'Ready?'],
  );
  assert.deepEqual(
    splitSentences('1. 첫째 항목입니다. 둘째 문장입니다.'),
    ['1. 첫째 항목입니다.', '둘째 문장입니다.'],
  );
});

test('readingMinutes uses Math.max(1, Math.ceil(chars / 450)) and handles empty input gracefully', () => {
  const empty = extractReadableDocument('   \n\t  ');
  assert.equal(empty.title, '');
  assert.deepEqual(empty.paragraphs, []);
  assert.deepEqual(empty.sentences, []);
  assert.equal(empty.charCount, 0);
  assert.equal(empty.wordCount, 0);
  assert.equal(empty.readingMinutes, 0);

  const shortDoc = extractReadableDocument('짧은 안내 문장입니다.');
  assert.equal(shortDoc.readingMinutes, 1);
  assert.equal(shortDoc.charCount, '짧은 안내 문장입니다.'.length);
  assert.equal(shortDoc.wordCount, 3);

  const longText = '가'.repeat(901);
  const longDoc = extractReadableDocument(longText);
  assert.equal(longDoc.charCount, 901);
  assert.equal(longDoc.readingMinutes, Math.ceil(901 / 450)); // 3
});

test('SAMPLE_READ_DOC provides realistic KO and EN notices that parse cleanly', () => {
  const ko = extractReadableDocument(SAMPLE_READ_DOC.ko);
  const en = extractReadableDocument(SAMPLE_READ_DOC.en);
  assert.ok(ko.title.includes('공지'));
  assert.ok(ko.paragraphs.length >= 5);
  assert.ok(ko.readingMinutes >= 1);
  assert.ok(en.title.includes('Notice'));
  assert.ok(en.paragraphs.length >= 5);
  assert.ok(en.readingMinutes >= 1);
});

test('extractReadableDocument handles nested nav blocks, unclosed script tags, and title fallback safely', () => {
  const tricky = `<html><head><title>안전 안내</title></head><body>
    <nav>상단 메뉴 <nav>하위 메뉴</nav> 끝</nav>
    <p>안전한 본문 내용입니다.</p>
    <script>const bad = "never show this";`;
  const doc = extractReadableDocument(tricky);
  assert.equal(doc.title, '안전 안내');
  assert.deepEqual(doc.paragraphs, ['안전한 본문 내용입니다.']);
  assert.doesNotMatch(doc.paragraphs.join(' '), /메뉴|never show/i);
});
