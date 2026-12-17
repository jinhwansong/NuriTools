# 로컬 빌드와 배포 준비

2026-12-13 · Windows x64 시험판. 이 절차는 로컬 산출물을 생성한다. 원격 배포나 코드 서명은 수행하지 않는다.

## 공통 확인

저장소 루트에서 실행한다. 이번 빌드는 pnpm 12.21.0, pnpm 내부 Node 24.22.3, Vite 6.4.6을 사용했다. Chrome이 기본 경로와 다른 곳에 있으면 `CHROME_PATH`를 해당 실행 파일로 지정한다.

```sh
pnpm install --frozen-lockfile
pnpm exec turbo run build typecheck test --force --continue
```

## 웹

`apps/web/dist`가 정적 호스팅 대상이다. 하위 폴더의 `index.html`을 해당 URL에 제공하고 리소스는 사이트 루트 기준으로 연결한다. 루트에 있는 TTS 시안과 `dist-ssr`는 웹 산출물에 포함하지 않는다. Windows 설치 파일은 아래 다운로드용 절차에서만 포함한다.

아래 세 미리보기 명령은 각각 별도 터미널에서 실행한다. 포트를 변경하면 통합 테스트의 대상 주소도 확인한다.

```sh
pnpm --filter @nuritools/web preview --host 127.0.0.1 --strictPort
pnpm --filter @nuritools/meta-cleaner exec vite preview --host 127.0.0.1 --port 4174 --strictPort
pnpm --filter @nuritools/launcher exec vite preview --host 127.0.0.1 --port 4175 --strictPort
```

`pnpm --filter @nuritools/web smoke`로 포털부터 독립 앱과 런처까지 확인한다. 선택적으로 `NURI_SCREENSHOTS`에 기존 폴더를 지정하면 화면을 PNG로 저장한다. 루트 페이지의 정적 HTML, 세 도구의 주소, 가이드, 데스크톱 안내, `llms.txt`, `robots.txt`, `licenses.txt`를 점검한다. 도메인과 공개 URL은 아직 확정하지 않았다.

## Windows x64

개발 PC에는 Rust MSVC 도구 모음, Windows 빌드 도구, WebView2와 Tauri 빌드 환경이 필요하다. 누리클린을 먼저 빌드해 런처가 그 실행 파일을 포함하도록 루트 스크립트를 사용한다.

```powershell
pnpm run build:windows
$env:CARGO_TARGET_DIR = (Resolve-Path apps/launcher/src-tauri/target).Path
$env:NURI_CLEAN_EXE = (Resolve-Path apps/launcher/src-tauri/target/release/nuri-clean.exe).Path
cargo test --release --manifest-path apps/launcher/src-tauri/Cargo.toml
node apps/web/scripts/windows-smoke.mjs
```

두 실행 파일의 공통 출력 경로는 `apps/launcher/src-tauri/target/release`다. 그 아래 `bundle/nsis`에 설치판 두 개와 `SHA256SUMS.txt`를 저장한다. 이 목록은 현재 로컬 빌드의 파일 비교용이다. 각 파일을 바꾸거나 서명한 후에는 다시 계산한다. WebView2 테스트는 별도 프로필을 만들고 기존 관리본이 있으면 설치·제거 검사를 건너뛴다.

### Windows 다운로드를 포함한 웹 빌드

Windows 설치 파일을 빌드한 뒤 PowerShell에서 실행한다. 공개 배포본은 `SITE_URL`에 실제 HTTPS 사이트 주소를 넣는다. 로컬 확인용 빌드에서는 두 사이트 주소 설정 줄을 생략한다.

```powershell
$env:VITE_NURI_WINDOWS_INSTALLERS = '1'
$env:SITE_URL = 'https://example.com'
$env:REQUIRE_SITE_URL = '1'
try {
  pnpm --filter @nuritools/web build
} finally {
  Remove-Item Env:VITE_NURI_WINDOWS_INSTALLERS, Env:SITE_URL, Env:REQUIRE_SITE_URL -ErrorAction SilentlyContinue
}
pnpm --filter @nuritools/web preview --host 127.0.0.1 --strictPort
```

이 빌드는 현재 앱 버전과 SHA-256이 일치하는 설치 파일 두 개를 `apps/web/dist/downloads/`에 포함한다. 파일이 없거나 해시가 다르면 빌드가 실패한다. 홈에서는 누리클린을, 데스크톱 앱 페이지에서는 누리클린과 선택형 런처를 내려받을 수 있다. 정적 호스트에 배포할 때 `downloads/`까지 함께 올린다.

## 배포 전 확인할 일

- 별도 Windows 환경에서 두 설치 마법사, 제거와 기존 버전 교체, WebView2가 없는 초기 환경을 확인한다. 현재 산출물은 서명하지 않았다.
- 포함한 제3자 코드와 글꼴 고지, Rust 전이 의존성의 재배포 조건을 확인한다. 코드나 의존성을 바꾸면 `scripts/licenses.mjs`의 대상 목록을 대조하고 고지를 갱신한다.
- 공개 승인, 서명, 실제 다운로드의 해시 검증을 마친 제품만 카탈로그에 등록한다. 현재 모델 목록은 비어 있다.
- macOS 패키징과 실기 테스트, 원격 업데이트 및 배포 자동화는 별도 과제다. [검증 기록](test-report.md)을 참조한다.
