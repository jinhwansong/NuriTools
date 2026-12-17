import React, { useEffect, useRef, useState } from 'react';
import { ToolShell, Icon, ToolArt, type ToolKind, StatusBadge } from '@nuritools/ui';
import { getCatalogProducts, getProductById } from '@nuritools/catalog';
import { Workspace, instructions } from '@nuritools/meta-cleaner/workspace';
import { ContrastPanel } from './ContrastPanel';
import { PdfPanel, pdfInstructions } from './PdfPanel';
import { QrLinkPanel, qrLinkInstructions } from './QrLinkPanel';
import { CleanArchivePanel, cleanArchiveInstructions } from './CleanArchivePanel';
import { FaceShieldPanel, faceShieldInstructions } from './FaceShieldPanel';
import { CleanSpacePanel, cleanSpaceInstructions } from './CleanSpacePanel';
import { EasyReadPanel, easyReadInstructions } from './EasyReadPanel';

type ToolCategory = 'all' | 'privacy' | 'docs' | 'a11y';

const tools = [
  {
    kind: 'photo' as ToolKind,
    id: 'meta-cleaner',
    group: 'privacy' as const,
    title: 'Remove photo metadata',
    formats: 'JPG/JPEG, PNG, WebP, HEIC',
    formatsEn: 'JPG/JPEG, PNG, WebP, HEIC',
    keywords: '사진 위치 메타데이터 GPS EXIF jpg jpeg png webp heic heif 아이폰 iphone 누리클린 이미지 카메라 촬영 장소 날짜 삭제 제거 개인정보 photo image camera location metadata privacy',
    desc: [
      '사진에 기록된 위치와 촬영 정보를 확인하고 지운 사본을 저장해요. 아이폰 HEIC도 깨끗한 JPG로 변환합니다.',
      'Inspect EXIF, location, and camera details—or convert iPhone HEIC locally to a clean JPG copy.',
    ],
  },
  {
    kind: 'document' as ToolKind,
    id: 'document-cleaner',
    group: 'docs' as const,
    title: 'Remove document details',
    formats: 'PDF, DOCX, XLSX, PPTX, HWPX',
    formatsEn: 'PDF, DOCX, XLSX, PPTX, HWPX',
    keywords: '문서 메타데이터 누리클린 워드 한글 엑셀 파워포인트 회사 작성자 이름 속성 보고서 제출 오피스 pdf docx xlsx pptx hwpx word excel powerpoint hwp author company properties',
    desc: [
      '문서에 남은 작성자, 회사명 등 기본 속성을 확인하고 지운 사본을 저장해요.',
      'Inspect and clear supported author, company, and app properties from documents locally.',
    ],
  },
  {
    kind: 'pdf' as ToolKind,
    id: 'safe-pdf',
    group: 'docs' as const,
    title: 'Merge & arrange PDFs',
    formats: 'PDF · 병합·나누기·회전',
    formatsEn: 'PDF · Merge · Split · Rotate',
    keywords: 'pdf 누리pdf 합치기 병합 나누기 분할 추출 페이지 쪽 삭제 회전 순서 정리 문서 보고서 등본 merge split rotate delete reorder pages',
    desc: [
      '여러 PDF를 합치거나 원하는 쪽만 골라 삭제·회전·개별 ZIP 나누기까지 처리해요.',
      'Merge PDFs or extract, delete, rotate, reorder, and split selected pages into a ZIP locally.',
    ],
  },
  {
    kind: 'qr' as ToolKind,
    id: 'safe-qr-linkcheck',
    group: 'privacy' as const,
    title: 'SafeQR & link inspector',
    formats: 'URL, QR 이미지 · SVG/PNG',
    formatsEn: 'URL, QR Image · SVG/PNG',
    keywords: 'qr 큐알 큐싱 피싱 링크 url 도메인 사칭 punycode apk 검사 생성 무료 영구 link phishing inspect decode generate wifi',
    desc: [
      '링크를 열지 않고 사칭 도메인·위험 설치 파일 여부를 오프라인 검사하고 만료 없는 QR을 만들어요.',
      'Inspect suspicious URLs and QR images offline without opening them, and generate permanent QR codes.',
    ],
  },
  {
    kind: 'blur' as ToolKind,
    id: 'faceshield-local',
    group: 'privacy' as const,
    title: 'FaceShield privacy blur',
    formats: 'JPG, PNG, WebP · 모자이크',
    formatsEn: 'JPG, PNG, WebP · Blur & Mosaic',
    keywords: '초상권 모자이크 블러 얼굴 가리기 사진 단체사진 어린이집 학교 프라이버시 blur mosaic redact face privacy photo mask',
    desc: [
      '단체 사진 속 얼굴과 민감 영역을 모자이크·블러 처리하고 동의한 사람만 클릭으로 해제해요.',
      'Apply mosaic, blur, or solid masks locally in your browser and toggle individual regions on or off.',
    ],
  },
  {
    kind: 'archive' as ToolKind,
    id: 'clean-archive',
    group: 'docs' as const,
    title: 'CleanArchive ZIP tool',
    formats: 'ZIP · 한글 NFC/CP949 복원',
    formatsEn: 'ZIP · Korean NFC/CP949 Fix',
    keywords: '압축 압축해제 zip 클린아카이브 한글 깨짐 자소분리 nfd nfc cp949 euc-kr 위장 실행파일 이중확장자 archive unzip compress security',
    desc: [
      '광고 없이 ZIP 속 깨진 한글 이름을 복원하고 위장 실행파일을 사전 경고하며 깨끗한 ZIP을 만들어요.',
      'Repair broken Korean filenames (NFD/CP949), flag disguised executables, and pack clean ZIP files offline.',
    ],
  },
  {
    kind: 'space' as ToolKind,
    id: 'cleanspace-finder',
    group: 'docs' as const,
    title: 'CleanSpace duplicate finder',
    formats: 'SHA-256 · dHash 유사 사진',
    formatsEn: 'SHA-256 · dHash Similar Photos',
    keywords: '중복 파일 사진 정리 용량 대용량 연사 유사 클린스페이스 sha256 dhash duplicate cleaner space storage finder folder csv',
    desc: [
      '폴더 속 완전 중복 파일과 유사한 연사 사진을 비교해 원본 보존 추천과 정리 목록을 만들어요.',
      'Find exact duplicates via SHA-256 and burst-similar photos via perceptual dHash, then export cleanup lists.',
    ],
  },
  {
    kind: 'read' as ToolKind,
    id: 'easyread-companion',
    group: 'a11y' as const,
    title: 'EasyRead & voice reader',
    formats: 'TXT, MD, HTML · 큰글씨·낭독',
    formatsEn: 'TXT, MD, HTML · Large Print & TTS',
    keywords: '이지리드 큰글씨 낭독 읽기 자 음성 tts 공지사항 뉴스 기사 저시력 어르신 접근성 read aloud reader accessibility large print speech',
    desc: [
      '복잡한 글과 공지사항을 큰 글씨·읽기 자 화면으로 정돈하고 기기 음성으로 편안하게 들어요.',
      'Strip clutter into a distraction-free large-print reader with focus ruler and local OS speech playback.',
    ],
  },
  {
    kind: 'color' as ToolKind,
    id: 'color-access-guard',
    group: 'a11y' as const,
    title: 'Check color contrast',
    formats: 'HEX, RGB, HSL · WCAG',
    formatsEn: 'HEX, RGB, HSL · WCAG',
    keywords: '색상 컬러액세스 가드 색깔 대비 명암비 글자색 배경색 가독성 검사 접근성 저시력 큰글씨 color contrast wcag readability accessibility hex rgb hsl',
    desc: [
      '글자색과 배경색이 누구나 읽기 좋은 조합인지 WCAG AA·AAA 기준으로 바로 확인해요.',
      'Measure text-to-background contrast against WCAG AA and AAA levels with instant AA color suggestions.',
    ],
  },
] as const;

