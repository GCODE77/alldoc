# 인수인계 문서: 모두문서 AllDoc (프로젝트 이름: 통합 문서 편집기)

> 2026-12-09 앱 이름이 "모두문서"(AllDoc)로 바뀌었다. 최신 APK는 release\모두문서.apk, 아이콘 원본은 src/assets/icon/alldoc.svg(scripts/make_icons.mjs 가 생성), 웹 배포는 .github/workflows/pages.yml 과 npm run build:pages(BASE_PATH=/alldoc/). 상세는 reportsename_icon_pages.md. 아래 본문의 옛 이름과 옛 APK 이름은 그 시점 기록이다.

작성 2026-12-09 (김순자, 7단계 완료 시점). 다른 세션이나 도구가 이어받을 때 이 파일을 먼저 읽는다. 상세 근거는 plan.md, research.md, reports\stage*.md, progress.md.

## 1. 반드시 지켜야 하는 운영 원칙
* 규칙 문서: `C:\Users\GLORY\Documents\프로그램 제작\CLAUDE AI_에이전트_운영_및_프로젝트_실행_규칙.md` (프로젝트 루트의 HANDOFF.md 는 다른 프로젝트(경매 권리분석) 것이므로 건드리지 않는다. 이 파일이 통합 문서 편집기 인수인계다).
* 보고는 한국어, 대시 기호 쓰지 않기, 추측 금지(모르면 미확인으로 적기), 작업 폴더 밖 임시 파일 금지(임시물은 세션 scratchpad), 범위 확장 금지, 합격 기준을 낮추지 않기(완화 금지).
* 오너 지시(2026-12-09): 최종 단계까지 승인 없이 진행. 단계가 끝나면 팀장 검증을 기다리지 않고 보고만 남기고 멈춘다. plan.md 12절에 기록돼 있다.
* 보고 형식: 기준별 수치, 방식 결정과 근거, 미해결 문제만. 의도적 불량 입력 1회 필수(규칙 5.4).
* 새 라이브러리는 라이선스 원문을 직접 읽고(MIT, Apache-2.0, BSD, ISC 허용, 글꼴은 OFL-1.1, GPL/AGPL/상용은 오너 승인 전 불가) THIRD_PARTY_NOTICES.md 와 앱 라이선스 화면(src/common/licenses/index.js)에 함께 추가한다.
* 문서는 모두 기기 안에서 처리하고 서버로 보내지 않는다. 외부 도메인 요청 0건을 유지한다(CSP로 강제).
* review_opus.md, reports\stage6_review.md 는 읽기 전용이다.
* 서명 키 비밀번호는 보고, 채팅, 저장소 파일에 쓰지 않는다. 키스토어는 프로젝트 밖 `..\_keys\docedit\` 에만 둔다.

## 2. 프로젝트 현재 상태
* 하나의 폰 앱으로 PDF, 엑셀(xlsx), PPT(pptx), TXT 를 보고 편집한다. HWPX, HWP 는 3단계가 보류라 미구현(화면에 형식 자리만 있음).
* 형태: PWA(오프라인) 와 Capacitor 안드로이드 APK 두 가지. 웹 코드는 한 벌이고 APK 는 dist 를 감싼다.
* 단계 상태: 0, 1, 2, 4, 5, 6단계 팀장 검증 통과. 7단계(APK) 구현 완료, 팀장 검증 대기. 3단계 보류(한글 샘플 미확보, 대체 샘플 통과 금지).
* 자동 시험 npm test 140/140. APK 는 서명 검증과 매니페스트 확인까지 했고 실기기 실행은 미확인(에뮬레이터, 기기 없음).
* 마지막 산출: `release\통합문서편집기.apk` (10,460,641 B, kr.docedit.app 1.0).

## 3. 전체 모듈 구성 및 모듈 지도
(통합문서편집기 폴더 기준)
* 진입: `index.html`, `src/main.js`(열기 버튼, 파일 입력, 드래그, 저장 버튼, 라이선스 화면, 오류 화면, 공유로 열기 받기(?shared), 서비스 워커 등록, 안드로이드 연결 호출).
* 공통 `src/common/`: detect.js(확장자와 시그니처 판별, 크기 제한 validateFile), fileio.js(저장 이름 _edited_YYYYMMDD_HHMM, 다운로드 저장, 50MB 상한), viewers.js(형식별 동적 import 레지스트리), native.js(Capacitor 연결: 안드로이드에서만 동작), licenses/index.js(앱 안 라이선스 화면 데이터).
* TXT `src/txt/txt.js`: 인코딩 판별(UTF-8, CP949), 편집, 저장.
* PDF `src/pdf/`: pdfview.js(pdf.js 보기, 편집 도구 4종 텍스트, 형광펜, 메모, 서명과 삭제), save.js(pdf-lib 로 저장, 나눔고딕 통째 임베딩), signpad.js(손가락 서명판).
* 엑셀 `src/xlsx/`: model.js(ExcelJS 읽기 저장), calc.js(fast-formula-parser 기반 의존 그래프와 순환 감지), extra_funcs.js(MIN, MAX, COUNTA, MATCH 직접 구현), xlsxview.js(표 화면과 셀 편집).
* PPT `src/pptx/`: pptxmodel.js(slide XML 직접 글자 수정), pptxview.js(PptxViewJS 렌더링과 글자 수정 화면).
* PWA: `public/manifest.webmanifest`(share_target 포함), `pwa/sw.template.js`(빌드 때 vite 플러그인이 dist/sw.js 생성, 전량 미리 캐시, 공유 POST 출처 검사), `vite.config.js`(서비스 워커 생성과 CSP 메타 태그 삽입 플러그인), `scripts/prepare_assets.mjs`(public/pdfjs 자산과 아이콘 생성, build와 dev 전에 자동 실행).
* 안드로이드 `android/`: Capacitor 6.2.4 프로젝트. 직접 작성한 부분은 `app/src/main/java/kr/docedit/app/{MainActivity,DocBridgePlugin}.java`(들어온 파일 받기, 다운로드 저장, 공유 시트), `AndroidManifest.xml`(VIEW, SEND 필터), `app/build.gradle`(서명 설정), `variables.gradle`, `build.gradle`, `gradle.properties`. 나머지는 Capacitor 생성물. `scripts/make_android_assets.mjs` 가 아이콘과 시작 화면 생성.
* 시험 `tests/`: node 시험(detect, fileio, txt, pdf_save, xlsx_calc, xlsx_extra_funcs, xlsx_roundtrip, pptx_roundtrip, selfcheck), tests/lib(독립 검증 파서 verify_pdf, verify_xlsx, verify_pptx, png), tests/browser(stage1, 2, 4 점검 페이지와 ui_check, 개발 서버에서 실행), tests/spike(방식 결정 스파이크).
* 샘플 `samples/`: 생성 스크립트와 결과(txt, pdf, xlsx, pptx, mismatch, detect_ok), SAMPLES.md 에 설명, 각 expected.json 은 생성 시점 기록값.

## 4. 지금까지 완료한 작업
* 0단계: Vite 바닐라 JS 뼈대, 파일 열기, 형식 판별, TXT, 오류 화면, 라이선스 화면, 나눔고딕 번들.
* 1단계 PDF: pdf.js 는 보기만, 저장은 pdf-lib(스파이크 근거 reports\stage1_spike.md). 편집 4종과 서명, 샘플 6개.
* 2단계 엑셀: ExcelJS 읽기 저장(서식 16개 중 15개 유지), 수식 엔진 20/20, 연쇄 계산, 순환 감지(reports\stage2*.md).
* 4단계 PPT: PptxViewJS 보기, 글자 수정은 slide XML 직접(reports\stage4.md).
* 5단계 PWA: manifest, 서비스 워커 전량 캐시 204개 9.26MB, 오프라인 4형식 열기 저장, pdf.js 글꼴 자산 번들과 라이선스 결정(Liberation 제외), 공유로 열기 시험(reports\stage5.md).
* 6단계 독립 검증 지적 수정: share-target 출처 검사(서비스 워커에서 Sec-Fetch-Site 가 안 보여 Origin과 referrer 사용), 50MB와 1개 제한, 만료 공유 정리, 형광펜 수평 끌기, PPT 확인 첫 클릭 방어 수정(원인 미확인), CSP 메타(reports\stage6_fix.md).
* 7단계 APK: Capacitor 6.2.4 로 감싸기, 연결 프로그램과 공유 받기, 다운로드 폴더 저장과 공유 버튼, release 서명 APK, 라이선스 고지(reports\stage7.md).

## 5. 진행 중인 작업
* 없음. 7단계 보고 후 팀장 검증 대기 상태다.

## 6. 미해결 문제 및 위험 요소
* 실기기 확인 전부 미확인: APK 설치와 실행, VIEW와 SEND 인텐트, 다운로드 저장, 홈 화면 설치 PWA, 안드로이드 공유 시트 POST의 Origin 유무(웹 share-target 이 정상 공유를 거절할 가능성), plan.md 7절 20건.
* Capacitor 가 html 에 주입하는 인라인 스크립트와 우리 CSP 메타의 상호작용은 규격 지식에 의존(실행 확인 못 함). 안드로이드에서 네이티브 기능이 안 되면 가장 먼저 의심한다(reports\stage7.md).
* Capacitor 6 은 유지 보수 메이저. 7, 8 은 JDK 21 필요(이 PC엔 JDK 17만 있음, 설치는 오너 결정).
* 3단계 HWPX/HWP: 실제 한글 샘플 HWPX 3개와 HWP 3개 필요. 대체 샘플로 통과 처리 금지.
* 오너 결정 대기: 대상 폰 기종(현재 minSdk 29 가정), 50MB 크기 상한(임시), P2 열기 시간 15초(임시), P5 캐시 용량 합격선.
* 실제 PowerPoint 로 만든 pptx 샘플 없음(우리가 만든 샘플만 시험), ExcelJS 번들 안 패키지 66개 중 42개 버전 미확인, 안드로이드 구성요소 개별 라이선스 파일 대조 미확인.
* Liberation 글꼴 미번들: 글꼴이 없는 PDF 의 일부 글자가 기기 기본 글꼴로 보일 수 있음.
* 저장 PDF 크기가 한글 글꼴 통째 임베딩으로 커짐(서브셋은 글자 누락 때문에 금지한 결정).
* 큰 청크(pdfview 1.6MB, xlsxview 1.25MB, pptxview 1MB). 형식별로 분리돼 있으나 폰 실측 없음.
* 키스토어를 잃으면 같은 서명의 업데이트 APK 불가. 백업은 오너가 한다.
* 기록: 개발 서버는 편집 중 HMR 로 브라우저 점검을 끊을 수 있으니 실행 중에 파일을 고치지 않는다.

## 7. 관련 파일 위치
* 프로젝트: `C:\Users\GLORY\Documents\프로그램 제작\통합문서편집기\` (git 저장소 아님)
* 계획과 근거: plan.md(승인된 계획, 12절 변경 기록, 13절 검증 기록), research.md(결정표 1~40), progress.md, reports\stage*.md, review_opus.md(읽기 전용)
* 라이선스: THIRD_PARTY_NOTICES.md, src\assets\licenses\*, src\assets\fonts\OFL-NanumGothic.txt
* 산출물: dist\(웹 빌드), release\통합문서편집기.apk, android\app\build\outputs\apk\release\app-release.apk(같은 파일, ASCII 이름)
* 서명 키: `C:\Users\GLORY\Documents\프로그램 제작\_keys\docedit\` (docedit-release.jks, keystore.properties, 비밀번호_보관.txt). 내용을 읽거나 복사해 다른 곳에 쓰지 않는다.
* 실행 설정: `C:\Users\GLORY\Documents\프로그램 제작\.claude\launch.json` 의 doc-editor(개발, 5180), doc-editor-dist(빌드본 preview, 5181). photoalbum 항목은 다른 프로젝트 것이니 지우지 않는다.
* 참고만 하는 선행 안드로이드 프로젝트: `..\EV6AutoLock`(수정 금지).
* 도구: JDK 17 `C:\Program Files\Eclipse Adoptium\jdk-17.0.21.9-hotspot`, Android SDK `%LOCALAPPDATA%\Android\Sdk`(build-tools 34.0.0, 35.0.0, platform android-35, 에뮬레이터 없음), Node v26.

## 8. 다음에 수행해야 할 작업
1. 팀장이 7단계를 검증한다: apksigner verify 와 aapt 재실행, npm test, npm run build. APK 재빌드 절차는 아래.
2. 오너 실기기 확인(plan.md 7절 20건 더하기 APK 항목): 설치, 열기와 저장 4형식, 다른 앱에서 "연결 프로그램"과 "공유"로 열기, 다운로드 폴더 저장 위치, 홈 화면 설치 PWA 오프라인. 결과가 나쁘면 reports\stage7.md 의 위험 항목(CSP와 주입 스크립트, INTERNET 권한, Origin 검사)부터 점검.
3. 오너 결정 받기: 대상 폰 기종과 minSdk, 50MB 상한, P2 15초, P5 캐시 용량, Capacitor 7 이상 이전(JDK 21 설치 여부).
4. 3단계 HWPX/HWP: 한글 샘플이 오면 plan.md 3단계대로 진행(보기 후보 조사, 직접 XML 비교, 샘플 6개 고정). 인텐트 필터에 hwp, hwpx 추가는 그때 결정.
5. 실제 PowerPoint 샘플로 4단계 재시험, ExcelJS 번들 패키지 버전과 안드로이드 구성요소 라이선스 대조.
6. 모든 단계 후 최종 검토(Opus)는 미실시.

### APK 재빌드 절차
```
cd C:\Users\GLORY\Documents\프로그램 제작\통합문서편집기
npm run android:sync          # prepare:assets, vite build, cap sync android (dist 를 android 로 복사)
# PowerShell 에서 (환경 변수는 현재 창에서만 유효)
$env:JAVA_HOME="C:\Program Files\Eclipse Adoptium\jdk-17.0.21.9-hotspot"
$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"
cd android
.\gradlew.bat assembleRelease --no-daemon
copy app\build\outputs\apk\release\app-release.apk ..\release\통합문서편집기.apk
```
* android\local.properties 의 sdk.dir 는 역슬래시 두 개씩(`C:\\Users\\...`)이어야 한다(한 개면 빌드 실패, 겪은 오류).
* 한글 경로 때문에 gradle.properties 에 android.overridePathCheck=true 가 필요하다. 서명 정보는 `_keys\docedit\keystore.properties` 에서 읽고, 없으면 서명 없는 APK 가 나온다(설치 불가, 반드시 확인).
* 빌드 뒤 확인: `%LOCALAPPDATA%\Android\Sdk\build-tools\35.0.0\apksigner.bat verify --verbose 파일`, `aapt.exe dump badging 파일`(aapt 는 한글 파일 이름을 못 열므로 app-release.apk 로 한다).
* 빌드 후 Gradle 데몬이 남지 않게 --no-daemon 을 쓴다.
* 웹만 바꾼 경우에도 APK 에 반영하려면 android:sync 와 assembleRelease 를 다시 해야 한다.
* 버전은 android\app\build.gradle 의 versionCode, versionName.

## 추가 기록 (2026-12-09 업데이트 알림)
앱 버전은 package.json 한 곳(현재 1.1.0)이다. 웹은 서비스 워커 대기 배너, APK는 하루 1회 GitHub 릴리즈 조회로 새 버전을 알린다. 릴리즈 절차는 docs/RELEASE.md, 상세와 시험 결과는 reports/update_notice.md. APK는 npm run android:sync (APK_BUILD=1, CSP에 api.github.com 추가)로 웹을 빌드한 뒤 gradle assembleRelease 한다. 같은 키 서명 유지 필수.
