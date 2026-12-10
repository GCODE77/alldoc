# 18단계 PC 앱(Electron, Windows) 구현 보고

작성: Sonnet 구현자 / 2026-12-10 / 커밋·푸시 안 함, samples_private, _keys 건드리지 않음

## 결과
* 설치 파일 `release\desktop\AllDoc-Setup-1.14.0.exe` 132,636,998 바이트(약 126.5MiB). 실행 폴더 `release\desktop\win-unpacked\AllDoc.exe`(Electron 45.7.0, electron-builder 26.18.0, 둘 다 MIT, devDependencies, 정확한 버전 고정).
* `npm test` 381/381 통과(기존 380 + 업데이트 exe 자산 선택 1). `npm run build` 통과, 웹 dist 의 CSP connect-src 는 변경 없음(`'self' data: blob: https://api.anthropic.com`). `npm run check:licenses` 통과(production 의존성만 검사, 새 production 의존성 없음).

## 구성
* `desktop/main.cjs`, `desktop/preload.cjs`, `desktop/electron-builder.json`, `desktop/build/icon.ico`(scripts/make_icons.mjs 가 alldoc.svg 에서 16~256px PNG 내장 ICO 로 생성), `scripts/desktop.mjs`(npm run desktop:dev / desktop:build).
* 웹 빌드: `DESKTOP_BUILD=1 BASE_PATH='' OUT_DIR=dist-desktop`. vite.config.js 의 CSP 에서 APK_BUILD 와 같이 DESKTOP_BUILD 일 때만 connect-src 에 api.github.com 추가(api.anthropic.com 유지). 웹/Pages 빌드에는 없음.
* 로딩: 사용자 지정 프로토콜 `app://alldoc/`(standard, secure, fetch 지원). main 이 dist-desktop(설치본에서는 app.asar 안)의 파일을 직접 읽어 응답하고, 폴더 밖 경로(..)는 403. 빌드된 index.html 의 CSP 메타가 그대로 적용된다.
* 보안: contextIsolation true, nodeIntegration false, sandbox true, webSecurity true, remote 모듈 없음, 패키지된 앱은 devTools 끔, 메뉴 없음, 권한 요청 전부 거부, webview 금지, 새 창 deny(https 주소만 shell.openExternal), `app://alldoc` 밖으로의 이동 차단(https 면 외부 브라우저로), IPC 는 메인 창에서 온 것만 처리, open-external 은 https 만. preload 는 `window.alldocDesktop` 에 isDesktop, platform, onOpenFile(cb), saveFile(name, bytes), openExternal(url) 만 노출(화면에서 require, process 없음 확인).
* 서비스 워커: 데스크톱(`isDesktop`)에서는 등록하지 않음(src/main.js). 시험 실행에서 등록 0건 확인. (dist-desktop 에 sw.js 파일은 들어 있으나 쓰이지 않음.)
* 파일 열기: argv 첫 실행과 `requestSingleInstanceLock` second-instance 모두 처리. 지원 확장자 16종(.hwp .hwpx .pdf .docx .xlsx .pptx .txt .md .html .epub .xmind .mm .opml .drawio .mmd .excalidraw)만, 존재하는 파일만, 50MB 초과는 'toobig' 오류로 보냄. 화면이 준비되기 전에 들어온 파일은 큐에 두었다가 onOpenFile 등록 시 전달.
* 저장: `src/common/native.js` 에 isDesktop 분기(desktopSave, initIncoming, nativeOpenExternal). `src/main.js` deliver()가 데스크톱에서는 "다른 이름으로 저장" 대화상자를 띄움(기본 위치 문서 폴더, 확장자 필터). 대화상자를 닫으면(취소) 변경 표시를 유지하고 오류 토스트 없이 흐름을 멈춘다(저장 후 탭 닫기, 저장 후 업데이트가 저장 안 된 채 진행되지 않게 취소를 던지는 방식). 저장 토스트는 새 문구 "저장됨: {name}".
* 닫기: 저장하지 않은 변경이 있으면 Electron 쪽 확인창(will-prevent-unload, 시스템 언어가 ko 면 한국어).
* 업데이트: APK 와 같은 GitHub 릴리즈 조회를 재사용(electron-updater 안 씀). `pickUpdate(release, ver, 'exe')` 는 자산 이름이 `AllDoc-Setup-X.Y.Z.exe` 이고 주소가 이 저장소 releases/download/ 인 것만 인정. 새 버전이면 대화상자(데스크톱 전용 문구, 서명 없음 안내 포함) -> 시스템 브라우저로 exe 주소 열기. i18n 키 2개 추가(ko 생성, en 번역).
* 설치기(NSIS): appId kr.docedit.desktop, productName 모두문서, oneClick false, perMachine false(사용자별), 설치 폴더 선택 가능, 산출물 이름 AllDoc-Setup-${version}.exe, 코드 서명 없음. 실행 파일 이름은 안전을 위해 AllDoc.exe(바로가기 이름은 모두문서). 파일 연결은 위 16개 확장자(role Editor). app.asar 에는 desktop 코드와 dist-desktop 만 넣고 node_modules 는 제외(앱 안에 node_modules 0건 확인). 설치 폴더에 LICENSE.electron.txt, LICENSES.chromium.html, resources\THIRD_PARTY_NOTICES.md 포함.
* 문서: THIRD_PARTY_NOTICES.md 에 PC 앱 구성요소(Electron MIT, Chromium 고지, electron-builder) 추가, docs/RELEASE.md 8절 추가(빌드, 시험, gh release upload, SmartScreen 안내, 업데이트 동작).

