export interface ReadableDocument {
  title: string;
  paragraphs: string[];
  sentences: string[][];
  charCount: number;
  wordCount: number;
  readingMinutes: number;
  sourceKind: 'html' | 'markdown' | 'text';
}

export const MAX_EASY_READ_BYTES = 4 * 1024 * 1024;

export const SAMPLE_READ_DOC: { ko: string; en: string } = {
  ko: `# [공지] 2026년 어르신 무료 독감 예방접종 및 건강 상담 안내

안녕하세요. 누리동 주민센터 보건복지팀입니다. 환절기를 맞아 관내 어르신과 건강 취약계층을 대상으로 무료 독감 예방접종과 1:1 혈압·혈당 상담을 진행합니다.

접종 기간은 2026년 10월 12일(월)부터 11월 20일(금)까지이며, 평일 오전 9시부터 오후 4시 30분까지 방문하실 수 있습니다. 점심시간(낮 12시~오후 1시)은 소독 및 정비로 잠시 대기하실 수 있습니다.

- 대상: 누리동 거주 만 65세 이상 어르신 및 기초생활수급자
- 장소: 누리동 주민센터 2층 다목적실 (승강기 이용 가능)
- 준비물: 신분증(주민등록증·운전면허증·복지카드 중 1개)
- 문의: 누리동 보건복지팀 02-000-1234 (평일 09:00~18:00)

예방접종 당일에는 무리한 운동이나 사우나를 피하고 충분히 휴식해 주세요. 접종 후 20~30분 동안 대기실에서 이상 반응이 없는지 확인한 뒤 귀가하시기 바랍니다.`,
  en: `# [Notice] 2026 Community Wellness Checkup & Free Shuttle Schedule

Hello from the Nuri Community Center Health & Welfare Desk. This autumn we are offering free seasonal flu vaccinations along with one-on-one blood pressure and glucose checks for older adults and local residents.

Walk-in sessions run Monday through Friday from October 12 to November 20, 2026, between 9:00 AM and 4:30 PM. Please note there is a brief sanitization break between 12:00 PM and 1:00 PM each day.

- Who can attend: Local residents aged 65 and older, plus registered caregivers
- Location: Nuri Community Center, 2nd Floor Hall (step-free elevator access)
- What to bring: One photo ID and your current medication list if applicable
- Support line: 02-000-1234 (Weekdays, 9:00 AM to 6:00 PM)

After your vaccination, please rest in the lounge for 20 to 30 minutes before heading home. Free neighborhood shuttle buses depart every 30 minutes from the main entrance.`,
};

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  middot: '·',
  bull: '•',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  times: '×',
  divide: '÷',
  plusmn: '±',
  rarr: '→',
  larr: '←',
};

const STRIPPED_BLOCKS = [
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'iframe',
  'nav',
  'header',
  'footer',
  'aside',
  'form',
] as const;

const PRE_TITLE_STRIPPED_BLOCKS = ['script', 'style', 'noscript', 'template', 'svg', 'iframe'] as const;

const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'vs',
  'etc',
  'eg',
  'ie',
  'fig',
  'no',
  'tel',
  'inc',
  'ltd',
  'co',
]);

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(?:#x([0-9a-fA-F]{1,6})|#(\d{1,7})|([a-zA-Z]{2,12}));/g, (match, hex, dec, named) => {
    if (hex) {
      const code = Number.parseInt(hex, 16);
      return isSafeCodePoint(code) ? String.fromCodePoint(code) : '';
    }
    if (dec) {
      const code = Number.parseInt(dec, 10);
      return isSafeCodePoint(code) ? String.fromCodePoint(code) : '';
    }
    if (named) {
      const key = named.toLowerCase();
      if (key in NAMED_ENTITIES) return NAMED_ENTITIES[key];
    }
    return match;
  });
}

function isSafeCodePoint(code: number): boolean {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return false;
  if (code >= 0xd800 && code <= 0xdfff) return false;
  return code === 0x09 || code === 0x0a || code === 0x0d || code >= 0x20;
}

function removeTagBlocks(html: string, tags: readonly string[]): string {
  let out = html;
  for (const tag of tags) {
    // Remove innermost matching tag pairs iteratively so nested nav/aside/header blocks strip cleanly.
    const pairRegex = new RegExp(`<${tag}\\b[^>]*>(?:(?!<${tag}\\b)[\\s\\S])*?<\\/${tag}\\s*>`, 'gi');
    let guard = 0;
    while (guard < 16) {
      const next = out.replace(pairRegex, '\n');
      if (next === out) break;
      out = next;
      guard++;
    }
    // Strip any unclosed executable/style blocks to end of input.
    if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'template') {
      const unclosed = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*$`, 'gi');
      out = out.replace(unclosed, '');
    }
  }
  return out;
}

function stripAllHtmlTags(text: string): string {
  return text.replace(/<\/?[a-zA-Z!?][^>]*>/g, '');
}

function cleanInlineText(text: string): string {
  return text.replace(/[\u00A0\t ]+/g, ' ').trim();
}

function looksLikeHtml(raw: string, fileName?: string): boolean {
  if (fileName && /\.(html?|xhtml)$/i.test(fileName)) return true;
  return /<!doctype\s+html|<\/?(?:html|head|body|title|main|article|section|div|p|h[1-6]|ul|ol|li|nav|header|footer|aside|form|script|style|noscript|br|table)\b/i.test(
    raw,
  );
}

function looksLikeMarkdown(raw: string, fileName?: string): boolean {
  if (fileName && /\.(md|markdown|mdx)$/i.test(fileName)) return true;
  return /(?:^|\n)(?:#{1,6}\s+\S|[-*+]\s+\S|>\s+\S|```)/m.test(raw);
}

