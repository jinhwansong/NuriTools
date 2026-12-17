# 누리클린 EXIF 방향 보존 및 속성 검사 인계

2026-12-14 · Codex · Windows

## 1. 완료한 작업

- JPEG APP1, PNG `eXIf`, WebP `EXIF`의 리틀 엔디언·빅 엔디언 TIFF에서 표준 속성 이름을 표시한다. GPS가 있으면 위치 정보로 분류하고 위험도를 높음으로 표시한다. 모든 이미지 검사 결과에서 `valuePreview`는 빈 문자열이다.
- JPEG 정리 시 `preserveOrientation: true`로 방향 값 2~8을 남길 수 있다. 방향 값 하나만 담은 APP1을 생성하며 이미지 스캔 바이트와 기존 색상 데이터를 보존한다.
- 이미지 메타데이터 블록에 한국어 이름을 추가했다. 기존 검사 키는 유지한다.

## 2. 변경한 파일

- [packages/meta-cleaner-core/src/images.ts](../../packages/meta-cleaner-core/src/images.ts)
- [packages/meta-cleaner-core/src/index.ts](../../packages/meta-cleaner-core/src/index.ts)
- [packages/meta-cleaner-core/test/images-exif.test.mjs](../../packages/meta-cleaner-core/test/images-exif.test.mjs)
- [docs/handoffs/sol-exif-orientation-20261214.md](sol-exif-orientation-20261214.md)

## 3. 기술적 의사결정

- TIFF 파서의 읽기 범위를 메타데이터 블록 안으로 제한한다. IFD0 테이블 전체와 다음 IFD 포인터가 범위 안에 있을 때만 항목을 읽는다. ExifIFD와 IFD1은 IFD0과 겹치지 않는 유효한 테이블만 확인한다. GPS, 카메라, 날짜 및 소프트웨어의 값은 읽지 않는다.
- 방향 항목은 IFD0의 `SHORT` 타입과 개수 1을 확인한 후 값 2~8만 사용한다. 청소 후 재검사는 생성 규격과 1바이트씩 비교해 정확히 일치하는 JPEG APP1을 제거 대상에서 제외한다.
- WebP에서는 TIFF 헤더 앞에 `Exif\0\0`이 붙은 경우도 읽는다. PNG와 WebP에서는 기존대로 EXIF 블록 전체를 제거한다.

## 4. 테스트 결과

- `pnpm --filter @nuritools/meta-cleaner-core build` 종료 코드 0.
- `pnpm --filter @nuritools/meta-cleaner-core typecheck` 종료 코드 0.
- `pnpm --filter @nuritools/meta-cleaner-core test` 41개 통과, 실패 0개, 건너뜀 0개. 기존 테스트 31개와 새 EXIF 테스트 10개가 통과했다.
- 양쪽 바이트 순서, 모든 비기본 방향 값, TIFF 범위 오류, JPEG 마커 길이 오류, 검사 결과의 값 비공개, 사본 전체 바이트와 스캔 바이트, 재검사와 재정리를 검증했다.

## 5. 발견된 문제

- 사양의 `00 22`는 마커를 제외한 34바이트를 나타낸다. 요청된 필드를 모두 담으면 `FF E1` 마커를 포함한 APP1은 36바이트이며 테스트에서도 두 길이를 구분한다.
- IFD0가 잘렸거나 헤더가 손상된 EXIF는 일반 EXIF 항목으로 표시한다. 하위 IFD만 손상된 경우에는 유효한 IFD에서 확인한 이름을 표시한다.

## 6. 남은 작업

- 앱에서 방향 보존 옵션을 전달하는 작업과 실제 스마트폰 사진의 브라우저·WebView2 표시 확인은 코디네이터 범위다.

## 7. 다음 에이전트가 알아야 할 사항

- `cleanMetadata(bytes, fileName, {preserveOrientation: true})`로 JPEG 방향 보존을 요청한다. `extractJpegStill: true`와 함께 사용할 수 있다.
- 기본 호출은 일반 EXIF를 통째로 제거한다. 규격에 정확히 일치하는 방향 전용 APP1을 이미 포함한 JPEG는 기본 검사와 정리에서 해당 블록을 유지한다.
- `finding.properties`에는 표준 속성 이름만 들어 있다. `finding.key`는 기존 식별자이고 `finding.label`은 화면에 표시할 한국어 이름이다.
