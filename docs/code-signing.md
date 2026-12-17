# Windows Code signing policy

누리클린과 누리도구 런처의 [Windows x64 공개 시험판 v0.1.0](https://github.com/jinhwansong/NuriTools/releases/tag/v0.1.0)의 Authenticode 상태는 `NotSigned`입니다. 일반 Win32 설치 파일은 서명 없이 실행할 수 있는 환경도 있지만, SmartScreen 또는 기기 정책에 따라 경고가 표시되거나 실행이 제한될 수 있습니다. 서명된 신규 파일도 SmartScreen 평판이 형성되기 전에는 경고가 나타날 수 있습니다. [Microsoft SmartScreen 안내](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)

## 무료 서명 후보

[SignPath Foundation](https://signpath.org/apply)은 요건을 승인받은 오픈소스 프로젝트에 무료 코드 서명을 제공합니다. 현재 NSIS 설치 파일을 웹에서 배포하려는 누리도구에 검토할 경로입니다. 승인된 서명에는 SignPath Foundation이 게시자로 표시됩니다.

1. 공개 저장소에서 소스, 라이선스, 기능 설명과 해당 설치 형식의 릴리스 이력을 마련합니다. Foundation은 프로젝트 유지 관리와 확인 가능한 평판도 심사합니다.
2. GitHub 및 SignPath 계정에 MFA를 설정하고 변경 검토자와 릴리스 서명 승인자를 지정합니다. 공식 신청 양식에서 프로젝트 승인을 요청합니다.
3. 승인 후 [SignPath GitHub 연동](https://docs.signpath.io/trusted-build-systems/github)으로 신뢰할 수 있는 CI가 소스에서 빌드한 산출물만 제출합니다. 설치 파일에 포함되는 자체 실행 파일부터 서명 순서를 구성하고, 각 릴리스의 서명 요청은 지정한 담당자가 승인합니다.
4. 서명된 최종 설치 파일의 Authenticode 상태와 타임스탬프를 확인하고, 최종 파일로 SHA-256 목록을 다시 생성합니다. 홈페이지와 릴리스 페이지에 실제 서명 제공처, 승인 역할 및 개인정보 처리 안내를 게시합니다.

요건 전체와 심사 기준은 [SignPath Foundation 조건](https://signpath.org/terms)을 따릅니다. 누리도구는 아직 해당 서비스에 신청하거나 승인받은 상태가 아닙니다.

## SignPath 신청 초안

**Project name:** NuriTools (누리도구)

**Project, license and release:** [Public source repository](https://github.com/jinhwansong/NuriTools) · [MIT license](https://github.com/jinhwansong/NuriTools/blob/main/LICENSE) · [Windows x64 v0.1.0 prerelease](https://github.com/jinhwansong/NuriTools/releases/tag/v0.1.0)

**What the project does:** NuriTools is a collection of free local utilities. Its primary Windows application, NuriClean, inspects supported photo and document metadata such as camera information, location and author properties. It writes cleaned copies locally while preserving the original files. The optional Windows launcher installs, starts and removes the bundled copy of NuriClean. The project also provides browser tools separately.

**What we want to sign:** The project-built NuriClean and NuriTools Launcher Windows x64 executables and their NSIS installers. The existing public prerelease includes both installer files and a SHA-256 checksum list. The candidate CI build will use the repository's lockfiles and `pnpm run build:windows` for a reviewed commit. We intend to use SignPath's GitHub origin verification and have an authorized maintainer approve each signing request.

**Privacy and support:** The Windows tools process user-selected files locally and do not require accounts. See the [user guide and screenshots](https://github.com/jinhwansong/NuriTools#readme), [third-party licenses](https://github.com/jinhwansong/NuriTools/blob/main/THIRD_PARTY_LICENSES.md) and [issue tracker](https://github.com/jinhwansong/NuriTools/issues).

제출 시 소유자가 연락처를 입력하고 GitHub·SignPath MFA 상태, 검토자와 승인자 권한, 공개 유지 관리 및 평판 근거를 확인한다. 첫 공개 시험판 링크는 준비했다. Foundation 심사 결과에 따라 추가 운영 이력이 필요할 수 있다. [공식 신청 양식](https://signpath.org/apply)

Microsoft Store를 통해 배포하는 MSIX는 심사 후 Microsoft가 서명합니다. 이 경로에는 Store 제출과 MSIX 패키징이 필요합니다. 자체 서명 인증서는 관리자가 신뢰를 설정한 테스트 환경에 사용할 수 있습니다. [Microsoft 코드 서명 옵션](https://learn.microsoft.com/en-au/windows/apps/package-and-deploy/code-signing-options)

## 파일 처리

누리클린은 사진과 문서에서 속성을 찾고 사본을 사용자 기기에서 만듭니다. 런처의 시험판은 함께 제공되는 누리클린을 관리합니다. 각각의 지원 범위는 [README](../README.md)와 [배포 안내](deployment-guide.md)에 있습니다.
