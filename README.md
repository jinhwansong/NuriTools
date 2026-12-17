# 누리도구 · NuriTools

<img src="apps/web/public/favicon.svg" width="56" height="56" alt="누리도구 로고">

누리도구는 **사진과 문서를 공유하기 전에 숨은 개인정보를 확인하고 지울 수 있는 무료 오픈소스 도구 모음**입니다. Windows 앱 **누리클린**에서 사진의 촬영 위치나 문서의 작성자 정보를 지운 사본을 저장하세요. PDF 편집, QR 확인 등은 브라우저에서 바로 쓸 수 있습니다. 파일은 기기 안에서 처리하며 계정이 필요 없습니다.

![누리도구 홈페이지의 Windows 다운로드와 웹 도구 화면](docs/previews/readme-home.webp)

[Windows 사용법](#windows-누리클린) · [웹 도구 9개](#웹-도구) · [로컬 실행](#로컬-실행과-빌드) · [Code signing policy](docs/code-signing.md)

## Windows 누리클린

| 구성 | 하는 일 | 상태 |
| --- | --- | --- |
| 누리클린 | 사진·문서 속성을 확인하고 정보를 지운 사본 저장 | Windows x64 공개 시험판 |
| 누리도구 런처 | 포함된 누리클린을 설치·실행·제거 | Windows x64 선택형 시험판 |

1. [v0.1.0 Windows 시험판](https://github.com/jinhwansong/NuriTools/releases/tag/v0.1.0)에서 누리클린 설치 파일이나 선택형 런처를 내려받습니다. 현재 설치 파일은 미서명 상태입니다. 릴리스에 SHA-256 목록이 있습니다. [Code signing policy](docs/code-signing.md)
2. 누리클린을 열고 **사진 정보 지우기** 또는 **문서 정보 지우기**를 선택합니다. 처음이라면 예시 파일로 시작하세요.
3. 파일을 놓거나 선택하고, 도구가 찾은 항목을 확인합니다.
4. **정보를 지운 사본 저장**을 누릅니다. 여러 파일을 넣은 경우 지원되는 사본을 따로 또는 ZIP으로 저장할 수 있습니다. 공유 전 사본을 열어 결과를 확인하세요.

![누리클린에서 예시 사진의 텍스트 메모 두 개를 확인하고 별도 사본을 저장하는 Windows 앱 화면](docs/previews/readme-cleaner.webp)

**지원 형식**은 사진 JPEG·PNG·WebP·HEIC/HEIF 정지 이미지, 문서 PDF·DOCX·XLSX·PPTX·HWPX입니다. 파일당 최대 32 MiB, 한 작업에 최대 20개 및 총 96 MiB까지 처리합니다. 암호화·전자서명 문서는 지원 범위에서 제외됩니다.

파일 속성을 지운 뒤에도 사진 속 얼굴·글자, 문서 본문·댓글·변경 기록·첨부는 남을 수 있습니다. 아이폰 HEIC는 JPG 사본을 만들며, 추가 영상이 들어 있는 JPEG는 사용자가 정지 사진만 저장하도록 선택할 수 있습니다. 원본은 보관하세요.

## 웹 도구

[로컬 실행](#로컬-실행과-빌드) 후 홈페이지에서 **설치 없이 웹 도구 쓰기**를 선택합니다. `/` 키로 이름이나 파일 형식을 검색하고 `Esc` 키로 검색을 지울 수 있습니다. 화면 설정에서 글자 크기·고대비·다크 모드·동작 줄이기를 조절할 수 있습니다.

| 도구 | 사용 방법 |
| --- | --- |
| 사진 정보 지우기 | 사진을 넣고 촬영 위치·기기 정보 등 제거 항목을 확인해 사본을 저장합니다. |
| 문서 정보 지우기 | PDF나 오피스 문서를 넣고 작성자·회사명 등 기본 속성을 지운 사본을 저장합니다. |
| PDF 합치기·나누기 | PDF를 넣고 원하는 페이지를 선택하거나, 순서와 방향을 조정해 PDF 또는 ZIP으로 저장합니다. |
| QR·링크 검사 | QR 이미지나 URL을 넣고 대상 주소를 열기 전에 위험 신호를 확인합니다. 새 QR도 만들 수 있습니다. |
| 사진 모자이크 | 얼굴이나 민감한 영역을 지정하고 모자이크·흐림·단색 가리기를 적용합니다. |
| 한글 압축기 | ZIP을 선택해 깨진 한글 파일명을 복원하고 새 ZIP을 만듭니다. |
| 중복 파일 찾기 | 파일이나 폴더를 선택해 같은 파일과 유사 사진을 비교하고 결과 목록을 내보냅니다. |
| 큰글씨·낭독 도우미 | 텍스트를 붙여넣거나 문서를 열고 글자 크기와 읽기 자를 조절합니다. 낭독에는 기기에서 제공하는 음성을 사용합니다. |
| 색상 명암비 검사 | 글자색과 배경색을 입력하고 WCAG AA·AAA 판정과 색상 제안을 확인합니다. |

![웹 누리PDF에서 편집할 페이지를 선택하는 화면](docs/previews/readme-pdf.webp)

## 로컬 실행과 빌드

개발 환경에는 Node.js와 [pnpm](https://pnpm.io/)이 필요합니다. 패키지 관리자 버전은 `package.json`에 고정되어 있습니다.

```sh
git clone https://github.com/jinhwansong/NuriTools.git
cd NuriTools
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @nuritools/web preview --host 127.0.0.1
```

브라우저에서 [127.0.0.1:4173](http://127.0.0.1:4173/)을 엽니다. 개발 중에는 `pnpm --filter @nuritools/web dev`를 사용할 수 있습니다. Windows x64 설치 파일을 만들려면 Tauri용 Rust·MSVC 빌드 환경을 준비한 뒤 `pnpm run build:windows`를 실행합니다. [설치 파일 경로와 배포 빌드](docs/deployment-guide.md)

```sh
pnpm typecheck
pnpm test
```

### CLI와 MCP

빌드 후 아래처럼 작업 폴더 기준 상대 경로로 파일을 지정합니다. `--json`은 결과를 JSON으로 출력합니다. 사본 저장에는 `--yes`가 필요합니다. 기존 파일을 덮어쓰지 않습니다.

```sh
node apps/meta-cleaner/dist-cli/cli.js inspect --input photo.png --json
node apps/meta-cleaner/dist-cli/cli.js clean --input photo.png --output photo.clean.png --yes --json
node apps/meta-cleaner/dist-cli/cli.js mcp
node apps/launcher/dist-cli/cli.js list --json
```

## 개발 상태와 기여

Windows x64와 Chrome에서 검증했습니다. macOS 배포판은 준비 중입니다. 버그를 발견하면 [Issues](https://github.com/jinhwansong/NuriTools/issues)에 사용 환경, 도구 이름, 재현 순서와 기대 결과를 적어 주세요. 민감한 파일 대신 공개 가능한 예시로 재현해 주세요.

- [앱과 패키지 구조](docs/architecture.md)
- [빌드·배포 안내](docs/deployment-guide.md)
- [테스트 결과와 미검증 범위](docs/test-report.md)
- [Windows 코드 서명 안내](docs/code-signing.md)
- [MIT 라이선스](LICENSE) · [제3자 라이선스](THIRD_PARTY_LICENSES.md)