function extractFirstTagText(html: string, tag: 'title' | 'h1'): string {
  const regex = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, 'i');
  const match = html.match(regex);
  if (!match) return '';
  return cleanInlineText(decodeHtmlEntities(stripAllHtmlTags(match[1])));
}

function cleanMarkdownLine(line: string): string {
  let out = line;
  // Remove leading blockquote markers.
  out = out.replace(/^(?:>\s*)+/, '');
  // Convert markdown images ![alt](url) -> alt, links [label](url) -> label.
  out = out.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  out = out.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  // Unwrap inline code, bold, italic, strikethrough.
  out = out.replace(/`([^`]+)`/g, '$1');
  out = out.replace(/\*\*([^*]+)\*\*/g, '$1');
  out = out.replace(/__([^_]+)__/g, '$1');
  out = out.replace(/~~([^~]+)~~/g, '$1');
  out = out.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?;:]|$)/g, '$1$2');
  out = out.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?;:]|$)/g, '$1$2');
  // Normalize list bullets to a clean visual bullet.
  out = out.replace(/^\s*[-*+]\s+/, '• ');
  return cleanInlineText(out);
}

function isListLine(line: string): boolean {
  return /^(?:•|\d+[.)]|[-*+])\s+/.test(line.trim());
}

function splitParagraphsFromLines(text: string, isMarkdown: boolean): { paragraphs: string[]; mdTitle: string } {
  const rawLines = text.split('\n');
  const paragraphs: string[] = [];
  let mdTitle = '';
  let buffer: string[] = [];
  let inFence = false;

  const flush = () => {
    if (!buffer.length) return;
    const joined = cleanInlineText(buffer.join(' '));
    if (joined) paragraphs.push(joined);
    buffer = [];
  };

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (isMarkdown && /^```/.test(trimmed)) {
      flush();
      inFence = !inFence;
      continue;
    }
    if (!trimmed) {
      flush();
      continue;
    }
    if (isMarkdown && !inFence) {
      if (/^([-*_]\s*){3,}$/.test(trimmed)) {
        flush();
        continue;
      }
      const heading = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*$/);
      if (heading) {
        flush();
        const headingText = cleanMarkdownLine(heading[2]);
        if (headingText) {
          if (!mdTitle && heading[1].length <= 2) {
            mdTitle = headingText;
          }
          paragraphs.push(headingText);
        }
        continue;
      }
    }

    const cleaned = isMarkdown && !inFence ? cleanMarkdownLine(trimmed) : cleanInlineText(trimmed);
    if (!cleaned) continue;

    if (isListLine(cleaned)) {
      flush();
      paragraphs.push(cleaned);
      continue;
    }

    buffer.push(cleaned);
  }
  flush();

  return { paragraphs, mdTitle };
}

export function splitSentences(paragraph: string): string[] {
  const trimmed = cleanInlineText(paragraph);
  if (!trimmed) return [];

  const result: string[] = [];
  let start = 0;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const isEndPunct = ch === '.' || ch === '!' || ch === '?' || ch === '。' || ch === '！' || ch === '？';
    if (!isEndPunct) continue;

    // Skip ellipsis runs or repeated punctuation until the last punctuation character.
    while (i + 1 < trimmed.length && (trimmed[i + 1] === '.' || trimmed[i + 1] === '!' || trimmed[i + 1] === '?')) {
      i++;
    }

    // Consume closing quotes/brackets directly following sentence punctuation.
    let end = i + 1;
    while (end < trimmed.length && /["'”’)\]]/.test(trimmed[end])) {
      end++;
    }

    // Must be at end of paragraph or followed by whitespace.
    if (end < trimmed.length && !/\s/.test(trimmed[end])) {
      continue;
    }

    // Avoid splitting on decimal numbers (e.g. "3.14") or numbered list prefixes ("1. ").
    if (ch === '.') {
      const before = trimmed.slice(start, i);
      if (/^\d+$/.test(before.trim())) continue;
      if (i > 0 && /\d/.test(trimmed[i - 1]) && i + 1 < trimmed.length && /\d/.test(trimmed[i + 1])) continue;
      const wordMatch = before.match(/([a-zA-Z]+)$/);
      if (wordMatch && (wordMatch[1].length === 1 || ABBREVIATIONS.has(wordMatch[1].toLowerCase()))) {
        continue;
      }
    }

    const segment = cleanInlineText(trimmed.slice(start, end));
    if (segment) result.push(segment);

    while (end < trimmed.length && /\s/.test(trimmed[end])) end++;
    start = end;
    i = end - 1;
  }

  if (start < trimmed.length) {
    const tail = cleanInlineText(trimmed.slice(start));
    if (tail) result.push(tail);
  }

  return result.length ? result : [trimmed];
}

