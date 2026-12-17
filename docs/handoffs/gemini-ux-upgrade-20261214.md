# Gemini UX 업그레이드 인계 문서 (2026-12-14)

- **작업 ID**: `task_b702e1dfff67`
- **디스패치 ID**: `ctx_a8707746d05d`
- **담당 에이전트**: Gemini (Dispatched Worker)
- **범위**: NuriClean 사진/일괄 UX 고도화 (`apps/meta-cleaner/src/**`) + 색 대비 검사기 고급 기능 (`apps/web/src/contrast.ts`, `ContrastPanel.tsx`, `portal.css`, `portal.test.mjs`)

---

## 1. 완료한 작업

### Part 1: NuriClean 사진·문서 정리기 UX (`apps/meta-cleaner/src/**`)
1. **쉬운 한국어/영어 메타데이터 안내 및 중복 개수 표시 (`BatchPanel.tsx` `fieldNames`)**
   - `EXIF`/`eXIf`, `COM`, `tEXt`/`iTXt`/`zTXt`, `tIME`, `XMP`, `JPEG_TRAILER`, `APP0`~`APP15`를 비전문가도 이해하기 쉬운 한국어/영어 라벨로 매핑했습니다.
   - `MetadataFieldFinding.properties`가 존재할 때 PDF 문서 속성(`Title`, `Author` 등)과 EXIF 세부 속성(`GPS`, `Make`, `Model`, `DateTime`, `Software`, `Orientation`, `Thumbnail`)을 각각 한국어/영어로 표시합니다. PDF 관련 결과에는 `PDF` 문구를 유지하여 기존 스모크 테스트 계약을 보존했습니다.
   - 동일 블록이 여러 개 발견되면 `new Set`으로 개수를 숨기지 않고 `텍스트 메모 (tEXt) ×2`처럼 정확한 개수를 표시합니다.
2. **로컬 사진 썸네일 미리보기 (`Workspace.tsx`, `BatchPanel.tsx`, `workspace.css`)**
   - 단일 사진 결과(~96px) 및 일괄 처리 사진 행(~48px)에 `URL.createObjectURL` 기반 로컬 썸네일을 표시합니다(문서 모드에서는 미표시).
   - `useEffect` 정리(cleanup)에서 모든 Object URL을 `URL.revokeObjectURL`로 해제해 메모리 누수를 방지했습니다. 일괄 처리에서는 워커가 유효한 사진으로 판정한 행에만 썸네일을 렌더링하며 디코드 실패 시 안전하게 숨깁니다.
   - 사진 주의 문구(`notes`)를 JPEG 회전 방향 보존 시도 및 공유 전 사본 확인 안내로 갱신했습니다.
3. **일괄 처리 `모두 선택` / `선택 해제` 토글 (`BatchPanel.tsx`, `workspace.css`)**
   - `done && ready > 1`일 때 일괄 요약 헤더에 접근 가능한 `.chip-btn.batch-toggle` 버튼을 표시해 모든 저장 가능 사본을 일괄 선택/해제할 수 있습니다.
   - 초기 선택 기본값(`selected: copy.removedFields.length > 0 && !stillOnly(copy)`)과 `.batch > .nuri-btn`, `.batch > .text-action` 셀렉터를 유지해 `batch-smoke.mjs` 호환성을 보존했습니다.
   - 단독 실행 앱(`apps/meta-cleaner`)은 `portal.css`를 불러오지 않으므로 `.batch-toggle` 및 고대비 스타일을 `workspace.css`에 직접 정의했습니다.
4. **EXIF 방향 보존 옵션 연동 및 형식별 맞춤 오류 안내 (`worker.ts`, `Workspace.tsx`, `BatchPanel.tsx`)**
   - `worker.ts`에서 `cleanMetadata` 호출 시 `preserveOrientation: !data.document`를 전달합니다.
   - `detectFormat`이 `'unknown'`을 반환할 때 파일 확장자를 검사해 사진 모드의 `.heic`/`.heif`는 `'heic'`, 문서 모드의 `.hwp`/`.doc`/`.xls`/`.ppt`는 `'legacyDoc'` 오류 코드를 반환하고 사용자 친화적 변환 안내 메시지를 표시합니다. 기존 오류 코드 및 `JPG를 끝까지` 문구는 유지했습니다.