## 확인한 것(win-unpacked\AllDoc.exe 를 실행, 원격 디버깅 포트로 화면 조회 후 종료)
* 창이 뜨고 `app://alldoc/index.html` 로 로드됨, CSP 메타에 api.github.com 포함, 모두문서 화면 정상.
* argv 로 샘플 2개(basic.md, synth_table.hwpx)를 넘겨 실행하면 탭 2개로 열림(hwpx 는 rhwp wasm 로드 후 "1쪽" 표시까지 확인).
* 이미 실행 중일 때 다른 프로세스로 xlsx 를 넘기면 그 프로세스는 즉시 종료(코드 0)하고 기존 창에 새 탭으로 열림.
* 화면에서 `require`, `process` 없음, 서비스 워커 등록 0건, 외부 사이트(example.com) fetch 는 CSP 로 차단, api.github.com 조회는 200.

## 확인하지 못한 것
* 설치 파일 실행(설치, 시작 메뉴 바로가기, 파일 연결 등록, 더블클릭 열기, 제거): 시스템에 설치하지 않았다. 오너가 설치해서 확인 필요(특히 한글 productName 바로가기와 확장자별 연결, .hwp 가 다른 한글 프로그램과 충돌하는지).
* 저장 대화상자의 실제 동작(창을 직접 눌러 보지 못함. 코드 경로와 취소 처리만 작성, 자동 시험 없음).
* SmartScreen 경고 화면 실물, 백신 오탐 여부. 새 버전 알림 대화상자의 실제 표시(릴리즈에 exe 자산이 아직 없음).
* 화면 높이와 창 크기별 레이아웃, 고해상도 배율. 스크린샷은 찍었으나 눈으로 점검하지 않았다.

## 주의와 한계
* 설치 파일 약 127MiB(Chromium 포함). 압축 해제 후 설치 크기는 약 250MB 이상.
* 코드 서명 없음: SmartScreen 경고, 일부 백신 오탐 가능. 자동 업데이트 아님(브라우저로 내려받아 실행).
* Electron 배포본의 ffmpeg 등 Chromium 구성요소 라이선스(LICENSES.chromium.html 전체)는 정책 허용 목록(MIT/Apache/BSD/ISC 등)을 넘는 항목이 섞여 있을 수 있다(LGPL 계열 등). 이 앱은 해당 기능을 쓰지 않고 파일을 수정 없이 동봉했지만, 정책상 오너 확인이 필요하다.
* 홈 화면 안내문 "한글 파일은 처음 한 번은 인터넷이 필요합니다(약 11MB)"는 PC 앱에서도 그대로 보인다(실제로는 wasm 이 설치본에 들어 있어 인터넷이 필요 없음). 문구는 고치지 않았다.
* Mac, Linux 설치 파일은 하지 않음(계획대로 이후).
* package.json 의 description 필드가 이미 깨진 글자 상태라 electron-builder 설정에서 extraMetadata 로 영문 설명을 덮어썼다.
