# 7단계 안드로이드 APK 보고 (2026-12-09)

산출물: `통합문서편집기\release\통합문서편집기.apk` (10,460,641 B, release 서명, 앱 ID kr.docedit.app, 버전 1.0, 앱 이름 "통합 문서 편집기")

## 확인 결과

| 항목 | 결과 | 근거 |
|---|---|---|
| release 빌드 | 성공 | gradlew assembleRelease (JDK 17.0.21, Gradle 8.10.2, AGP 8.7.3, compileSdk 35, targetSdk 34, minSdk 29). 한글 경로에서 그대로 빌드됨 |
| 서명 검증 | 통과 | apksigner verify: Verifies, v2 서명 true, 서명자 1명(CN=Docedit), RSA 2048. v1, v3 는 false(minSdk 29 라 v2만으로 설치됨) |
| 패키지, 권한(aapt) | 확인 | package kr.docedit.app, versionCode 1, sdkVersion 29, targetSdkVersion 34, 권한은 INTERNET 과 앱 전용 내부 권한(DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION) 2개뿐. 저장소 읽기 쓰기 권한 없음 |
| 연결 프로그램(보기)와 공유(보내기) 인텐트 | 매니페스트 확인 | VIEW(content 주소)와 SEND, 형식 pdf, xlsx, pptx, text/plain (aapt xmltree) |
| 앱 내용 | 확인 | APK 안 assets/public 에 최신 웹 빌드(index, CSP 포함, Capacitor 고지 포함)와 DocBridgePlugin 클래스(classes.dex) 포함 |
| 웹 쪽 회귀 | 통과 | npm test 140/140, 빌드, dist preview 에서 4형식 열기 저장 4/4, CSP 위반 0 |
| 에뮬레이터, 실기기 설치와 실행 | 미확인 | 이 PC에 에뮬레이터가 없고(Android SDK에 emulator 폴더 없음) adb 에 연결된 기기가 없다. 설치, 실행, 공유로 열기, 다운로드 폴더 저장은 실행해 보지 못했다 |