### Part 2: 색 대비 검사기 파워유저 기능 (`apps/web/src/contrast.ts`, `ContrastPanel.tsx`, `portal.css`, `portal.test.mjs`)
1. **RGB / HSL 붙여넣기 정규화 (`contrast.ts`, `ContrastPanel.tsx`)**
   - `parseColorInput(raw, allowShortHex)`를 추가해 6자리/3자리 HEX, 쉼표·공백 구분 `rgb(...)`, 쉼표·공백 구분 `hsl(...)`(선택적 `deg` 포함)을 소문자 `#rrggbb`로 정규화하고 범위 초과·혼합 구문·비정상 입력을 거부합니다.
   - `ColorField` 입력 `maxLength`를 `12`에서 `32`로 확장해 `rgb(...)`/`hsl(...)` 붙여넣기가 잘리지 않도록 수정했고, 유효한 전체 색상이 입력되면 즉시 반영·정규화합니다.
2. **점진적 화면 스포이드(`EyeDropper` API) 지원 (`ContrastPanel.tsx`, `portal.css`)**
   - `useEffect` 내부에서 `'EyeDropper' in window`를 감지해 SSR과 초기 클라이언트 하이드레이션이 100% 일치하도록 구성했습니다.
   - 지원 브라우저에서만 각 색상 필드에 기존 `@nuritools/ui` 아이콘(`color`)을 사용한 `.eyedropper-btn` 버튼을 표시하며, 사용자 취소(`AbortError`)를 안전하게 무시합니다.
3. **배경색 AA 맞춤 제안 + 통합 되돌리기 (`ContrastPanel.tsx`, `portal.css`)**
   - `.contrast .text-action`은 기존 스모크/포털 테스트 호환을 위해 글자색 AA 맞춤 전용으로 유지했습니다.
   - `!aa` 상태에서 `suggestContrastColor(bg, fg, 4.5)`로 배경색 AA 제안을 계산해 보조 `.chip-btn.bg-suggest-btn`으로 제공합니다.
   - `undoState`를 `{ fg, bg, changed }`로 확장해 글자색/배경색 어느 제안을 적용하든 `.undo-btn`으로 이전 조합을 정확히 복원합니다.
4. **자동화 테스트 확장 (`apps/web/test/portal.test.mjs`)**
   - `parseColorInput` 단위 테스트(HEX, `rgb()`, `hsl()`, 잘못된/범위 초과 값)를 추가했습니다.
   - 브라우저 통합 테스트에 배경색 AA 제안 및 되돌리기, `rgb(...)`/`hsl(...)` 붙여넣기 정규화 검증을 추가했습니다.

---

## 2. 변경한 파일

- `apps/meta-cleaner/src/worker.ts`
- `apps/meta-cleaner/src/BatchPanel.tsx`
- `apps/meta-cleaner/src/Workspace.tsx`
- `apps/meta-cleaner/src/workspace.css`
- `apps/web/src/contrast.ts`
- `apps/web/src/ContrastPanel.tsx`
- `apps/web/src/portal.css`
- `apps/web/test/portal.test.mjs`
- `docs/handoffs/gemini-ux-upgrade-20261214.md` (신규)

---

## 3. 기술적 의사결정

1. **워커 검증 후 일괄 썸네일 렌더링**: 일괄 모드에서 손상되었거나 악성일 수 있는 파일을 브라우저 이미지 디코더에 넘기지 않도록, 워커가 오류 없이 검증을 마친 사진 행(`!doc && row && !error`)에만 `<img>`를 마운트하고 Object URL 전체를 `useEffect` cleanup에서 일괄 해제하도록 결정했습니다.
2. **ColorField 즉시 정규화 + 32자 제한**: `rgb(255, 255, 255)` / `hsl(360, 100%, 100%)` 입력 시 기존 `maxLength={12}`로는 문자열이 잘려 동작하지 않았습니다. `maxLength={32}`로 상향하고, `parseColorInput(input, false)`가 유효 색상을 반환할 때 `change(normalized)`와 함께 `setTyped(undefined)`를 동기 호출해 동일 색상을 다른 형식(`rgb(...)` 등)으로 붙여넣어도 즉시 `#RRGGBB`로 정규화되게 했습니다.
3. **SSR 하이드레이션 안전성**: `EyeDropper` 버튼과 `URL.createObjectURL` 썸네일 모두 `useEffect` 이후에만 활성화되도록 설계해 SSR HTML과 초기 클라이언트 렌더 간 불일치를 원천 차단했습니다.
4. **고대비 및 320px/130% 레이아웃 보호**: `.color-field-actions`를 3열에 묶고 `.batch-toggle`, `.eyedropper-btn`, `.result-thumb`, `.batch-thumb`에 고대비 테두리 규칙을 추가해 320px 뷰포트 + 130% 큰 글씨 + 고대비 모드에서도 가로 스크롤이 발생하지 않게 유지했습니다.

