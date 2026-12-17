# PDF 페이지 분할(ZIP) 및 EXIF 방향 보존 상태 명확화 인계

2026-12-14 · Gemini (Worker) · Windows

## 1. 완료한 작업

- `@nuritools/pdf-core`에 `splitPdfToZip(bytes, fileName, options)` 전체 구현을 완료했다. 기존 엄격한 `load(bytes)` 검증(헤더, 32 MiB 한도, 손상, 암호화, 전자서명 차단)과 페이지 수 검증(2~100쪽, `PdfError('splitCount')`)을 적용했다.
- 각 페이지를 `createCopy(doc, options)`로 1쪽 PDF로 복사해 크기·회전·`stripMetadata` 옵션을 반영하고, 누적 출력 바이트가 `MAX_MERGE_TOTAL_BYTES`(96 MiB)를 넘으면 `PdfError('total')`을 발생시킨다.
- 파일명 `<stem>`에서 경로 구분자, `.pdf` 확장자, Windows 금지 문자(`<>:"|?*`)·제어 문자·단독 서로게이트, 끝 점/공백, Windows 예약 장치명(`CON`, `NUL`, `COM1~9`, `LPT1~9` 등)을 안전하게 정리하고 UTF-8 255바이트 이내로 맞춘 뒤 `<stem>-p<paddedNumber>.pdf`(최소 2자리, 100쪽은 3자리) 항목을 `fflate`의 `zipSync(entries, { level: 0, mtime: new Date(2000, 0, 1) })`로 무압축·고정 타임스탬프 ZIP(`<stem>.pages.zip`)으로 묶는다.
- `@nuritools/meta-cleaner-core`에서 `cleanMetadata(bytes, fileName, { preserveOrientation: true })`가 JPEG 비기본 방향(`2..8`)을 실제로 보존할 때 `MetadataCleanOutput.orientationPreserved`를 `true`로 설정하고, `removedFields`의 해당 EXIF 항목 `properties`에서 `'Orientation'`을 제외하도록 개선했다(`'Orientation'`만 있던 경우에는 `properties`를 생략해 `undefined`로 유지).
- `reportBefore`는 변경하지 않고 기존 검사 결과를 그대로 보존하며, `reportAfter.findings`는 빈 배열을 유지한다. 방향이 보존되지 않은 경우(`preserveOrientation: false`/미지정, PNG/WebP/문서, JPEG 방향 `1`/없음/비정상, 이미 정규화된 JPEG 재정리)에는 `orientationPreserved` 속성을 출력 객체에서 생략한다.
- `packages/pdf-core/test/split.test.mjs`를 신규 작성하고 `packages/meta-cleaner-core/test/images-exif.test.mjs`에 `orientationPreserved` 및 `removedFields` 검증 단언을 추가했다.

## 2. 변경한 파일

- [packages/pdf-core/src/index.ts](../../packages/pdf-core/src/index.ts)
- [packages/pdf-core/test/split.test.mjs](../../packages/pdf-core/test/split.test.mjs)
- [packages/meta-cleaner-core/src/images.ts](../../packages/meta-cleaner-core/src/images.ts)
- [packages/meta-cleaner-core/src/index.ts](../../packages/meta-cleaner-core/src/index.ts)
- [packages/meta-cleaner-core/test/images-exif.test.mjs](../../packages/meta-cleaner-core/test/images-exif.test.mjs)
- [docs/handoffs/sol-pdf-split-and-exif-20261214.md](sol-pdf-split-and-exif-20261214.md)

## 3. 기술적 의사결정

- `@nuritools/pdf-core`의 `splitPdfToZip`은 `fflate`를 동적 `await import('fflate')`로 불러와 기존 `pdf-lib` 지연 로딩 패턴과 일관성을 유지하고, `entries`는 `Object.create(null)`로 생성해 프로토타입 키 충돌을 방지한다.
- `<stem>` 길이 제한은 `Math.max('-p' + '0'.repeat(digits) + '.pdf', '.pages.zip')`의 바이트 수를 255바이트에서 뺀 예산으로 `TextEncoder.encodeInto`를 사용해 자르므로 UTF-8 시퀀스나 서로게이트 쌍이 깨지지 않으며 ZIP 파일명과 내부 항목명이 동일한 stem을 유지한다.
- `@nuritools/meta-cleaner-core`에서는 `preservesBlockOrientation(block, format, preserveOrientation)` 헬퍼를 `images.ts`에 두어 `stripBlocks`의 실제 APP1 치환 조건과 `index.ts`의 `orientationPreserved`/`removedFields` 계산이 단일 기준을 공유하도록 했다.
- `describeBlock(block, options?: { omitOrientation?: boolean })`처럼 옵션 객체 형태로 확장해 `Array.prototype.map(describeBlock)` 같은 호출 패턴에서도 인덱스 숫자가 불리언 인자로 오인되지 않도록 안전하게 설계했다.

## 4. 테스트 결과

- `pnpm --filter @nuritools/pdf-core build`: 종료 코드 0
- `pnpm --filter @nuritools/pdf-core typecheck`: 종료 코드 0
- `pnpm --filter @nuritools/pdf-core test`: 15개 통과, 0개 실패, 0개 건너뜀 (기존 `pdf.test.mjs` 10개 + 신규 `split.test.mjs` 5개)
- `pnpm --filter @nuritools/meta-cleaner-core build`: 종료 코드 0
- `pnpm --filter @nuritools/meta-cleaner-core typecheck`: 종료 코드 0
- `pnpm --filter @nuritools/meta-cleaner-core test`: 41개 통과, 0개 실패, 0개 건너뜀

## 5. 발견된 문제

- 특이 결함 없음. 모든 빌드·타입체크·단위 테스트가 오류 없이 통과했다.

## 6. 남은 작업

- 앱 UI(`apps/web`, 데스크톱 앱 등)에서 `splitPdfToZip` 연결 및 `orientationPreserved === true` 상태 배지/안내 표시 연동은 코디네이터 및 UI 담당 범위다.
- `packages/pdf-core`와 `packages/meta-cleaner-core` 변경 사항의 모노레포 통합 검증 및 `docs/handoff.md` 반영은 코디네이터가 수행한다.

## 7. 다음 에이전트가 알아야 할 사항

- `splitPdfToZip(bytes, fileName = 'document.pdf', options?: PdfOptions)`는 2~100쪽의 비암호화·비서명 PDF만 허용하며, 범위 밖이면 `PdfError('splitCount')`, 누적 출력이 96 MiB를 넘으면 `PdfError('total')`을 던진다.
- `cleanMetadata(bytes, fileName, { preserveOrientation: true })`가 JPEG 방향(`2..8`)을 보존했을 때만 `result.orientationPreserved === true`가 설정되며, 이때 `result.removedFields`의 해당 EXIF 항목 `properties`에서는 `'Orientation'`이 제외되고 `result.reportBefore`는 원본 검사 결과를 그대로 유지한다.
- 방향이 보존되지 않은 모든 경우에는 `orientationPreserved` 키 자체가 결과 객체에서 생략된다(`'orientationPreserved' in result === false`).