const PLANNED_EN: Record<string, { name: string; category: string; keywords: string }> = {
  'cleancut-ai': { name: 'NuriCut AI (Background Remover)', category: 'Local AI Media', keywords: 'background remove cutout image' },
  'clearvoice-studio': { name: 'ClearVoice Studio (Noise Reducer)', category: 'Local AI Media', keywords: 'audio voice noise reduce denoise' },
  'voicelocal-kr': { name: 'VoiceLocal KR (Offline Korean TTS)', category: 'Local AI Media', keywords: 'tts speech voice read aloud' },
  'pixelboost': { name: 'PixelBoost (Local Image Upscaler)', category: 'Local AI Media', keywords: 'upscale image resolution sharpen' },
  'secure-trans': { name: 'SecureTrans (Offline Translator)', category: 'Local AI Media', keywords: 'translate offline korean english' },
  'localdrop-public': { name: 'LocalDrop (LAN File Transfer)', category: 'Privacy & Security', keywords: 'local transfer wifi lan share' },
  'openmodel-hub': { name: 'OpenModel Hub (Shared Model Manager)', category: 'Local AI Infrastructure', keywords: 'model hub onnx sha256 hardware' },
};

const CATEGORIES: { id: ToolCategory; ko: string; en: string }[] = [
  { id: 'all', ko: '전체', en: 'All' },
  { id: 'privacy', ko: '개인정보·보안', en: 'Privacy & Security' },
  { id: 'docs', ko: '문서·압축·정리', en: 'Docs & Files' },
  { id: 'a11y', ko: '접근성·읽기', en: 'Accessibility' },
];

type Tool = (typeof tools)[number];
const pathOf = (tool: Tool) => getProductById(tool.id)!.instantWebPath!;
const nameOf = (tool: Tool, en: boolean) => (en ? tool.title : getProductById(tool.id)!.name);
const formatsOf = (tool: Tool, en: boolean) => (en ? tool.formatsEn : tool.formats);
const planned = getCatalogProducts().filter((p) => p.devStatus === 'planned');

function steps(kind: ToolKind, en: boolean): string[][] {
  if (kind === 'photo' || kind === 'document') return instructions(kind, en);
  if (kind === 'pdf') return pdfInstructions(en);
  if (kind === 'qr') return qrLinkInstructions(en);
  if (kind === 'blur') return faceShieldInstructions(en);
  if (kind === 'archive') return cleanArchiveInstructions(en);
  if (kind === 'space') return cleanSpaceInstructions(en);
  if (kind === 'read') return easyReadInstructions(en);
  return en
    ? [
        ['Pick or paste two colors', 'Use the color pickers, paste HEX, rgb(), or hsl(), or try a preset combination.'],
        ['Check WCAG ratings', 'Review the live ratio and AA/AAA results for normal body text and large text.'],
        ['Improve readability', 'If normal AA fails, apply the closest hue-preserving text or background color suggestion.'],
      ]
    : [
        ['두 색상 고르기', '색상 칸을 눌러 고르거나 HEX·rgb()·hsl() 코드를 붙여넣거나 예시 조합을 눌러 보세요.'],
        ['명암비와 등급 확인', '미리보기 아래에서 명암비 숫자와 일반 글자 AA·AAA, 큰 글자 AA 충족 여부를 확인하세요.'],
        ['읽기 쉬운 색으로 조정', '일반 AA에 미달하면 비슷한 색감으로 AA 맞추기 버튼으로 바로 조정하고 되돌릴 수 있어요.'],
      ];
}