## 방식 결정과 근거
* Capacitor 6.2.4 선택. 근거: 각 메이저의 @capacitor/android 소스를 직접 열어 확인. 6.2.4는 Java 17(sourceCompatibility VERSION_17), 7.6.11과 8.6.3은 Java 21이 필요(VERSION_21)하다. 이 PC는 JDK 17만 있어 새 JDK 설치 없이 되는 6을 택했다. 6은 최신 메이저가 아니라 유지 보수 단계로 보인다(보안 수정 지원 기간은 미확인). 7이나 8로 올리려면 JDK 21 설치가 필요하므로 오너 결정 사항이다.
* 빌드 구성: Gradle 8.10.2(이 PC에 이미 받아 둔 배포본), AGP 8.7.3(선행 프로젝트와 같은 버전), 한글 경로 때문에 android.overridePathCheck=true. 처음 실패한 원인은 local.properties 의 sdk.dir 에 역슬래시가 하나씩 들어간 것이었다(속성 파일에서 \는 이스케이프, 선행 프로젝트처럼 \\ 로 써야 함).
* minSdk 29(안드로이드 10) 이상: 다운로드 폴더 저장을 저장소 권한 없이 MediaStore 로 하기 위해서다. 안드로이드 9 이하 기기에는 설치할 수 없다. 대상 폰 기종이 오너 결정 전이라 갤럭시 최신 기종 기준으로 정했다(미확정).
* targetSdk 34: 35는 안드로이드 15에서 화면 전체 확장 표시가 강제되어 Capacitor 6 화면이 가려질 수 있어 피했다(실기 미확인).
* 파일 받기: DocBridgePlugin(네이티브)이 VIEW, SEND 인텐트의 content 주소를 앱 캐시로 복사(50MB 초과면 중단, 파일 이름에서 경로 문자 제거, file 주소 거절)하고 웹이 https://localhost/_capacitor_file_ 로 읽어 기존 openFile 경로로 연다. 열린 뒤 캐시 복사본 삭제, 앱 시작 때 남은 것 정리. 웹 share-target 규칙(서비스 워커 Origin 검사)과는 완전히 별개 경로이며, 앱에서는 서비스 워커를 등록하지 않는다.
* 파일 저장: 웹 화면이 512KB 조각으로 넘기면 네이티브가 다운로드 폴더에 같은 이름이 있으면 번호를 붙여 쓴다. 저장 후 알림 줄에 저장된 이름과 공유 버튼(안드로이드 공유 시트)을 표시한다. 브라우저와 PWA 에서는 기존 다운로드 방식 그대로.
* INTERNET 권한 유지: Capacitor 의 내부 주소(https://localhost)가 권한 없이 동작하는지 실기 없이 확인할 수 없어 템플릿 그대로 두었다. 외부 요청은 웹 CSP(connect-src 'self')가 막는다. 권한을 빼는 것은 실기 확인 후 후보(미확인).
* CSP와 Capacitor 주입 스크립트: Capacitor 는 html 의 head 시작 바로 뒤에 인라인 스크립트를 주입한다(JSInjector 소스 확인). 우리 CSP 메타 태그는 그 뒤에 있어 메타 CSP 가 이전 스크립트에는 적용되지 않는 규칙에 의존한다. 이 동작은 규격 지식에 기대며 안드로이드 WebView에서는 실행해 확인하지 못했다(미확인). 만약 막히면 앱 화면은 뜨나 네이티브 연결(공유로 열기, 저장)이 동작하지 않는다.
* 서명: 새 키스토어를 프로젝트 밖 C:\Users\GLORY\Documents\프로그램 제작\_keys\docedit 에 만들었다(docedit-release.jks, keystore.properties, 비밀번호_보관.txt). 비밀번호는 그 폴더 텍스트 파일에만 있고 이 보고와 채팅과 저장소 파일에는 없다. gradle 은 그 폴더의 keystore.properties 를 읽는다(환경 변수 DOCEDIT_KEYSTORE_PROPS 로 경로 변경 가능). .gitignore 에 _keys, *.jks, keystore.properties 추가.
* 아이콘과 시작 화면: 직접 생성(scripts/make_android_assets.mjs), Capacitor 기본 로고 제거.
* 라이선스: Capacitor(MIT), 안드로이드 구성요소(AndroidX, Apache Cordova Android, Kotlin, kotlinx-coroutines 등 Apache-2.0)를 THIRD_PARTY_NOTICES.md 와 앱 라이선스 화면에 추가. 안드로이드 구성요소는 배포자 공개 라이선스 기준이며 개별 배포본 라이선스 파일 대조는 하지 않았다(미확인).

## 시험 중 발견한 문제
* 빌드 실패 1: 한글 경로에서 AGP 경로 검사 실패 -> overridePathCheck 로 해결.
* 빌드 실패 2: local.properties 의 sdk.dir 이스케이프 오류(위 참고) -> 선행 프로젝트 형식으로 교정.
* 서명 설정에서 상위 폴더가 없는 경로(subst 드라이브)에서 널 오류 -> 널 안전 처리.
* 임시로 만든 subst 드라이브(X:, Y:)와 Gradle 데몬 프로세스는 모두 정리했다.

## 미해결, 미확인
* 실기기나 에뮬레이터에서 설치, 실행, 첫 화면, 열기, 저장, 공유로 열기(VIEW와 SEND), 다운로드 폴더 저장 확인은 전부 미확인이다(오너 수동 확인, plan.md 7절).
* Capacitor 주입 스크립트와 CSP 상호작용, INTERNET 권한 제거 가능 여부, targetSdk 34 화면 표시는 실기 확인 필요.
* application/octet-stream 으로 오는 파일(일부 파일 관리자가 xlsx, pptx 를 이 형식으로 넘김)은 연결 프로그램 목록에 안 뜰 수 있다. 확장자 경로 패턴 필터 추가는 미적용(범위 확장 방지).
* hwp, hwpx 는 3단계 보류로 인텐트 대상에 없다.
* 설치 파일은 v2 서명만 있어 안드로이드 7.0 이상에서 설치되나 minSdk 29 라 문제 없음. 구글 플레이 프로텍트 경고 가능성은 선행 프로젝트(다가키)처럼 오너가 신청 절차를 따로 해야 하며 미확인.
* 키스토어 백업은 오너 몫이다. 잃으면 같은 서명의 업데이트 APK를 못 만든다.

## 변경 파일(통합문서편집기 폴더 기준)
capacitor.config.json, android\(Capacitor 생성 프로젝트와 수정: app\build.gradle, build.gradle, variables.gradle, gradle.properties, gradle\wrapper, AndroidManifest.xml, MainActivity.java, DocBridgePlugin.java, 아이콘과 시작 화면), src\common\native.js, src\main.js, scripts\make_android_assets.mjs, src\assets\licenses\capacitor.LICENSE와 android-libs.LICENSE, src\common\licenses\index.js, THIRD_PARTY_NOTICES.md, package.json, .gitignore, release\통합문서편집기.apk, HANDOFF.md, progress.md, plan.md 12절, research.md 결정 38~40. 키스토어는 프로젝트 밖 _keys\docedit.
