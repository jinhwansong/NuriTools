# 누리도구 0.1.0 검증 기록

2026-12-15 · Windows x64 · 로컬 시험판

[첫 화면](previews/portal.png) · [모바일](previews/home-mobile.png) · [일괄 ZIP](previews/batch.png) · [문서 작업](previews/document.png) · [누리PDF](previews/pdf.png) · [명암비 검사](previews/contrast.png) · [가이드](previews/guide.png)

## 통합 결과

| 검증 | 결과 |
| --- | --- |
| 빌드·타입 검사·테스트 | `pnpm exec turbo run build typecheck test --force --continue`에서 8개 패키지, 24개 작업 통과 |
| Node 테스트 | 134개 통과, 실패·건너뜀 0개. SDK 10, 공통 UI 2, 카탈로그 2, 파일 처리 41, PDF 처리 16, 독립 앱 8, 런처 2, 포털·신규 5종 도구 53 |
| Rust | 런처의 설치 확인·로컬 교체·변조 거부·`modified` 복구/제거·잔여 `pending.exe` 정리 테스트 1개 및 `cargo clippy --release --locked --all-targets -- -D warnings` 통과 |
| Chrome / Edge | 전 12개 공개 경로(9개 실동작 웹 도구 + 홈·가이드·데스크톱) 320·375·390·960·1280·1440px 가로 넘침 `0px`, 웹 CSP 오류 0건, 모던 스튜디오 라이트·다크·고대비 AAA 전환 및 사전 페인트 유지, `<footer>` 랜드마크 분리, `404.html`, 신규 5종(안심 QR·링크, 초상권 안심 모자이크, 한글 안심 압축기, 중복 사진·파일 정리기, 큰글씨·낭독 도우미) 예시 동작 및 스크린샷 검수 통과 |
| 웹 사본 | Chrome의 PNG 사본 105바이트, 혼합 4파일 `photos.clean.zip` 249바이트, PDF 속성 제거 사본, 누리PDF 개별 분할 ZIP(`sample-guide.pages.zip` 2,968B)·편집(`sample-guide.edited.pdf` 2쪽·90°/0°)·병합(`sample-guide.merged.pdf` 5쪽) 디스크 다운로드 검증 통과. 외부 주소 또는 GET 이외의 요청 0건 |
| Windows 실행 파일 | WebView2에서 PNG 105바이트, 혼합 4파일 ZIP 249바이트, **HEIC WASM 변환 사본 765바이트**(Tauri CSP 실증), PDF 719바이트 저장 및 지원 항목 재검사 통과. 런처에서 설치 취소·확인, 설치본과 원본 바이트 일치, 실제 누리클린 창 실행, 관리본 제거 확인 |
| Windows 패키징 | `pnpm run build:windows`로 NSIS 2개 생성. 각 파일의 SHA-256을 별도로 계산해 생성 목록과 대조. 두 설치 파일 모두 서명 전 |
| 개발 환경 | pnpm 12.21.0과 pnpm 내부 Node 24.22.3, 셸 Node 26.14.0, Vite 6.4.6, Tauri 2.13.0. TypeScript 전용 lint 스크립트는 구성되어 있지 않음 |

## JPG 불러오기 회귀 검증