function guideDetails(kind: ToolKind, en: boolean): [string, string][] {
  if (kind === 'photo')
    return en
      ? [
          ['Try a sample first', 'Not ready to use your own photo? Open the tool and press "Try a sample photo" to test the full flow safely with a built-in PNG.'],
          ['Supported formats & limits', 'Handles up to 20 JPEG, PNG, WebP, or iPhone HEIC/HEIF still images at a time (32 MiB each, 96 MiB total). Save copies one by one or download selected copies in a ZIP. Files with nothing to remove are excluded from the ZIP. JPEG orientation is preserved when possible, and HEIC photos are converted locally into metadata-free JPG copies while keeping your original HEIC file untouched. Faces, visible text, and unsupported proprietary tags remain.'],
          ['JPGs with extra data', 'If you see “Save still photo only”, the copy keeps the first still photo and skips data after it, including any video or additional images. In multi-file mode these files stay unchecked for ZIP download unless you select them. Keep the original to retain these features.'],
          ['Check your saved copy', 'Open the downloaded .clean copy before sharing to confirm orientation and visual contents, or drop the saved copy back into the tool to verify 0 removable items remain.'],
        ]
      : [
          ['예시 파일로 먼저 해보기', '작업 화면에서 “예시 사진으로 해보기”를 누르면 내 사진 없이도 정보 확인부터 사본 저장까지 연습할 수 있어요.'],
          ['지원 범위와 한계', 'JPEG, PNG, WebP 정지 이미지와 아이폰 HEIC/HEIF 사진을 한 번에 최대 20장(파일당 32 MiB, 합계 96 MiB)까지 처리합니다. 사본을 하나씩 받거나 선택한 사본을 ZIP으로 묶어 저장할 수 있으며, 제거할 항목이 없는 파일은 ZIP에서 제외됩니다. JPEG 세로 회전 방향은 가능한 경우 보존하고, HEIC 사진은 브라우저 안에서 위치·촬영 정보가 없는 정지 JPG 사본으로 변환합니다(원본 HEIC 유지). 사진 속 얼굴·글자·지원 밖의 사설 태그는 그대로 남습니다.'],
          ['JPG에 추가 데이터가 있을 때', '“정지 사진만 저장”이 보이면 사본에는 첫 번째 사진만 담깁니다. 여러 파일 작업에서는 사용자가 직접 체크해야 ZIP에 포함됩니다. 사진 뒤의 동영상, 추가 사진, HDR 정보가 필요하면 원본을 보관하세요.'],
          ['저장 사본 확인하기', '사본은 원래 확장자 앞에 .clean이 붙습니다. 예를 들어 photo.jpg는 photo.clean.jpg로 저장됩니다. 공유하기 전에 사본을 열어 방향과 화면 내용을 확인하거나, 저장한 사본을 도구에 다시 넣어 제거할 항목이 0개인지 확인하세요.'],
        ];
  if (kind === 'document')
    return en
      ? [
          ['Try a sample first', 'Open the tool and press "Try a sample PDF" to see how author and app properties are detected and cleared before testing your own file.'],
          ['Supported formats & limits', 'Handles up to 20 unprotected PDF, DOCX, XLSX, PPTX, or HWPX files at a time (32 MiB each, 96 MiB total), with individual or ZIP copy downloads. Password-protected, digitally signed, or legacy binary formats (.doc, .xls, .ppt, .hwp) are not supported. Body text, comments, revision history, and attachments remain.'],
          ['PDF and archival copies', 'Document-level XMP is removed. Page metadata and custom fields can remain. Keep the original for archival use as the copy may no longer meet PDF/A requirements.'],
          ['Check your saved copy', 'Open the saved copy (for example, report.clean.pdf) in your document viewer to verify layout and text, check File Properties, or run the saved copy through the tool again to confirm supported properties were cleared.'],
        ]
      : [
          ['예시 파일로 먼저 해보기', '작업 화면에서 "예시 문서로 해보기"를 누르면 내장된 예시 PDF로 작성자·프로그램 속성 검출과 사본 저장 과정을 먼저 연습할 수 있어요.'],
          ['지원 범위와 한계', '암호나 전자서명이 없는 PDF, DOCX, XLSX, PPTX, HWPX 파일을 한 번에 최대 20개(파일당 32 MiB, 합계 96 MiB)까지 처리하고 개별 저장 또는 ZIP 저장을 지원합니다. 구형 문서(.doc, .xls, .ppt, .hwp)와 암호화·서명 문서는 지원하지 않으며, 본문·댓글·변경 기록·첨부 파일은 그대로 남습니다.'],
          ['PDF 보관 시 주의', '문서 전체의 XMP 정보는 지워지지만 개별 페이지 정보와 사용자 정의 속성은 남을 수 있습니다. 사본이 PDF/A 보존 기준을 충족하지 못할 수 있으니 보관용 원본을 유지하세요.'],
          ['저장 사본 확인하기', '사본 이름에는 보고서.clean.pdf처럼 확장자 앞에 .clean이 붙습니다. 제출·공유 전에 사본을 열어 문서 모양과 파일 속성을 확인하거나, 사본을 도구에 다시 넣어 지원 속성이 비워졌는지 확인하세요.'],
        ];
  if (kind === 'pdf')
    return en
      ? [
          ['Try sample PDFs first', 'Open the tool and press "Try a sample PDF" (3 pages) or switch to Merge and press "Try two sample PDFs" to practice before using your own files.'],
          ['Supported scope & limits', 'Works locally on unprotected PDFs up to 32 MiB each (2–20 files, 96 MiB total when merging; 2–100 selected pages when splitting into a ZIP with your chosen order and rotations). Supports on-demand page thumbnail previews, page ranges (like 3-2, 1), deletion, 90° rotation, reordering, and optional basic property cleanup.'],
          ['What is not supported', 'Password-protected or digitally signed PDFs are rejected. Forms, bookmarks, and PDF/A conformance may change, so keep your original files.'],
        ]
      : [
          ['예시 PDF로 먼저 해보기', '작업 화면에서 "예시 PDF로 해보기"(3쪽) 또는 합치기 탭의 "예시 PDF 2개로 해보기"로 먼저 연습할 수 있어요.'],
          ['지원 범위와 한계', '암호나 전자서명이 없는 PDF를 파일당 최대 32 MiB(합치기 2~20개·합계 96 MiB, 선택한 2~100쪽 개별 PDF ZIP 분할)까지 브라우저 안에서 처리합니다. 화면에 보이는 쪽부터 미리보기 썸네일을 표시하며, 범위 입력(예: 3-2, 1), 쪽 삭제·90° 회전·순서 이동, 선택한 쪽·회전을 반영한 개별 PDF(ZIP) 분할과 기본 속성 함께 지우기를 지원합니다.'],
          ['주의할 점', '암호화·서명된 PDF는 지원하지 않으며, 양식·책갈피·PDF/A 보존 기준은 달라질 수 있으니 원본은 따로 보관하세요.'],
        ];
  if (kind === 'qr')
    return en
      ? [
          ['Offline inspection without opening', 'Paste a URL or upload a QR image (up to 16 MiB) to check Punycode, homograph spoofing, IP links, URL shorteners, redirect parameters, and dangerous executable downloads locally without visiting the destination.'],
          ['Permanent static QR codes', 'Generated SVG and PNG QR codes encode your text directly with zero tracking redirects and never expire.'],
          ['Honest limits', 'Offline structure checks cannot look up live blocklists or verify whether a newly registered normal-looking domain is trustworthy.'],
        ]
      : [
          ['접속 없이 오프라인 검사', '의심스러운 문자 링크를 붙여넣거나 QR 사진(최대 16 MiB)을 올리면 실제 사이트에 접속하지 않고 Punycode·혼동 문자·IP 링크·단축 주소·리다이렉트·APK/실행파일 유도 여부를 점검합니다.'],
          ['만료 없는 무료 정적 QR', '생성한 SVG·PNG QR 코드는 추적 서버를 거치지 않고 입력 내용을 직접 담아 영구적으로 만료되지 않습니다.'],
          ['지원 한계', '외부 차단 목록 서버에 조회하지 않으므로 구조가 정상인 신규 사기 도메인 여부는 기관 공식 주소와 한 번 더 대조하세요.'],
        ];
  if (kind === 'blur')
    return en
      ? [
          ['Interactive privacy masking', 'Drag directly over faces, license plates, or personal details (or use keyboard controls) to apply mosaic, Gaussian blur, or solid fill. Click any region or checkbox to unblur consenting people.'],
          ['Clean local export', 'Saves a new metadata-free PNG or JPG copy while leaving your original image untouched.'],
          ['Auto-detection honesty', 'Uses built-in browser FaceDetector where available; manual drag masking works offline in every browser.'],
        ]
      : [
          ['드래그 가리기와 동의자 해제', '사진 위를 드래그하거나 키보드로 영역을 추가해 모자이크·블러·단색 가림을 적용하고, 클릭이나 목록 체크로 동의한 사람만 바로 해제할 수 있어요.'],
          ['메타데이터 없는 새 사본 저장', '원본은 건드리지 않고 편집한 결과만 깨끗한 PNG 또는 JPG 사본으로 내려받습니다.'],
          ['자동 탐지 안내', '브라우저가 네이티브 FaceDetector를 지원하는 경우 자동 탐지 버튼이 표시되며, 모든 브라우저에서 수동 드래그 편집이 오프라인으로 동작합니다.'],
        ];
  if (kind === 'archive')
    return en
      ? [
          ['Korean filename repair & safety scan', 'Inspects ZIP central directories before extraction to repair macOS NFD Korean decomposition and Windows CP949/EUC-KR garbled filenames, while flagging double-extension executables, ZIP Slip paths, and ZIP bombs.'],
          ['Create clean UTF-8 ZIPs', 'Bundle up to 50 local files (96 MiB total) into clean NFC-normalized ZIP archives with zero ads or uploads.'],
          ['Format scope', 'Web mode handles ZIP files up to 96 MiB; multi-GB folder archives and 7z/TAR formats are planned for the desktop build.'],
        ]
      : [
          ['한글 깨짐 복원과 사전 위험 검사', 'ZIP 압축을 풀기 전에 맥 한글 자소 분리(NFD→NFC)와 윈도우 CP949 깨짐을 자동 복원하고, 이중 확장자 위장 실행 파일·경로 탈출(../)·ZIP 폭탄을 먼저 경고합니다.'],
          ['깨끗한 ZIP 만들기', '최대 50개 파일(합계 96 MiB)을 광고 없이 브라우저 안에서 UTF-8 NFC 표준 ZIP으로 묶을 수 있어요.'],
          ['지원 범위', '웹 도구는 96 MiB 이하 ZIP을 지원하며, 수 GB 폴더 및 7z·TAR 형식은 추후 데스크톱 앱에서 확장할 예정입니다.'],
        ];
  if (kind === 'space')
    return en
      ? [
          ['Exact & perceptual photo scan', 'Select a folder or up to 500 files locally to group exact duplicates (Web Crypto SHA-256) and burst-similar photos (64-bit dHash), recommending the highest-resolution original to keep.'],
          ['Cleanup checklist export', 'Download safe CSV or JSON cleanup lists to review before deleting files yourself.'],
          ['Browser sandbox honesty', 'Web browsers cannot delete files directly from your disk or OS Trash; your original files are never modified.'],
        ]
      : [
          ['완전 중복과 유사 연사 사진 탐지', '폴더나 최대 500개 파일을 로컬에서 스캔해 SHA-256 완전 중복과 64비트 dHash 유사 사진을 묶고, 해상도가 가장 높은 원본 1장을 보존 추천합니다.'],
          ['정리 목록 내보내기', '분석 결과를 CSV 또는 JSON 정리 목록으로 내려받아 직접 확인하며 안전하게 정리할 수 있어요.'],
          ['브라우저 보안 안내', '웹 브라우저는 내 PC 파일을 직접 삭제하지 않으며 읽기 전용으로 분석만 수행합니다.'],
        ];
  if (kind === 'read')
    return en
      ? [
          ['Clutter-free large print', 'Paste messy web articles or open local .txt, .md, or .html files (up to 4 MiB) to strip tags safely and read with adjustable font size, line height, high-contrast themes, and an interactive reading ruler.'],
          ['Local OS voice playback', 'Listen paragraph-by-paragraph with adjustable speed using your device’s built-in speech synthesis—zero cloud upload.'],
          ['Voice availability', 'Available Korean or English voices depend on your operating system and browser settings.'],
        ]
      : [
          ['큰 글씨·읽기 자 보기', '복잡한 웹 글을 붙여넣거나 로컬 .txt·.md·.html 파일(최대 4 MiB)을 열면 불필요한 태그를 안전하게 걷어내고 글자 크기·줄 간격·고대비 테마·읽기 자로 편하게 볼 수 있어요.'],
          ['기기 음성으로 바로 듣기', '외부 서버로 보내지 않고 기기 내장 음성으로 문단별 하이라이트와 속도 조절 낭독을 지원합니다.'],
          ['음성 안내', '사용 가능한 한국어·영어 음색은 사용 중인 운영체제와 브라우저에 설치된 음성에 따라 달라집니다.'],
        ];
  return en
    ? [
        ['Try sample presets', 'Not sure what HEX code to enter? Use the sample buttons (Default, Dark surface, Low contrast) to see passing and failing states immediately.'],
        ['Supported scope & limits', 'Checks flat foreground and background sRGB color pairs (HEX, rgb(), hsl()) using WCAG 2.x relative luminance (4.5:1 normal AA, 7:1 normal AAA, 3:1 large AA). It does not evaluate gradients, photo backgrounds, transparency, or font weight rendering.'],
        ['Verify in real context', 'Always check both the heading and 16px body preview, and test your final page or document with browser zoom and high-contrast settings enabled.'],
      ]
    : [
        ['예시 조합으로 먼저 해보기', '색상 코드가 익숙하지 않다면 예시 조합(기본 조합·어두운 바탕·대비 부족 예시)을 눌러 충족과 미달 화면을 바로 비교해 보세요.'],
        ['지원 범위와 한계', '단색 글자색과 단색 배경색(HEX·rgb()·hsl())의 WCAG 2.x 명암비를 계산합니다(일반 AA 4.5:1, AAA 7:1, 큰 글자 AA 3:1). 배경 사진, 그라데이션, 반투명 겹침, 글꼴 굵기 차이는 판별하지 않습니다.'],
        ['실제 화면에서 다시 확인하기', '미리보기의 제목과 일반 본문(16px)을 함께 살펴보고, 실제 문서나 웹 화면에서도 확대·고대비 환경으로 다시 확인하세요.'],
      ];
}

