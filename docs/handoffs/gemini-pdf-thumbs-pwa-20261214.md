# Handoff: 누리PDF 지연 썸네일 · 1클릭 ZIP 분할 UI · 오프라인 PWA 지원

- **작성일**: 2026-12-14
- **담당 에이전트**: Gemini (Dispatched Worker `task_3f197659e8be`)
- **대상 패키지**: `@nuritools/web` (`apps/web`)

---

## 1. 완료한 작업

1. **지연 로딩 PDF 페이지 썸네일 (`apps/web/src/pdf-thumbs.ts`, `PdfPanel.tsx`, `pdf.css`)**:
   - `pdfjs-dist@6.5.438`(Apache-2.0)와 `pdfjs-dist/build/pdf.worker.min.mjs?url`을 동적 `import('./pdf-thumbs')` 경계 뒤에만 배치하여 메인 홈 번들(`index-*.js`) 및 SSR 번들에 초기 용량 영향이 0이 되도록 구현.
   - `IntersectionObserver`(리스트 스크롤 컨테이너 기준 `rootMargin: '160px 0px'`)로 뷰포트에 진입하는 쪽만 순차 렌더링(단일 임시 캔버스 재사용, `targetWidth = 104`, `devicePixelRatio` 최대 `1.5` 제한, WebP/PNG Blob URL 생성 후 즉시 캔버스 크기 0으로 해제 및 `page.cleanup()`).
   - 24쪽 이하 문서는 미리보기 자동 켜짐, 25쪽 이상 문서는 메모리 보호를 위해 기본 꺼짐 상태로 열고 툴바의 `미리보기 보기` / `미리보기 숨기기` (`aria-pressed`) 토글 버튼으로 제어 가능하게 구현.
   - 회전 시 재렌더링 없이 CSS `transform: rotate(${row.rotateDelta}deg)`로 즉시 미리보기 방향을 반영하고, 정사각형 프레임(`.pdf-thumb`) 안에 배치하여 90°/270° 회전 시에도 잘림이나 가로 넘침이 없도록 설계.
   - 파일 전환·모드 전환·미리보기 끄기·언마운트 시 `AbortController` 취소, 모든 Blob URL `URL.revokeObjectURL`, `doc.cleanup(false)` 및 `loadingTask.destroy()`를 정리. PDF.js 로딩/렌더링 실패 시에도 편집·저장 흐름을 막지 않고 기본 문서 아이콘 배지로 안전하게 폴백.
2. **1클릭 전체 쪽 개별 PDF(ZIP) 분할 UI (`apps/web/src/pdf-worker.ts`, `PdfPanel.tsx`, `pdf.css`)**:
   - `pdf-worker.ts`에 `{ action: 'split'; file: File; stripMetadata: boolean }` 요청과 `{ action: 'split', result }` 응답(Zero-copy `ArrayBuffer` transfer)을 추가하고, 읽기 전 `MAX_PDF_BYTES` 검증 후 `@nuritools/pdf-core`의 `splitPdfToZip`을 호출하도록 연결.
   - `PdfPanel.tsx`에 영어 `splitCount` 에러 메시지를 매핑하고, 편집 모드에서 `2 <= pageCount <= MAX_SPLIT_PAGES(100)`일 때 `모든 쪽 개별 PDF로 나누기 (ZIP)` / `Split all pages into ZIP` 보조 버튼(`.pdf-extra-actions .chip-btn.pdf-split-zip`)을 추가.
   - `smoke.mjs` 핵심 셀렉터(`.pdf-panel .text-action`, `.pdf-list li:nth-child(1) .pdf-actions button:first-child`, `.pdf-list li:nth-child(3) input[type=checkbox]`, `.pdf-editor > .nuri-btn`, `.pdf-modes button:last-child`)를 100% 보존.
