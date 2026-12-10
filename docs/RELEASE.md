# 릴리즈 절차 (모두문서 AllDoc)

저장소: https://github.com/GCODE77/alldoc  /  웹(Pages): https://gcode77.github.io/alldoc/
작성 2026-12-09. 앱 버전은 `package.json` 의 `version` 한 곳에서만 정한다. 웹(화면의 버전 표시), APK(versionName, versionCode) 모두 여기서 나온다.

## 0. 꼭 지킬 것
* **APK는 항상 같은 키로 서명한다.** 키는 `C:\Users\GLORY\Documents\프로그램 제작\_keys\docedit\` (docedit-release.jks, keystore.properties). 다른 키로 서명한 APK는 안드로이드가 기존 앱의 업데이트로 인정하지 않아 설치가 막히고, 사용자가 앱을 지우고 다시 깔아야 한다(저장된 데이터 손실). 키를 잃으면 업데이트 APK를 만들 수 없으니 키 폴더를 따로 백업해 둔다. 비밀번호를 문서, 채팅, 저장소에 쓰지 않는다.
* 태그 이름은 `v` + package.json 버전(예: `v1.2.0`)이다. 앱은 최신 릴리즈의 tag_name 을 `숫자.숫자.숫자` 로만 읽고 그 밖의 형식(`v1.2`, `v1.2.0-beta` 등)은 무시한다.
* 릴리즈에는 APK 자산이 반드시 있어야 하고 자산 이름은 `AllDoc-vX.Y.Z.apk` 이다(앱은 이 저장소 `releases/download/` 주소의 .apk 만 연다). 초안(draft)과 시험판(prerelease)은 앱이 무시한다(최신 릴리즈 조회에도 안 나온다).
* versionCode 는 `major*10000 + minor*100 + patch` 이므로 minor 와 patch 는 99 까지만 쓴다. versionCode 는 올라가기만 해야 한다.

## 1. 버전 올리기
1. package.json 의 `version` 을 새 값으로 바꾼다(예: 1.2.0 -> 1.3.0). (package-lock.json 의 최상위 version 도 같이 맞추면 좋다.)
2. `npm test` 로 시험을 통과시킨다.

## 2. 웹(Pages) 배포
* main 브랜치에 푸시하면 `.github/workflows/pages.yml` 이 `npm run build:pages` 로 빌드해 배포한다(BASE_PATH 는 워크플로의 빌드 스크립트 `scripts/pages.mjs` 에 있다. 저장소 이름이 바뀌면 거기와 이 문서를 고친다).
* 이미 사용 중인 사람은 다음에 앱을 열 때 서비스 워커가 새 버전을 받아 하단에 "새 버전이 있습니다 [지금 업데이트]" 배너가 뜬다. 문서를 열어 둔 상태에서는 "저장 후 업데이트" 가 나온다.

## 3. APK 빌드와 서명
PowerShell, 프로젝트 폴더 `C:\Users\GLORY\Documents\프로그램 제작\통합문서편집기`:
```
npm run android:sync
$env:JAVA_HOME="C:\Program Files\Eclipse Adoptium\jdk-17.0.21.9-hotspot"
$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"
cd android
.\gradlew.bat assembleRelease --no-daemon
cd ..
```
* `npm run android:sync` 는 APK 용 웹 빌드(`APK_BUILD=1`, CSP connect-src 에 api.github.com 포함)를 만들고 Capacitor 로 복사한다. 웹/Pages 빌드에는 api.github.com 이 들어가지 않는다. 그냥 `npm run build` 만 하고 APK를 만들면 업데이트 확인이 CSP 에 막힌다.
* 서명은 gradle 이 `_keys\docedit\keystore.properties` 를 읽어 자동으로 한다. 이 파일이 없으면 서명 없는 APK 가 나오므로 아래 검증에서 반드시 걸러낸다.

## 4. 검증
```
$BT="$env:LOCALAPPDATA\Android\Sdk\build-tools\35.0.0"
$env:JAVA_HOME="C:\Program Files\Eclipse Adoptium\jdk-17.0.21.9-hotspot"
& "$BT\apksigner.bat" verify --verbose --print-certs android\app\build\outputs\apk\release\app-release.apk
& "$BT\aapt.exe" dump badging android\app\build\outputs\apk\release\app-release.apk | Select-String "^package"
```
* `Verifies` 와 서명자 1명, 인증서 SHA-1 이 이전 릴리즈와 같은지(현재 98ecec31...48 시작) 확인한다. 다르면 배포하지 않는다.
* versionName 이 package.json 과 같고 versionCode 가 이전보다 큰지 확인한다.
* (aapt 는 한글 파일 이름을 못 열므로 ASCII 이름의 app-release.apk 로 한다.)

## 5. 자산 만들기와 릴리즈 올리기
```
copy android\app\build\outputs\apk\release\app-release.apk release\AllDoc-v1.2.0.apk
copy android\app\build\outputs\apk\release\app-release.apk release\모두문서.apk
git add -A
git commit -m "v1.2.0"
git tag v1.2.0
git push origin main --tags
gh release create v1.2.0 release\AllDoc-v1.2.0.apk --repo GCODE77/alldoc --title "모두문서 v1.2.0" --notes "변경 내용을 적는다"
```
* `--prerelease` 와 `--draft` 를 쓰지 않는다(앱이 무시함).
* 올린 뒤 확인: `curl -s https://api.github.com/repos/GCODE77/alldoc/releases/latest` 의 tag_name 이 새 버전이고 assets 에 AllDoc-v1.2.0.apk 가 있는지 본다.