2026-12-13 · 웹과 Windows 앱에서 첫 JPEG의 정상 종료 표시 뒤에 데이터가 붙은 경우를 재현했다. 파일 끝까지 이미지여야 한다는 기존 검사에서 빈 바이트나 다른 이미지가 뒤에 있어도 오류가 났다. [정지 사진만 저장](previews/still-jpg.png)을 선택하면 첫 이미지의 압축 데이터를 유지하면서 지원 메타데이터와 뒤따르는 데이터를 제외한다. 원본은 변경하지 않는다. [Android 모션 사진 형식 문서](https://developer.android.com/media/platform/motion-photo-format)처럼 한 파일에 여러 매체가 포함될 수 있으므로 보조 데이터가 사라진다는 점을 저장 전에 표시한다.

- Windows 제공 JPG 36개와 각 파일 뒤에 0 패딩, 모의 동영상 헤더, 추가 JPEG를 각각 붙인 108개 입력을 확인했다. 사본은 기본 사진을 처리한 결과와 바이트가 일치했다. 실제 사용자 파일과 휴대폰 촬영 파일은 확인하지 않았다.
- Chrome과 Windows WebView2에서 잘린 파일 거부, 같은 이름으로 다시 선택, 한글 이름의 대문자 JPG 저장, 원본 유지와 사본 바이트 비교를 통과했다. [공통 검사](../apps/web/scripts/jpeg-smoke.mjs).
- JPEG 내부의 EXIF 미리보기 종료 표시와 실제 첫 이미지의 종료 표시를 구별한다. 사본 재검사와 기본 CLI·MCP에서는 추가 데이터가 남은 입력을 계속 거부한다.

## 문서 확인

- [처리 엔진 테스트](../packages/meta-cleaner-core/test/documents.test.mjs)는 PDF·DOCX·XLSX·PPTX·HWPX의 합성 파일로 정상 처리와 거부 조건을 확인했다. PDF의 표준 속성과 카탈로그 XMP, Office의 일반 경로, HWPX의 OPF 속성이 대상이다. [정리 범위와 예외](handoffs/sol-documents-20261213.md)를 참조한다.
- [추가 검증](../scripts/check-office-copies.py)은 python-docx 1.2.0, openpyxl 3.1.5, python-pptx 1.0.2로 문서를 각각 만들고 CLI가 저장한 사본을 다시 열었다. 세 형식 모두 원본의 바이트, 속성 파일 이외의 ZIP 항목이 같았다. 작성자 값이 제거됐고 한글 문단·셀 값·수식·슬라이드 제목이 유지됐다. 세 라이브러리는 이 검사에만 쓰며 앱에는 포함하지 않는다.
- 완전한 익명화나 PDF/A 적합성을 보장하지 않는다. 페이지별 XMP, 사용자 정의 속성, 변경 이력 및 첨부 파일 등이 남을 수 있다. [안내와 주의점](../README.md)을 참조한다.

## 일괄 사본 ZIP 및 색상 명암비 개선 검증

2026-12-13 · 사진·문서 정리 화면에서 최대 20개(파일당 32 MiB, 합계 96 MiB)를 한 번에 검사하고 선택한 사본만 무압축(level 0, 고정 날짜 2000-01-01) ZIP으로 내려받는 흐름과 색상 명암비 도구의 사용자 개선을 통합 검증했다.

- [ZIP 단위 테스트](../packages/meta-cleaner-core/test/archive.test.mjs) 5개 통과: 한글 파일명·`.clean` 확장자 유지, 경로·Windows 예약어·금지 문자 치환, 255바이트 UTF-8 제한, 대소문자/정규화 충돌 번호 부여, 1~20개·96 MiB 제한을 확인했다.
- [일괄 스모크 검사](../apps/web/scripts/batch-smoke.mjs)를 Chrome과 Windows WebView2 양쪽에서 실행했다. 정상 PNG(기본 선택), 이미 정리된 PNG(ZIP 제외), 추가 데이터 JPG(기본 미선택·경고 표시), 손상 PNG(오류 표시) 4개를 동시에 올려 생성된 `photos.clean.zip` 249바이트가 Node `archiveCopies` 출력과 일치함을 확인했다.
- `BatchPanel.tsx`에서 마지막 파일 처리 중 워커 오류가 나도 이후 ZIP 생성 시 새 워커를 안전하게 생성하도록 보강했다.
- 색상 명암비 검사(`ContrastPanel.tsx`, `contrast.ts`)는 로컬 미리보기 문구 입력, HEX·CSS 복사 및 클립보드 차단 시 읽기 전용 수동 복사 폴백, HSL 명도 탐색 기반 색감 유지 AA 추천(`#8A94A6`/`#FFFFFF` → `#6B778D`, `#000000`/`#000000` → `#757575` `4.55:1`)과 되돌리기(Undo)를 포털 테스트 5개 및 Chrome 스모크에서 확인했다.
- Windows 탐색기에서 긴 경로로 ZIP을 직접 풀어보는 수동 테스트는 수행하지 않았다.

## 2026-12-14 EXIF 방향 보존·누리PDF·UX 고도화 통합 검증

30명 가상 사용자 평가의 주요 병목을 해소하기 위해 Codex `gpt-6.2-sol`, Codex `gpt-6.3-astra`, Gemini `gemini-4-neon` 3자 병렬 작업 후 통합 검증을 마쳤다.

- **EXIF 방향 보존 및 안전 속성 검사** ([인계](handoffs/sol-exif-orientation-20261214.md)): `images.ts`에 리틀/빅 엔디언 TIFF 범위 안전 파서를 추가해 JPEG/PNG/WebP의 표준 속성명(`GPS`, `Make`, `Model`, `DateTime`, `Software`, `Orientation`, `Thumbnail`)만 개인정보 값 노출 없이 추출하고, `preserveOrientation: true` 시 JPEG 방향 `2..8`을 36바이트 최소 APP1(`00 22` 길이)로 무손실 보존한다. `meta-cleaner-core` 테스트 41개 통과.
- **로컬 누리PDF (`/tools/safe-pdf/`)** ([인계](handoffs/astra-pdf-workbench-20261214.md)): 기존 `pdf-lib` 1.17.1을 활용한 `@nuritools/pdf-core`(10개 테스트 통과)와 웹 워커 기반 `PdfPanel.tsx`를 포털 4번째 도구로 통합했다. 페이지 범위 선택(`3-2, 1` 역순 포함)·삭제·90° 회전·순서 이동, 2~20개(96 MiB) PDF 병합, 기본 속성 함께 지우기, 암호화·서명·손상 PDF 거부를 확인했다.
- **사진·일괄·명암비 UX 개선** ([인계](handoffs/gemini-ux-upgrade-20261214.md)): 쉬운 한국어 블록 라벨과 중복 개수 표기(`텍스트 메모 (tEXt) ×2`), 로컬 썸네일(Object URL 해제 포함), 일괄 `모두 선택/해제`, `.heic`/구형 `.hwp`·`.doc` 맞춤 오류 안내, 명암비 `rgb()`/`hsl()` 붙여넣기·SSR 안전 `EyeDropper`·배경색 AA 맞춤 및 통합 되돌리기를 반영했다. `web` 테스트 6개 통과.

- **아이폰 HEIC 로컬 변환·PDF 지연 썸네일·분할 ZIP·오프라인 PWA 통합 (2026-12-14 Wave 2)**:
  - **PDF 개별 분할 ZIP & EXIF 방향 유지 명확화** ([인계](handoffs/sol-pdf-split-and-exif-20261214.md)): `@nuritools/pdf-core` `splitPdfToZip`(2~100쪽, 96 MiB, 무압축 고정 날짜 ZIP, 15/15 통과) 및 `@nuritools/meta-cleaner-core` `orientationPreserved: true` + `removedFields` 내 `Orientation` 제외(41/41 통과).
  - **로컬 아이폰 HEIC/HEIF → 깨끗한 정지 JPG**: ISO BMFF `ftyp` 엄격 검증 + Safari 네이티브 `createImageBitmap` 우선 + Chrome/WebView2 지연 `libheif-js/wasm-bundle.js`(LGPL-3.0, 별도 `2,033.80 kB` 청크) 폴백 + `cleanMetadata` 사후 0건 검증 및 `orientationPreserved` 안내 배너. `meta-cleaner` 테스트 7/7 통과.
  - **누리PDF 지연 썸네일 & 오프라인 PWA** ([인계](handoffs/gemini-pdf-thumbs-pwa-20261214.md)): `pdfjs-dist@6.5.438`(Apache-2.0) 동적 임포트 기반 `IntersectionObserver` 지연 썸네일(24쪽 이하 자동 켜짐), 1클릭 분할 ZIP 버튼, `manifest.webmanifest` + 동일 출처 `GET` 전용 `sw.js` 오프라인 새로고침 검증 통과. `THIRD_PARTY_LICENSES.md`에 `pdfjs-dist`·`libheif-js` 라이선스 원문을 반영했다.

## 로컬 홈 Lighthouse

Chrome에서 Lighthouse 12.8.2 모바일 설정으로 2026-12-14 11시 32분 KST(4도구 + PWA + HEIC/PDF 지연 청크 + 105,560바이트 568자 글꼴 반영 후)에 재측정한 결과다. **성능 96, 접근성 100, 권장사항 100, SEO 100**. FCP 2.0초, LCP 2.4초, CLS 0.002, TBT 80ms였다. 무거운 HEIC WASM과 PDF.js를 동적 청크로 분리해 초기 홈 성능을 유지했다. 공개 환경이나 모든 페이지의 점수, 수동 접근성 심사 결과를 의미하지 않는다.

## 시안 B 다듬기 (2026-12-15)

- 흰 바탕의 비대칭 도구 카드와 EXIF·PDF 예시를 적용했다. 홈 제목과 검색을 나란히 배치하고, 모바일에서는 읽기 순서대로 쌓는다. 공통 버튼의 누름 효과는 앱과 운영체제의 모션 줄이기 설정을 따른다.
- Pretendard 부분 글꼴을 634자, 114,472바이트로 재생성했다. 빌드·타입 검사·테스트 24/24 작업과 전체 테스트 134/134 통과.
- Chrome에서 홈 320·390·768·1024·1440px, 라이트·다크, 검색 포커스와 모션 줄이기를 확인했다. 320·390px에서 글자 130%와 고대비의 겹침 검사를 통과했다. Chrome 통합 스모크와 Windows WebView2 스모크도 통과했다.
- Windows x64 NSIS 설치 파일 두 개를 재빌드했다. WebView2 스모크는 로컬 실행 파일을 사용했다.

## Windows 다운로드와 데스크톱 중심 홈페이지 (2026-12-15)

- Tauri 독립 앱 누리클린의 사진·문서 모드와 선택형 런처를 Windows에서 실행했다. 누리클린의 예시 사진 화면을 한국어와 영어로 캡처해 홈페이지에 사용했다. PDF 편집, QR 검사 등은 홈페이지의 웹 도구에서 이용할 수 있다.
- 공개 배포 설정으로 만든 정적 웹 산출물을 로컬에서 제공해 Chrome으로 누리클린과 런처 설치 파일을 각각 내려받았다. 두 파일의 SHA-256이 NSIS 빌드와 일치했다. 다운로드를 활성화하지 않은 기본 빌드도 확인했다.
- 전체 테스트 134개, 다운로드를 포함한 빌드의 웹 테스트 53개, Windows WebView2 통합 검사를 통과했다. Chrome에서 320~1440px 홈, 라이트·다크, 한국어·영어 이미지, 웹 도구 이동 및 키보드 검색을 확인했다.
- 두 설치 파일의 Authenticode 상태는 `NotSigned`다. 공개 업로드와 설치 마법사 수동 실행은 수행하지 않았다.

## 공개 저장소와 브랜드 정리 (2026-12-17)

- 웹과 Windows 앱의 헤더 로고를 파비콘과 같은 마크로 바꿨다. Windows WebView2에서 앱 예시를 한국어와 영어로 캡처하고 README에 홈페이지·누리클린·누리PDF 이미지를 추가했다.
- 전체 빌드·타입 검사·테스트 작업 24/24, 테스트 134/134와 다운로드용 웹 테스트 53/53 통과. 새 NSIS 2종을 다시 빌드하고 Windows WebView2 스모크에서 사진·문서 사본과 런처 관리 동작을 확인했다.
- [코드 서명 안내](code-signing.md)에 현재 서명 상태와 무료 서명 심사 경로를 기록했다.

## 산출물과 미검증 범위

[로컬 빌드 절차](deployment-guide.md) · 빌드 시 생성되는 파일별 SHA-256은 아래 표에 기록했다.

| 파일 | 바이트 | SHA-256 |
| --- | ---: | --- |
| `nuri-clean_0.1.0_x64-setup.exe` | 2,745,344 | `0b5ab08b5730bb781318862c6bfd7881fa55f22767aa7ebe0f7cbc59bcf1da65` |
| `nuri-launcher_0.1.0_x64-setup.exe` | 3,472,340 | `acb92a05ad630a900b582520af3bfd16a8fd575f489b3a01c08499831fbc71e3` |

설치 마법사를 통한 설치·제거, Windows 탐색기에서의 긴 경로 ZIP 풀기, macOS 실기, Microsoft Office·한컴오피스에서의 문서 열기, 실제 카메라별 호환성, 스크린리더 사용자 테스트와 공개 배포는 수행하지 않았다. 빌드 중 Vite가 Lucide 모듈의 `use client` 지시문을 무시했다는 경고가 있었고, 해당 아이콘을 포함한 화면을 Chrome에서 확인했다. 온라인 설치·모델 다운로드는 제공하지 않는다.
