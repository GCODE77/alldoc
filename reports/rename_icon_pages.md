# 이름 변경, 아이콘, 웹 배포 경로 보고 (2026-12-09)

## 1) 앱 이름 "모두문서"(영문 AllDoc)
* 바꾼 곳: index.html title("모두문서 AllDoc")과 화면 제목 h1("모두문서"), manifest name("모두문서 AllDoc")과 short_name("모두문서"), Android strings.xml app_name과 title_activity_main("모두문서"), capacitor.config.json appName, package.json 설명. 앱 ID kr.docedit.app 유지.
* 확인: APK aapt 결과 application-label '모두문서', APK 안 index.html title과 manifest 이름 반영. theme_color는 아이콘 색에 맞춰 #1E3A8A.
* 바꾸지 않은 곳: 샘플 pptx 안의 문구("통합 문서 편집기 개발 일정")와 tests/helpers.js 시험 문장은 시험 데이터라 그대로. 이전 보고서와 계획 문서의 옛 이름은 기록이라 그대로.

## 2) 아이콘
* 원본: src/assets/icon/alldoc.svg (직접 그림. 짙은 남색 #1E3A8A 둥근 사각, 흰 문서와 접힌 모서리, 문서 아래 4색 띠 PDF #E5484D, 엑셀 #30A46C, PPT #F76B15, 한글 #3E63DD, 글자 없음).
* 생성: scripts/make_icons.mjs (npm run icons). SVG의 rect와 polygon을 읽어 4x4 슈퍼샘플링으로 직접 래스터화(외부 라이브러리 없음). 이전 아이콘 생성 코드(prepare_assets.mjs 일부, make_android_assets.mjs)는 이 스크립트로 대체해 삭제했다.
* 출력: PWA icon-192, icon-512, icon-maskable-512(그림을 85%로 줄여 안전 영역 안에 넣음, 문서 모서리까지 거리 183.6px는 안전 원 반지름 204.8px 이내), 안드로이드 mipmap 5개 해상도(mdpi 48, hdpi 72, xhdpi 96, xxhdpi 144, xxxhdpi 192)의 ic_launcher와 ic_launcher_round, 적응형 전경 5개(108dp 기준 108~432px, 그림 85%), 적응형 배경색 #1E3A8A(ic_launcher_background.xml), 시작 화면 단색 남색.
* 미리보기: reports/icon_preview.png (큰 것, 96, 48, 32px, 원형, maskable을 밝은 배경과 어두운 배경에 나란히). 직접 열어 보았고 32px와 48px에서도 문서 모양과 4색 띠가 구분된다.
* 미확인: 실제 폰 런처에서의 모양(기종별 마스크)은 보지 못했다.

## 3) GitHub Pages 배포 (https://gcode77.github.io/unified-doc-editor/)
* base 분리: vite.config.js가 환경 변수 BASE_PATH(없으면 './'), OUT_DIR(없으면 dist)를 읽는다. APK와 로컬 빌드는 기존 './', Pages 빌드만 scripts/pages.mjs build 가 BASE_PATH=/unified-doc-editor/, OUT_DIR=dist-pages 로 만든다(APK용 dist를 덮지 않음). npm run build:pages, npm run preview:pages.
* 하위 경로 정합: 서비스 워커는 ./sw.js 로 등록되어 범위가 /unified-doc-editor/ 이고, 미리 캐시 목록, manifest start_url, scope, share_target action이 모두 상대 경로라 같은 하위 경로로 풀린다. CSP는 경로와 무관('self'). 코드 수정 없이 맞았고 아래 실측으로 확인.
* 워크플로: .github/workflows/pages.yml (main 푸시 시 checkout, Node 22, npm ci, npm run build:pages, upload-pages-artifact(dist-pages), deploy-pages). 시험(npm test)은 CI 환경(리눅스)에서 한 번도 돌려 본 적이 없어 배포 조건에 넣지 않았다. 워크플로는 이 PC에서 실행해 보지 못했다(미확인).
* 하위 경로 preview 실측(127.0.0.1에서 /unified-doc-editor/ 로 서비스, localhost 접근):

| 항목 | 결과 |
|---|---|
| 제목과 화면 제목 | 모두문서 AllDoc, 모두문서 |
| 서비스 워커 | activated, 범위 http://localhost:5181/unified-doc-editor/, 캐시 204개 |
| manifest | start_url, scope, share_target action 모두 /unified-doc-editor/ 아래로 해석 |
| 온라인 4형식 열기와 저장 | 4/4 (저장 크기 747,753, 7,090, 19,128, 154 B), 오류 0, CSP 위반 0, 외부 요청 0 |
| 서버 종료 후 오프라인 4형식 열기와 저장 | 4/4 (747,750, 7,090, 19,128, 154 B), 외부 요청 0, CSP 위반 0 |
| 오프라인 공유로 열기(share-target POST, 같은 출처) | 통과, 파일이 열림 |

* 저장소 쪽 준비(저장소 주인 작업): GitHub 저장소 Settings의 Pages Source를 "GitHub Actions"로 지정해야 배포된다. 저장소와 푸시는 하지 않았다(팀장 지시).
* 주의(실측으로 발견): 같은 출처(localhost:5181)에 이전에 등록된 루트 범위 서비스 워커가 있으면 하위 경로 시험이 옛 화면으로 보인다. 시험 전에 등록 해제와 캐시 삭제가 필요했고 정리해 두었다. 실제 Pages 주소는 다른 출처라 해당 없다.

## 4) APK 재빌드
* release\모두문서.apk 10,472,497 B (android/app/build/outputs/apk/release/app-release.apk 와 동일, cmp 일치). BUILD SUCCESSFUL.
* apksigner verify: Verifies, v2 서명 true, 서명자 1명, 서명 인증서 SHA-1은 이전 APK와 같다(같은 키 사용). 패키지 kr.docedit.app, versionCode 1, minSdk 29, 권한 2개(INTERNET, 앱 내부 권한).
* npm test 140/140.
* release\통합문서편집기.apk(옛 이름, 이전 단계 산출물)는 팀장이 7단계를 확인 중일 수 있어 지우지 않았다. 필요 없으면 팀장이 지운다.
* 에뮬레이터, 기기 없음으로 설치와 실행은 여전히 미확인.

## 미해결, 미확인
* 실기기 설치 실행, 폰 런처 아이콘 모양, GitHub Actions 실제 실행과 Pages 공개 주소 동작.
* 이전 보고서의 미확인 항목(Capacitor 주입 스크립트와 CSP 상호작용, 공유 시트 Origin 등)은 그대로다.