## 6. 사용자 쪽 동작(참고)
* 안드로이드 앱은 시작 3초 뒤 하루 1회 위 API 를 조회한다(응답을 받으면 하루 동안 다시 묻지 않고, 오프라인이면 조용히 건너뛰고 다음 시작 때 다시 시도). 새 버전이면 "새 버전 vX.Y.Z 설치" 대화상자가 뜨고, 누르면 APK 주소를 시스템 브라우저로 열어 다운로드한다. 설치는 안드로이드가 처리하며 처음에는 "출처를 알 수 없는 앱 설치 허용" 확인이 나올 수 있다.
* 조회하는 내용은 버전 정보뿐이다(문서, 파일 이름, 기기 식별자 전송 없음). 라이선스 화면의 개인정보 안내에 같은 내용이 있다.

## 7. 되돌리기
* 잘못 올렸다면 릴리즈를 삭제하거나 prerelease 로 바꾸고, 올바른 새 버전(더 큰 번호)을 다시 낸다. 번호를 내려서 다시 내는 것은 안 된다(versionCode 가 낮으면 설치가 거부된다).

## 8. PC 앱(Windows 설치 파일) 빌드와 릴리즈 (18단계)
APK 와 같은 릴리즈에 설치 파일 자산 하나를 더 붙인다. 코드 서명이 없다.
1. 버전은 1번과 같이 package.json 한 곳에서 정한다(설치 파일 이름이 여기서 나온다).
2. 빌드(프로젝트 폴더, PowerShell): `npm run desktop:build`
   * 내부 동작: `DESKTOP_BUILD=1` 웹 빌드(CSP connect-src 에 api.github.com 포함, 출력 `dist-desktop/`) -> electron-builder(설정 `desktop/electron-builder.json`).
   * 결과: `release\desktop\AllDoc-Setup-X.Y.Z.exe`(약 130MB, NSIS, 사용자별 설치, 설치 폴더 선택 가능)와 `release\desktop\win-unpacked\AllDoc.exe`(설치 없이 실행해 시험할 수 있는 폴더).
   * 처음 빌드할 때 Electron 과 NSIS 도구를 내려받는다(인터넷 필요). 개발 중 실행은 `npm run desktop:dev`(웹 빌드 후 Electron 창, 파일 경로를 뒤에 붙이면 그 파일을 연다).
3. 시험: win-unpacked\AllDoc.exe 를 실행해 창이 뜨는지, 파일을 열고(`AllDoc.exe 파일경로`) 저장 시 "다른 이름으로 저장" 창이 뜨는지 본다. 설치 시험은 설치 파일을 실행해 설치, 파일 연결(.hwp 등 더블클릭), 제거까지 확인한다.
4. 릴리즈에 붙이기(5번의 APK 릴리즈 명령과 같은 태그): 
   ```
   gh release upload v1.2.0 release\desktop\AllDoc-Setup-1.2.0.exe --repo GCODE77/alldoc
   ```
   (새 릴리즈를 만들 때는 `gh release create` 명령 끝에 exe 경로를 하나 더 적어도 된다.) 자산 이름은 반드시 `AllDoc-Setup-X.Y.Z.exe`(숫자는 태그와 같게)여야 PC 앱의 업데이트 알림이 인식한다. 다른 이름이면 알림이 뜨지 않는다.
5. 서명 없음 안내: 서명하지 않은 설치 파일은 Windows SmartScreen 이 "Windows의 PC 보호" 화면을 띄운다. 사용자는 "추가 정보" -> "실행"을 눌러 진행한다(릴리즈 설명에도 적어 둔다). 서명 인증서를 사야 사라지며, 지금은 사지 않았다. 일부 백신이 서명 없는 Electron 설치 파일을 오탐할 수 있다.
6. PC 앱의 업데이트 동작: 시작 3초 뒤 하루 1회 위 릴리즈 API 를 조회하고, 새 버전이면 대화상자를 띄워 `AllDoc-Setup-X.Y.Z.exe` 주소를 시스템 브라우저로 연다(자동 설치 아님). 사용자는 내려받은 파일을 실행해 기존 앱 위에 설치한다(설정, 문서 유지). 조회하는 내용은 버전 정보뿐이다.
7. 앱 버전과 APK 버전은 항상 같은 번호를 쓴다. APK 만 올리고 exe 를 올리지 않으면 PC 앱 사용자에게는 알림이 뜨지 않는다(자산이 없으면 제안하지 않음).