const GROUP_LABEL: Record<'privacy' | 'docs' | 'a11y', [string, string]> = {
  privacy: ['개인정보·보안', 'Privacy'],
  docs: ['문서·압축·정리', 'Docs & Files'],
  a11y: ['접근성·읽기', 'Accessibility'],
};

function FeaturedPreview({ kind, en }: { kind: 'photo' | 'pdf'; en: boolean }) {
  if (kind === 'photo') {
    return (
      <div className="bento-specimen bento-specimen--exif" aria-hidden="true">
        <div className="bento-row">
          <span className="bento-key">{en ? 'GPS' : '촬영 위치'}</span>
          <code className="bento-val bento-strike">37.5665° N, 126.9780° E</code>
          <span className="bento-state" data-tone="verified">{en ? 'Removed' : '제거'}</span>
        </div>
        <div className="bento-row">
          <span className="bento-key">{en ? 'Device' : '촬영 기기'}</span>
          <code className="bento-val bento-strike">EXIF Make · Model · Serial</code>
          <span className="bento-state" data-tone="verified">{en ? 'Removed' : '제거'}</span>
        </div>
        <div className="bento-row">
          <span className="bento-key">{en ? 'Orientation' : '회전 방향'}</span>
          <code className="bento-val">Portrait 90° · 36 B</code>
          <span className="bento-state" data-tone="keep">{en ? 'Kept' : '유지'}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="bento-specimen bento-specimen--pdf" aria-hidden="true">
      <div className="bento-sheet">
        <span className="bento-sheet-num">01</span>
        <span className="bento-sheet-lines"><i /><i /><i /></span>
        <span className="bento-sheet-meta">0°</span>
      </div>
      <div className="bento-sheet" data-active="true">
        <span className="bento-sheet-num">02</span>
        <span className="bento-sheet-lines"><i /><i /><i /></span>
        <span className="bento-sheet-meta">↻ 90°</span>
      </div>
      <div className="bento-sheet" data-omitted="true">
        <span className="bento-sheet-num">03</span>
        <span className="bento-sheet-lines"><i /><i /></span>
        <span className="bento-sheet-meta">{en ? 'Skip' : '제외'}</span>
      </div>
      <div className="bento-sheet-out">
        <strong>2p</strong>
        <span>PDF / ZIP</span>
      </div>
    </div>
  );
}

export const windowsInstallers = import.meta.env.VITE_NURI_WINDOWS_INSTALLERS === '1'
  || import.meta.env.VITE_NURI_LOCAL_INSTALLERS === '1';

function DesktopDownload({ en, launcher = false }: { en: boolean; launcher?: boolean }) {
  const file = launcher ? 'nuri-launcher-setup.exe' : 'nuri-clean-setup.exe';
  const label = launcher
    ? (en ? 'Download launcher for Windows' : 'Windows용 런처 다운로드')
    : (en ? 'Download NuriClean for Windows' : 'Windows용 누리클린 다운로드');
  return (
    <a
      className="nuri-btn nuri-btn--primary"
      href={windowsInstallers ? '/downloads/' + file : '/desktop/'}
      download={windowsInstallers ? file : undefined}
    >
      <Icon name={windowsInstallers ? 'download' : 'monitor'} size={18} />
      {windowsInstallers ? label : (en ? 'Desktop download information' : '데스크톱 앱 다운로드 안내')}
    </a>
  );
}

function Home({ en }: { en: boolean }) {
  const [query, setQuery] = useState('');
  const [future, setFuture] = useState(false);
  const [category, setCategory] = useState<ToolCategory>('all');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function focus(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const typing = target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);
      if (e.key === '/' && !e.altKey && !e.ctrlKey && !e.metaKey && !typing) {
        e.preventDefault();
        input.current?.focus();
      }
    }
    window.addEventListener('keydown', focus);
    return () => window.removeEventListener('keydown', focus);
  }, []);

  const matches = (text: string) => text.toLowerCase().replace(/\s/g, '').includes(query.toLowerCase().replace(/\s/g, ''));
  const searching = !!query.trim();
  const found = tools.filter((t) => {
    if (!searching && category !== 'all' && t.group !== category) return false;
    return matches([t.keywords, t.formats, t.formatsEn, t.title, nameOf(t, false), ...t.desc].join(' '));
  });
  const later = planned.filter((item) => {
    const info = PLANNED_EN[item.id];
    return matches([item.name, item.category, item.tagline, item.id, item.slug, info?.name ?? '', info?.category ?? '', info?.keywords ?? ''].join(' '));
  });
  const showFuture = searching ? later.length > 0 : future;
  const showFeaturedBento = !searching && !future && category === 'all';
  const featuredIds = new Set(['meta-cleaner', 'safe-pdf']);
  const featuredTools = showFeaturedBento ? found.filter((t) => featuredIds.has(t.id)) : [];
  const regularTools = showFeaturedBento ? found.filter((t) => !featuredIds.has(t.id)) : found;
  const quickTerms = en ? ['Photo', 'PDF', 'QR', 'ZIP'] : ['사진', 'PDF', 'QR', '압축'];

  const renderCard = (tool: Tool, featured = false) => {
    return (
      <article key={tool.kind} className={featured ? 'tool-card tool-card--featured' : 'tool-card'} data-group={tool.group}>
        <div className="card-top">
          <div className="card-id">
            <ToolArt kind={tool.kind} />
            <span className="card-group" data-group={tool.group}>
              {GROUP_LABEL[tool.group][en ? 1 : 0]}
            </span>
          </div>
          <a className="guide-link" href={'/guide/#' + tool.kind} aria-label={nameOf(tool, en) + (en ? ' guide' : ' 사용법')}>
            <Icon name="book" size={14} />
            {en ? 'Guide' : '사용법'}
          </a>
        </div>
        <h3>
          <a href={pathOf(tool)}>{nameOf(tool, en)}</a>
        </h3>
        <p>{tool.desc[en ? 1 : 0]}</p>
        {featured && (tool.kind === 'photo' || tool.kind === 'pdf') && <FeaturedPreview kind={tool.kind} en={en} />}
        <div className="card-base">
          <span>{formatsOf(tool, en)}</span>
          <span className="enter" aria-hidden="true">
            <Icon name="arrow" size={16} />
          </span>
        </div>
      </article>
    );
  };

  return (
    <>
      <section className="welcome">
        <div className="intro">
          <h1>
            {en ? 'Remove hidden details before you share' : '공유하기 전에,\n숨은 정보 지우기'}
          </h1>
          <p>
            {en
              ? 'Use NuriClean to remove location data from photos and author details from documents. Save a new copy on your PC and keep the original.'
              : '누리클린으로 사진의 촬영 위치와 문서의 작성자 정보를 지우세요. 원본은 그대로 두고 새 사본을 내 PC에 저장합니다.'}
          </p>
          <div className="hero-controls">
            <DesktopDownload en={en} />
            <a className="text-action" href="#web-tools">
              {en ? 'Use web tools without installing' : '설치 없이 웹 도구 쓰기'}
            </a>
          </div>
          <p className="desktop-availability">
            {en ? 'Windows 64-bit · Free' : 'Windows 64비트 · 무료'}
            {!windowsInstallers && (en ? ' · Public download pending' : ' · 공개 다운로드 준비 중')}
          </p>
        </div>
        <figure className="desktop-preview">
          <img
            src={en ? '/nuriclean-windows-en.webp' : '/nuriclean-windows-ko.webp'}
            width="1000"
            height="650"
            alt={en
              ? 'NuriClean for Windows showing two removable metadata items in a sample photo and a button to save a copy.'
              : 'Windows용 누리클린에서 예시 사진의 숨은 정보 2개를 확인하고 사본을 저장하는 화면'}
          />
        </figure>
      </section>

      <section id="web-tools" aria-labelledby="tool-heading" className="tool-directory">
        <div className="web-tools-header">
          <div>
            <h2 id="tool-heading">{en ? 'Web tools' : '설치 없이 쓰는 웹 도구'}</h2>
            <p>{en ? 'Work in your browser without uploading files.' : '파일을 업로드하지 않고 브라우저에서 바로 처리합니다.'}</p>
          </div>
          <label className="search-field">
            <Icon name="search" size={18} />
            <input
              ref={input}
              type="search"
              aria-label={en ? 'Find a tool' : '도구 검색'}
              value={query}
              placeholder={en ? 'Search tools (PDF, QR, ZIP)' : '도구 검색 (PDF, 사진, QR)'}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && found.length === 1) location.assign(pathOf(found[0]));
                if (e.key === 'Escape' && query) {
                  e.preventDefault();
                  setQuery('');
                }
              }}
            />
            {!query && (
              <kbd aria-hidden="true" title={en ? 'Press / to search' : '/ 키로 바로 검색'}>
                /
              </kbd>
            )}
          </label>
        </div>
        <div className="section-title">
          <h3>
            {searching ? (en ? 'Search results' : '검색 결과') : future ? (en ? 'Planned tools' : '개발 예정 도구') : en ? 'Available tools' : '바로 쓰는 도구'}
          </h3>
          {!searching && (
            <div className="filter-switch" role="group" aria-label={en ? 'Availability' : '사용 가능 여부'}>
              <button type="button" aria-pressed={!future} onClick={() => setFuture(false)}>
                {en ? 'Available' : '사용 가능'} <b>{tools.length}</b>
              </button>
              <button type="button" aria-pressed={future} onClick={() => setFuture(true)}>
                {en ? 'Planned' : '개발 예정'} <b>{planned.length}</b>
              </button>
            </div>
          )}
          {searching && (
            <button
              type="button"
              className="text-action"
              onClick={() => {
                setQuery('');
                setFuture(false);
                input.current?.focus();
              }}
            >
              {en ? 'Clear search' : '전체 보기'}
              <Icon name="close" size={16} />
            </button>
          )}
        </div>

        {!searching && !future && (
          <div className="category-tabs" role="group" aria-label={en ? 'Tool categories' : '도구 분류'}>
            {CATEGORIES.map((cat) => {
              const count = cat.id === 'all' ? tools.length : tools.filter((t) => t.group === cat.id).length;
              return (
                <button key={cat.id} type="button" data-cat={cat.id} aria-pressed={category === cat.id} onClick={() => setCategory(cat.id)}>
                  {cat.id !== 'all' && <i className="cat-dot" aria-hidden="true" />}
                  {en ? cat.en : cat.ko} <b>{count}</b>
                </button>
              );
            })}
          </div>
        )}

        <div aria-live="polite">
          {searching && found.length + later.length > 0 && (
            <p className="search-summary">
              {en
                ? `Showing ${found.length} available and ${later.length} planned tool${found.length + later.length === 1 ? '' : 's'}.`
                : `바로 쓰는 도구 ${found.length}개 · 개발 예정 도구 ${later.length}개를 찾았습니다.`}
            </p>
          )}
          {(!future || searching) && featuredTools.length > 0 && (
            <div className="bento-featured">
              {featuredTools.map((tool) => renderCard(tool, true))}
            </div>
          )}
          {(!future || searching) && regularTools.length > 0 && (
            <div className="tool-grid">
              {regularTools.map((tool) => renderCard(tool, false))}
            </div>
          )}
          {searching && found.length > 0 && showFuture && <h3 className="result-subhead">{en ? 'Planned tools' : '개발 예정 도구'}</h3>}
          {showFuture && (
            <ul className="tool-list surface">
              {later.map((p) => {
                const info = PLANNED_EN[p.id];
                return (
                  <li key={p.id}>
                    <div>
                      <strong>{en ? (info?.name ?? p.name) : p.name}</strong>
                      <small>{en ? (info?.category ?? 'Planned') : p.category}</small>
                    </div>
                    {en ? <span className="nuri-badge nuri-status-badge" data-status="planned">Planned</span> : <StatusBadge status="planned" />}
                  </li>
                );
              })}
            </ul>
          )}
          {searching && found.length + later.length === 0 && (
            <div className="surface empty-search">
              <p>{en ? 'No tools matched your search. Try a format or task below.' : '검색 결과가 없습니다. 아래 키워드나 파일 형식으로 다시 찾아 보세요.'}</p>
              <div className="quick-chips">
                {quickTerms.map((term) => (
                  <button
                    key={term}
                    type="button"
                    className="chip-btn"
                    onClick={() => {
                      setQuery(term);
                      input.current?.focus();
                    }}
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="privacy-line">
        <Icon name="shield" size={22} />
        <strong>{en ? 'Files stay on your device' : '내 파일은 내 기기에'}</strong>
        <p>{en ? 'Work runs inside your browser and saves a separate copy—your original file stays untouched.' : '모든 작업은 브라우저 안에서 처리되며 원본을 덮어쓰지 않고 새 사본으로 저장합니다.'}</p>
        <a href="/guide/#privacy">
          {en ? 'How files & limits work' : '처리 방식과 한계 보기'}
          <Icon name="next" size={16} />
        </a>
      </div>
    </>
  );
}

function Steps({ tool, en }: { tool: Tool; en: boolean }) {
  return (
    <ol className="steps">
      {steps(tool.kind, en).map(([title, body]) => (
        <li key={title}>
          <div>
            <strong>{title}</strong>
            <p>{body}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function ToolPage({ tool, en }: { tool: Tool; en: boolean }) {
  return (
    <>
      <nav className="tool-menu" aria-label={en ? 'Choose tool' : '작업 선택'}>
        {tools.map((t) => (
          <a key={t.id} aria-current={t === tool ? 'page' : undefined} href={pathOf(t)}>
            <Icon name={t.kind} size={16} />
            {nameOf(t, en)}
          </a>
        ))}
      </nav>
      <div className="work-heading">
        <div className="work-links">
          <a href="/">{en ? 'All tools' : '전체 도구'}</a>
          <span aria-hidden="true">·</span>
          <a href={'/guide/#' + tool.kind}>
            <Icon name="book" size={15} />
            {en ? 'Guide & limits' : '자세한 가이드·지원 한계'}
          </a>
        </div>
        <h1>{nameOf(tool, en)}</h1>
        <p>{tool.desc[en ? 1 : 0]}</p>
      </div>
      {tool.kind === 'color' ? (
        <div className="split-work">
          <ContrastPanel en={en} />
          <aside className="surface guide-aside">
            <h2 className="inline-icon">
              <Icon name="book" />
              {en ? 'How to use' : '사용 방법'}
            </h2>
            <Steps tool={tool} en={en} />
            <div className="caution">
              <strong className="inline-icon">
                <Icon name="alert" size={18} />
                {en ? 'Scope & tip' : '확인할 점'}
              </strong>
              <p>
                {en
                  ? 'Checks solid color pairs only (HEX, rgb(), hsl()). Test gradients, background photos, and thin fonts separately in your actual design.'
                  : '단색 글자색과 배경색 기준입니다. 배경 사진·그라데이션이나 얇은 글꼴은 실제 화면에서 한 번 더 확인하세요.'}
              </p>
            </div>
          </aside>
        </div>
      ) : tool.kind === 'pdf' ? (
        <PdfPanel en={en} />
      ) : tool.kind === 'qr' ? (
        <QrLinkPanel en={en} />
      ) : tool.kind === 'blur' ? (
        <FaceShieldPanel en={en} />
      ) : tool.kind === 'archive' ? (
        <CleanArchivePanel en={en} />
      ) : tool.kind === 'space' ? (
        <CleanSpacePanel en={en} />
      ) : tool.kind === 'read' ? (
        <EasyReadPanel en={en} />
      ) : (
        <Workspace en={en} kind={tool.kind} />
      )}
    </>
  );
}

function Guide({ en }: { en: boolean }) {
  return (
    <>
      <div className="work-heading">
        <h1>{en ? 'User guide' : '사용 가이드'}</h1>
        <p>{en ? 'Step-by-step instructions, sample tryouts, supported limits, and keyboard tips.' : '예시 파일로 먼저 해보기, 지원 한계, 저장 사본 확인과 큰 글씨·다크·키보드 사용법을 정리했습니다.'}</p>
      </div>
      <div className="guide-layout">
        <nav aria-label={en ? 'Contents' : '목차'}>
          {tools.map((t) => (
            <a key={t.id} href={'#' + t.kind}>
              <Icon name={t.kind} size={17} />
              {nameOf(t, en)}
            </a>
          ))}
          <a href="#accessibility">
            <Icon name="settings" size={17} />
            {en ? 'Text size, theme & keyboard' : '큰 글씨·다크·키보드'}
          </a>
          <a href="#privacy">
            <Icon name="shield" size={17} />
            {en ? 'Privacy & limits' : '파일 처리와 한계'}
          </a>
        </nav>
        <div>
          {tools.map((t) => (
            <section className="surface" key={t.id} id={t.kind}>
              <div className="guide-head">
                <div className="inline-icon">
                  <ToolArt kind={t.kind} />
                  <div>
                    <h2>{nameOf(t, en)}</h2>
                    <p className="guide-formats">{formatsOf(t, en)}</p>
                  </div>
                </div>
              </div>
              <Steps tool={t} en={en} />
              <dl className="guide-notes">
                {guideDetails(t.kind, en).map(([term, desc]) => (
                  <div key={term}>
                    <dt>{term}</dt>
                    <dd>{desc}</dd>
                  </div>
                ))}
              </dl>
              <a className="text-action" href={pathOf(t)}>
                {en ? 'Open tool' : '직접 해보기'}
                <Icon name="arrow" size={17} />
              </a>
            </section>
          ))}
          <section className="surface" id="accessibility">
            <h2 className="inline-icon">
              <Icon name="settings" />
              {en ? 'Text size, dark mode, high contrast & keyboard' : '큰 글씨·다크 모드·고대비·키보드 사용법'}
            </h2>
            <dl className="guide-notes">
              <div>
                <dt>{en ? 'Display & theme settings' : '화면 설정 (큰 글씨·다크·고대비)'}</dt>
                <dd>
                  {en
                    ? 'Toggle light/dark mode in the top-right bar, or open "Display" to switch text size (100%, 115%, 130%), enable High contrast (WCAG AAA), or turn on Reduce motion. Preferences stay on this browser only.'
                    : '오른쪽 위 버튼으로 라이트/다크 모드를 전환하고, "화면 설정"에서 글자 크기(100%·115%·130%), 고대비 모드(WCAG AAA), 움직임 줄이기를 조절할 수 있습니다. 설정은 이 브라우저에만 저장됩니다.'}
                </dd>
              </div>
              <div>
                <dt>{en ? 'Keyboard shortcuts' : '키보드만으로 이동하기'}</dt>
                <dd>
                  {en
                    ? 'Use Tab and Shift+Tab to move between controls, Enter or Space to activate, "/" on the home page to jump straight to tool search, and Esc to clear search or close Display settings. Press Tab at the top of any page to reveal "Skip to content".'
                    : 'Tab·Shift+Tab으로 항목을 이동하고 Enter·Space로 실행합니다. 홈 화면에서 / 키를 누르면 도구 검색창으로 바로 이동하고, Esc 키로 검색어나 화면 설정 창을 닫을 수 있습니다. 페이지 맨 위에서 Tab을 누르면 "본문 바로가기"가 나타납니다.'}
                </dd>
              </div>
            </dl>
          </section>
          <section className="surface" id="privacy">
            <h2 className="inline-icon">
              <Icon name="shield" />
              {en ? 'Privacy, local processing & honest limits' : '파일 처리, 개인정보와 한계'}
            </h2>
            <p>
              {en
                ? 'Selected photos, documents, ZIPs, links, and text are processed locally in this browser and are never uploaded to a server. Core pages and assets are cached locally so they can also reopen offline. Only language, theme, and display preferences are stored in local browser storage. There are no accounts, trackers, or ads.'
                : '선택한 사진, 문서, ZIP, 링크, 글은 외부 서버로 보내지 않고 이 브라우저 안에서 처리합니다. 핵심 페이지와 스크립트는 기기에 캐시되어 오프라인 상태에서도 다시 열 수 있습니다. 이 기기에는 언어·테마·화면 설정만 저장하며 회원가입, 추적, 광고는 없습니다.'}
            </p>
            <p>
              {en
                ? 'Your original file is never overwritten. Always open and check the saved copy before sharing—visible faces, text, document body, comments, revision history, attachments, or unsupported proprietary metadata may still identify people, so complete anonymization cannot be guaranteed.'
                : '원본 파일은 덮어쓰지 않고 새 사본으로 저장됩니다. 사진 속 얼굴과 글자, 문서 본문·댓글·변경 기록·첨부 파일, 지원하지 않는 사설 태그는 그대로 남으므로 완전한 익명화를 보장하지 않습니다. 공유하기 전에 반드시 저장한 사본을 직접 확인하세요.'}
            </p>
          </section>
        </div>
      </div>
    </>
  );
}

function Desktop({ en }: { en: boolean }) {
  return (
    <>
      <div className="work-heading">
        <h1>{en ? 'Desktop apps' : '데스크톱 앱'}</h1>
        <p>
          {windowsInstallers
            ? (en ? 'Download NuriClean for Windows 64-bit. The launcher is optional.' : 'Windows 64비트용 누리클린을 내려받으세요. 누리도구 런처는 선택 사항입니다.')
            : en
            ? 'Windows builds are in local testing. Public downloads are not available yet—you can use all 9 web tools right away with no installation.'
            : 'Windows용 앱을 로컬에서 테스트하고 있습니다. 공개 다운로드는 아직 제공하지 않으며, 9개 웹 도구는 설치 없이 지금 바로 사용할 수 있습니다.'}
        </p>
      </div>
      <div className="desktop-pair">
        {(
          [
            [
              'photo',
              en ? 'NuriClean' : '누리클린',
              en ? 'Inspect and remove supported photo and document metadata on your PC and save a clean copy.' : 'PC에서 사진과 문서의 숨은 정보를 확인하고 사본을 만듭니다.',
            ],
            [
              'monitor',
              en ? 'NuriTools Launcher' : '누리도구 런처',
              en ? 'Optional launcher for managing bundled desktop apps without requiring it for standalone use.' : '함께 제공되는 누리클린을 설치·실행·제거하는 선택형 런처입니다.',
            ],
          ] as const
        ).map(([icon, name, desc]) => (
          <article className="surface" key={name}>
            <h2 className="inline-icon">
              <Icon name={icon} />
              {name}
            </h2>
            <p>{desc}</p>
            {windowsInstallers && <DesktopDownload en={en} launcher={icon === 'monitor'} />}
          </article>
        ))}
      </div>
      <section className="surface" style={{ marginBottom: '20px' }}>
        <h2 className="inline-icon">
          <Icon name="settings" />
          {en ? 'CLI & MCP automation (for developers & AI agents)' : 'CLI · MCP 자동화 (개발자·AI 에이전트용)'}
        </h2>
        <p style={{ marginTop: '10px' }}>
          {en
            ? 'NuriClean shares its local engine across GUI, structured JSON CLI (--json, --yes, --preserve-orientation, --extract-jpeg-still), and stdio MCP (inspect / clean) with relative-path sandboxing and no-overwrite protection.'
            : '누리클린은 GUI와 동일한 로컬 엔진으로 구조화된 JSON CLI(--json, --yes, --preserve-orientation, --extract-jpeg-still)와 stdio MCP(inspect · clean)를 제공합니다. 상대 경로 제한과 덮어쓰기 차단으로 안전하게 자동화할 수 있습니다.'}
        </p>
      </section>
      <a className="text-action" href="/#web-tools">
        {en ? 'Browse web tools' : '웹에서 바로 쓰기'}
        <Icon name="arrow" size={16} />
      </a>
    </>
  );
}

export function Portal({ path }: { path: string }) {
  const route = path.replace(/\/?index\.html$/, '/').replace(/\/?$/, '/');
  const active = tools.find((t) => pathOf(t) === route);
  const guide = route === '/guide/';
  const desktop = route === '/desktop/';
  return (
    <ToolShell
      home
      navigation={(en) => (
        <>
          <a href="/" aria-current={route === '/' ? 'page' : undefined}>
            {en ? 'Home' : '홈'}
          </a>
          <a href="/#web-tools" aria-current={active ? 'page' : undefined}>{en ? 'Web tools' : '웹 도구'}</a>
          <a href="/guide/" aria-current={guide ? 'page' : undefined}>
            {en ? 'Guide' : '사용 가이드'}
          </a>
          <a href="/desktop/" aria-current={desktop ? 'page' : undefined}>
            {en ? 'Desktop' : '데스크톱 앱'}
          </a>
        </>
      )}
      footer={(en) => (
        <footer>
          <span>{en ? 'NuriTools · Open-source (MIT) · Web beta' : '누리도구 · 오픈소스 (MIT) · 웹 베타'}</span>
          <a href="/licenses.txt">{en ? 'Open source licenses' : '오픈소스 라이선스'}</a>
          <a href="/guide/#privacy">{en ? 'Privacy & limits' : '파일 처리와 한계'}</a>
          <a href="/llms-full.txt">{en ? 'Technical summary' : '기술·CLI 요약'}</a>
        </footer>
      )}
    >
      {(en) => (
        <>
          {active ? (
            <ToolPage tool={active} en={en} />
          ) : guide ? (
            <Guide en={en} />
          ) : desktop ? (
            <Desktop en={en} />
          ) : route === '/' ? (
            <Home en={en} />
          ) : (
            <div className="work-heading">
              <h1>{en ? 'Page not found' : '페이지를 찾지 못했습니다'}</h1>
              <p>{en ? 'Check the address or return to the tool directory.' : '주소를 다시 확인하거나 도구 모음으로 이동해 주세요.'}</p>
              <div className="work-links">
                <a className="text-action" href="/">
                  {en ? 'Go to Tools' : '도구 모음으로 가기'}
                  <Icon name="arrow" size={16} />
                </a>
                <a className="text-action" href="/guide/">
                  {en ? 'User guide' : '사용 가이드'}
                </a>
              </div>
            </div>
          )}
        </>
      )}
    </ToolShell>
  );
}