---

## 4. 테스트 결과

모든 필수 검증 명령과 추가 Chromium E2E 검증이 통과했습니다.

- `pnpm --filter @nuritools/meta-cleaner typecheck`: 통과 (exit code 0)
- `pnpm --filter @nuritools/meta-cleaner build`: 통과 (exit code 0)
- `pnpm --filter @nuritools/meta-cleaner test`: 통과 (2/2 pass)
- `pnpm --filter @nuritools/web typecheck`: 통과 (exit code 0)
- `pnpm --filter @nuritools/web build`: 통과 (클라이언트 + SSR + GEO/SEO 후처리 모두 성공, exit code 0)
- `pnpm --filter @nuritools/web test`: 통과 (6/6 pass — `parseColorInput` 단위 테스트 및 Chrome 기반 인터랙티브/모바일 320px 130%/배경 AA 제안·되돌리기/RGB·HSL 붙여넣기 테스트 포함)
- 추가 Chromium E2E 점검 (`apps/web/dist` 대상):
  - 예시 PNG 단일 정리 시 `텍스트 메모 (tEXt) ×2` 표시 및 `blob:` 썸네일 렌더링 확인
  - `.heic` 업로드 시 `아이폰 HEIC` 안내 오류 확인
  - 혼합 4개 파일 일괄 처리 시 유효 3개 사진에만 썸네일 표시, 움직이는 JPG 기본 미선택 유지, `모두 선택`/`선택 해제` 토글 동작, 320px 가로 오버플로 없음 확인
  - 문서 모드 예시 PDF에서 `PDF` 문구 유지 및 썸네일 미표시, `.hwp` 업로드 시 `구형 문서 형식` 안내 오류 확인

---

## 5. 발견된 문제

- 병렬 작업 중인 다른 워커 영역과의 충돌이나 빌드/타입 오류는 발생하지 않았습니다.
- 별도 차단 이슈 없음.

---

## 6. 남은 작업

- Codex Sol 6.2가 `packages/meta-cleaner-core`에서 EXIF `properties` 및 `preserveOrientation` 실제 구현을 완료한 뒤, 통합 환경에서 회전된 실제 JPEG(Orientation 6 등) 및 EXIF 태그 포함 사진에 대해 UI 라벨(`촬영·위치 정보 (EXIF) · 위치(GPS), ...`)과 썸네일 방향이 의도대로 표시되는지 전체 스모크 테스트(`pnpm --filter @nuritools/web smoke`)로 최종 확인하는 것이 좋습니다.

---

## 7. 다음 에이전트가 알아야 할 사항

- `apps/meta-cleaner/src/worker.ts`는 이미 `preserveOrientation: !data.document`를 `cleanMetadata`에 전달합니다.
- `apps/meta-cleaner/src/BatchPanel.tsx`의 `fieldNames()`는 `f.properties`를 PDF와 EXIF 모두 지원하도록 분기되어 있으며, EXIF 표준 속성 키(`GPS`, `Make`, `Model`, `DateTime`, `Software`, `Orientation`, `Thumbnail`)를 한국어/영어로 매핑합니다.
- `apps/web/src/ContrastPanel.tsx`에서 `.contrast .text-action`은 글자색 AA 맞춤 전용으로 유지되고, 배경색 AA 맞춤은 `.bg-suggest-btn` 클래스를 사용합니다.
- `apps/web/src/portal.css`와 `apps/meta-cleaner/src/workspace.css` 모두 고대비 모드(`[data-contrast=true]`) 및 320px + 130% 큰 글씨 조건에서 검증 완료 상태입니다.