3. **오프라인 PWA 지원 (`apps/web/public/manifest.webmanifest`, `apps/web/public/sw.js`, `apps/web/index.html`, `apps/web/src/main.tsx`)**:
   - 한국어 Web App Manifest(`manifest.webmanifest`)와 `<link rel="manifest">`, `<meta name="theme-color" content="#1e56f0">` 추가.
   - 외부 요청을 전혀 건드리지 않는 동일 출처 `GET` 전용 서비스 워커(`sw.js`, 캐시 버전 `nuri-static-v1`) 작성:
     - `install`: 핵심 라우트(`/`, `/guide/`, `/desktop/`, 4개 도구 페이지) 및 아이콘·매니페스트·히어로 이미지를 `Promise.allSettled`로 회복 탄력적으로 사전 캐시 후 `self.skipWaiting()`.
     - `activate`: 구버전 `nuri-static-*` 캐시 정리 후 `self.clients.claim()`.
     - `fetch`: HTML 내비게이션은 네트워크 우선 + 오프라인 캐시 폴백, `/assets/*` 해시 정적 자산은 캐시 우선, 기타 동일 출처 정적 자산은 Stale-While-Revalidate 전략 적용.
   - `main.tsx`에서 프로덕션(`import.meta.env.PROD`) + HTTPS 또는 `localhost`/`127.0.0.1` 환경에서만 로드 완료 후 `/sw.js`를 등록하고 `.catch(() => {})`로 미처리 예외 차단.

---

## 2. 변경한 파일

- **신규 생성**:
  - `apps/web/src/pdf-thumbs.ts`
  - `apps/web/public/manifest.webmanifest`
  - `apps/web/public/sw.js`
  - `docs/handoffs/gemini-pdf-thumbs-pwa-20261214.md`
- **수정**:
  - `apps/web/src/pdf-worker.ts`
  - `apps/web/src/PdfPanel.tsx`
  - `apps/web/src/pdf.css`
  - `apps/web/index.html`
  - `apps/web/src/main.tsx`

---

## 3. 기술적 의사결정

1. **`pdfjs-dist@6.5.438` API 정합성 (`loadingTask.destroy()` & `canvas` 파라미터)**:
   - 설치된 `pdfjs-dist@6.5.438` 타입(`types/src/display/api.d.ts`)을 직접 확인한 결과, `page.render({ canvas, viewport })`에 `canvas` 필드가 필수이며 `PDFDocumentProxy.destroy()` 대신 `doc.cleanup(false)` + `loadingTask.destroy()`로 워커와 전송 계층을 정리해야 함을 반영.
   - 오프라인 및 외부 네트워크 차단 원칙 준수를 위해 `useWorkerFetch: false`, `useWasm: false`, `disableAutoFetch: true`, `disableRange: true`, `disableStream: true`, `verbosity: VerbosityLevel.ERRORS`로 설정.
2. **번들 분리 및 RAM 보호**:
   - `PdfPanel.tsx`에서 `pdf-thumbs.ts`는 타입 전용 import만 두고 런타임에는 `import('./pdf-thumbs')` 동적 임포트만 수행하여 초기 번들(`index-*.js`)에 `pdfjs-dist` 코드가 전혀 섞이지 않게 함.
   - 렌더링은 1개 캔버스 직렬 큐 + Blob URL 캐시로 처리해 페이지 순서 이동 시 재렌더링을 피하고 GPU/캔버스 점유 메모리를 최소화.
3. **`smoke.mjs` 호환성**:
   - 1클릭 ZIP 분할 버튼을 `.pdf-editor` 직속 `.nuri-btn`이 아닌 `.pdf-extra-actions` 내부 `.chip-btn.pdf-split-zip`으로 분리하여 `.pdf-editor > .nuri-btn`이 기존 기본 저장 버튼 하나만 가리키도록 유지.

---

## 4. 테스트 결과

- `pnpm --filter @nuritools/web typecheck`: **통과** (0 errors)
- `pnpm --filter @nuritools/web build`: **통과**
  - 메인 번들 `dist/assets/index-Cfleecb7.js` (337.06 kB / gzip 107.06 kB) — `pdfjs`/`GlobalWorkerOptions` 문자열 미포함(`False`) 확인.
  - 지연 청크 분리 확인: `dist/assets/pdf-thumbs-pcvxpXFE.js` (2.06 kB), `dist/assets/pdf-AVAxhmeW.js` (501.34 kB), `dist/assets/pdf.worker.min-CIqJB0yW.mjs` (1,271.92 kB).
  - SSR 번들(`dist-ssr/render.js`) 및 `postbuild-geo-seo.mjs` 정상 생성.
  - `dist/manifest.webmanifest`, `dist/sw.js` 생성 확인.
