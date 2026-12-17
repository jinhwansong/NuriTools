# 누리클린 문서 메타데이터 정리 인계

2026-12-13 · Codex Sol · Windows

## 1. 완료한 작업

- PDF는 `/Info`의 표준 설명·작성 정보 8개와 카탈로그에 연결된 XML 형식 XMP 스트림을 제거한다. 사용자 정의 `/Info` 항목, 인쇄용 `/Trapped`, 페이지 XMP와 다른 객체의 `/Metadata` 속성은 보존한다.
- DOCX·XLSX·PPTX는 표준 코어·확장 속성의 직접 자식 중 작성자, 마지막 편집자, 작성·수정·인쇄 일시, 회사와 관리자만 제거한다. HWPX는 `Contents/content.hpf`의 OPF 메타데이터 안에서 작성자, 마지막 저장자와 날짜 속성의 텍스트 및 CDATA를 비운다.
- 직접 배열·사전 안의 PDF 서명과 간접 서명 타입, 명시적 `/Crypt` 필터, Office 패키지 서명, HWPX 암호화 표지를 검사한다. ZIP 헤더와 데이터 디스크립터가 충돌하거나 압축 해제 결과가 선언한 크기를 넘으면 거부한다.

## 2. 변경한 파일

- [packages/meta-cleaner-core/src/documents.ts](../../packages/meta-cleaner-core/src/documents.ts)
- [packages/meta-cleaner-core/test/documents.test.mjs](../../packages/meta-cleaner-core/test/documents.test.mjs)
- [docs/handoffs/sol-documents-20261213.md](sol-documents-20261213.md)

## 3. 기술적 의사결정

- 기존 공개 API와 PDF 결과 키 `Info`, `XMP`를 유지했다. 제거 대상 PDF 객체가 문서의 다른 곳에서도 참조되거나 표준 `/Info` 값이 간접 객체이면 사본 생성을 거부한다.
- ZIP의 로컬·중앙 헤더와 디스크립터를 교차 검증하고, 로컬 항목이 겹치거나 헤더 사이에 미등록 데이터가 있으면 거부한다. DEFLATE에는 선언 크기보다 1바이트 큰 고정 버퍼를 사용해 크기 초과를 감지하고 CRC를 검증한다. 설치된 fflate 0.8.4의 구현과 합성 회귀 테스트로 이 동작을 확인했다.
- 수정 대상과 보호 표지를 확인하는 XML만 파싱한다. Office는 표준 요소 이름과 네임스페이스를 함께 검사한다. HWPX의 `header.xml`, 섹션, OPF 매니페스트·스파인과 제목은 정리 범위에서 제외했다. [ECMA-376 코어 속성](https://cdn.ooxml.dev/ecma-376/part2.pdf#page=51), [한컴 HWPX 구조 안내](https://tech.hancom.com/hwpxformat/)

## 4. 테스트 결과

- `pnpm --filter @nuritools/meta-cleaner-core build`와 `typecheck` 통과.
- `pnpm --filter @nuritools/meta-cleaner-core test` 24개 통과, 실패·건너뜀 0개. 문서 테스트는 15개이며 로컬 합성 PDF 및 ZIP/XML만 사용했다.
- 다섯 형식의 정상 정리, 페이지 XMP 및 확장 속성 보존, Office 본문과 HWPX 헤더·섹션의 바이트 보존, HWPX의 첫 번째 비압축 `mimetype`, 서명·암호화 거부, 정상 및 불일치 ZIP 데이터 디스크립터를 확인했다.

## 5. 발견된 문제

- 이전 구현은 PDF의 모든 간접 객체에서 `/Metadata`를 제거하고 대상을 삭제해 다른 참조를 끊을 수 있었다. 간접 서명 타입과 배열·사전 내부의 직접 서명도 놓칠 수 있었다.
- XML의 로컬 이름만 비교해 Office 확장 요소와 HWPX 헤더·매니페스트의 비대상 데이터를 지울 수 있었다. 패키지 제어 XML을 원문 문자열로 검사하던 경로에서는 문자 참조로 표현된 서명 표지를 놓쳤다.
- ZIP 로컬 크기·CRC와 중앙 디렉터리 불일치가 통과할 수 있었다. 선언한 압축 해제 크기에 딱 맞춘 버퍼는 길이가 더 긴 출력의 접두부만 돌려줄 수 있었다.

## 6. 남은 작업

- PDF 증분 저장 이력의 과거 객체와 PDF/A 적합성은 확인하지 않았다. 카탈로그 XMP 전체를 제거하므로 XMP에 의존하는 적합성 정보도 사본에서 사라질 수 있다. PDF의 페이지 XMP 및 첨부 파일 내부는 보존한다.
- Office 속성은 일반 경로 `docProps/core.xml`, `docProps/app.xml`에 한정한다. 대체 경로, HWPX 헤더의 문서별 확장 속성, 패키지에 포함된 별도 문서의 내부 속성은 검사 범위 밖이다. ZIP64·분할 ZIP·아카이브 주석은 지원 범위 밖이며 재압축 시 ZIP 타임스탬프와 부가 필드는 보존하지 않는다.
- 실제 Office·한컴 편집기에서의 열기와 macOS 실기 확인은 수행하지 않았다. 브라우저·데스크톱·CLI 통합 검증과 공유 위키 반영은 코디네이터 담당이다.

## 7. 다음 에이전트가 알아야 할 사항

- 외부에 안내할 삭제 범위는 문서 수준의 표준 작성·시간 속성과 PDF 카탈로그 XMP다. 출력으로 남는 페이지 XMP, 사용자 정의 데이터와 첨부까지 모두 검사·삭제한다고 안내하면 안 된다.
- 보호되었거나 해석이 모호한 입력은 기존 오류 흐름으로 거부한다. `reportAfter`는 같은 제한된 정리 범위의 재검사 결과다.