function titleFromFileName(fileName?: string): string {
  if (!fileName) return '';
  return cleanInlineText(fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
}

export function extractReadableDocument(raw: string, fileName?: string): ReadableDocument {
  const normalized = raw.replace(/\0/g, '').replace(/\r\n?/g, '\n');
  if (!normalized.trim()) {
    return {
      title: '',
      paragraphs: [],
      sentences: [],
      charCount: 0,
      wordCount: 0,
      readingMinutes: 0,
      sourceKind: looksLikeHtml(normalized, fileName) ? 'html' : looksLikeMarkdown(normalized, fileName) ? 'markdown' : 'text',
    };
  }

  const isHtml = looksLikeHtml(normalized, fileName);
  const isMarkdown = !isHtml && looksLikeMarkdown(normalized, fileName);

  let title = '';
  let paragraphs: string[] = [];

  if (isHtml) {
    // 1. Strip comments and executable/non-text containers before reading title candidates.
    let work = normalized.replace(/<!--[\s\S]*?(?:-->|$)/g, '\n');
    work = removeTagBlocks(work, PRE_TITLE_STRIPPED_BLOCKS);

    const h1Title = extractFirstTagText(work, 'h1');
    const docTitle = extractFirstTagText(work, 'title');
    title = h1Title || docTitle;

    // 2. Remove chrome blocks (<nav>, <header>, <footer>, <aside>, <form>) and <head>.
    work = removeTagBlocks(work, ['head', ...STRIPPED_BLOCKS]);

    // 3. Convert structural HTML boundaries to newlines before stripping remaining tags.
    work = work
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?(?:p|div|section|article|main|blockquote|h[1-6]|hr|table|ul|ol|dl|figure|figcaption|pre)\b[^>]*>/gi, '\n\n')
      .replace(/<\/?(?:li|tr|dt|dd)\b[^>]*>/gi, '\n')
      .replace(/<\/?(?:td|th)\b[^>]*>/gi, ' ');

    const stripped = decodeHtmlEntities(stripAllHtmlTags(work));
    paragraphs = stripped
      .split(/\n{2,}/)
      .flatMap((block) => {
        const lines = block
          .split('\n')
          .map((line) => cleanInlineText(line))
          .filter(Boolean);
        if (!lines.length) return [];
        if (lines.length === 1) return lines;
        // Keep short list/notice lines separate while joining wrapped prose lines cleanly.
        const out: string[] = [];
        let acc: string[] = [];
        for (const line of lines) {
          if (isListLine(line) || line.length <= 64) {
            if (acc.length) {
              out.push(acc.join(' '));
              acc = [];
            }
            out.push(line);
          } else {
            acc.push(line);
          }
        }
        if (acc.length) out.push(acc.join(' '));
        return out;
      })
      .filter(Boolean);
  } else {
    const decoded = decodeHtmlEntities(normalized);
    const parsed = splitParagraphsFromLines(decoded, isMarkdown);
    paragraphs = parsed.paragraphs;
    title = parsed.mdTitle;
  }

  // Fallback title from first short line or filename.
  if (!title && paragraphs.length > 1 && paragraphs[0].length <= 80 && !/[.!?。！？]$/.test(paragraphs[0])) {
    title = paragraphs[0];
  }
  if (!title) {
    title = titleFromFileName(fileName);
  }

  // Avoid duplicating the title verbatim as the first body paragraph when body paragraphs follow.
  if (title && paragraphs.length > 1 && paragraphs[0] === title) {
    paragraphs = paragraphs.slice(1);
  }

  // If HTML had only a title/h1 and everything else was chrome, keep title as a paragraph if paragraphs is empty.
  if (!paragraphs.length && title) {
    paragraphs = [title];
  }

  const sentences = paragraphs.map(splitSentences);
  const fullText = paragraphs.join(' ');
  const charCount = fullText.length;
  const wordCount = fullText ? fullText.split(/\s+/).filter(Boolean).length : 0;
  const readingMinutes = charCount === 0 ? 0 : Math.max(1, Math.ceil(charCount / 450));

  return {
    title,
    paragraphs,
    sentences,
    charCount,
    wordCount,
    readingMinutes,
    sourceKind: isHtml ? 'html' : isMarkdown ? 'markdown' : 'text',
  };
}