- `pnpm --filter @nuritools/web test`: **6/6 통과** (4.3s, 외부 요청 0건, `pageerror` 0건).
- **헤드리스 Chrome 실동작 검증 (`apps/web/dist`)**:
  - 홈(`/`) 로드 시 `pdfjs-dist` 청크/워커 요청 0건 확인.
  - `/sw.js` 등록 및 `activated` 상태 전환, `/manifest.webmanifest` 링크 확인.
  - `/tools/safe-pdf/`에서 3쪽 예시 PDF 로드 시 `blob:` 기반 `<img>` 썸네일 3개(`104×139`) 정상 렌더링 및 스크린샷 육안 확인 완료.
  - 1쪽 `+90°` 클릭 시 썸네일 `transform: rotate(90deg)` 즉시 반영, `미리보기 숨기기`/`미리보기 보기` 토글 동작, `.pdf-editor > .nuri-btn` 단일 매칭(1개), `.pdf-split-zip` 버튼 표시 확인.
  - 한국어/영어 × `390px`/`375px`/`320px` × 글자 크기 `130%` + 고대비(`[data-contrast=true]`) 전 조합에서 가로 넘침(`scrollWidth <= innerWidth`) 0건 확인.
  - `page.setOfflineMode(true)` 전환 후 새로고침 시 서비스 워커 캐시로부터 오프라인 페이지 복원 성공 확인.
  - 전체 과정 외부 요청 0건, `pageerror` 0건.

---

## 5. 발견된 문제

- `packages/pdf-core`의 `splitPdfToZip` 본문은 병렬 작업자(Codex Sol 6.2)가 구현 중이며, 본 작업 시점 스텁은 `PdfError('invalid')`를 반환합니다. UI·워커·타입·에러 매핑 연결은 완료되었으므로 `@nuritools/pdf-core` 구현 완료 후 `pnpm --filter @nuritools/web build` 재실행 및 `splitPdfToZip` E2E 다운로드 검증만 수행하면 됩니다.
- `apps/web/test/portal.test.mjs`의 로컬 테스트 서버 `MIME` 맵에는 `.mjs`와 `.webmanifest`가 등록되어 있지 않으나(현재 `portal.test.mjs`는 `/tools/safe-pdf/`를 열지 않음), 추후 `portal.test.mjs`에 PDF 썸네일 테스트를 추가할 경우 `.mjs: 'text/javascript; charset=utf-8'` 및 `.webmanifest: 'application/manifest+json; charset=utf-8'` 항목을 추가해야 합니다.

---

## 6. 남은 작업

- Codex Sol 6.2의 `packages/pdf-core` `splitPdfToZip` 구현 병합 후 `@nuritools/web` 리빌드 및 `모든 쪽 개별 PDF로 나누기 (ZIP)` 실제 ZIP 다운로드 E2E 검증(`smoke.mjs` 포함).
- 정적 호스팅(Cloudflare Pages 등) 배포 시 `.mjs`가 `text/javascript` MIME으로 제공되고 `/sw.js`에 `Cache-Control: no-cache` 헤더가 적용되도록 배포 설정 확인.

---

## 7. 다음 에이전트가 알아야 할 사항

- `pdfjs-dist@6.5.438`은 `PDFDocumentProxy.destroy()`가 없으므로 반드시 `doc.cleanup(false)`와 `loadingTask.destroy()`를 사용해야 합니다.
- `apps/web/src/pdf-thumbs.ts`는 절대 최상위에서 정적 import하지 마세요(초기 홈 번들 비대화 및 SSR 오류 방지).
- `apps/web/public/sw.js`는 캐시 키를 `nuri-static-v1`로 관리합니다. 사전 캐시 목록(`CORE_URLS`)이나 전략을 크게 바꿀 때는 `CACHE_NAME` 버전을 올려 구 캐시가 자동 정리되도록 하세요.
