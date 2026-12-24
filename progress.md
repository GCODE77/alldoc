# progress.md

| 항목 | 내용 |
|---|---|
| 현재 상태 | 업데이트 알림(웹 배너, APK 새 버전 안내) 구현 완료, 버전 1.1.0, 팀장 확인 대기 (2026-12-09). 박말순 UX 점검 결과 반영 대기. 3단계 HWPX/HWP 는 한글 샘플 미확보로 보류 |
| 담당 | 김순자(sonnet): 7단계 완료 / 최종 검토(opus): 미실시 |
| 작업 수치 | 7단계: release APK 10,460,641 B 생성, apksigner verify 통과(v2, 서명자 1), aapt 패키지 kr.docedit.app 권한 2개(INTERNET 포함), VIEW와 SEND 필터 확인, npm test 140/140, dist 4형식 열기 저장 4/4. 에뮬레이터와 실기기 실행 미확인 |
| 열린 문제 | 1) APK 실기 설치 실행과 공유로 열기 다운로드 저장 미확인(에뮬레이터, 기기 없음), Capacitor 주입 스크립트와 CSP 상호작용 미확인 2) 오너 결정 대기: 대상 폰 기종과 minSdk, 50MB 상한, P2, P5, Capacitor 7 이상 이전(JDK 21) 3) 3단계 한글 샘플 대기 4) 안드로이드 공유 시트 POST Origin 유무 미확인 5) 키스토어 백업은 오너 |
| 다음 작업 | 팀장 검증(apksigner, aapt, npm test, build) 후 지시 대기. 이어받는 세션은 HANDOFF.md 부터 읽는다 |

## 기록
- 2026-12-09 plan.md 오너 승인.
- 2026-12-09 0단계 구현: Vite 뼈대, 파일 열기(파일 선택기, 드래그 앤 드롭), 형식 판별(확장자와 시그니처, zip 항목), TXT 보기 편집 저장, 오류 화면, 저장 공통 모듈, 나눔고딕 번들, 라이선스 화면과 THIRD_PARTY_NOTICES.md 초안, 샘플 16개(txt 6, mismatch 5, detect_ok 5, 생성 스크립트는 별도), 시험 37건. 시험 중 U1 측정이 CSS에 가려졌던 문제를 발견해 수정(reports/stage0.md 2절).
- 2026-12-09 팀장 재검증: npm test 37/37, 빌드 성공, 360x800 가로폭 360(넘침 0), 44px 미만 0건(첫 화면). 자체 검증이며 독립 검증 아님. 0단계 통과 판정.
- 2026-12-09 .claude/launch.json 에 doc-editor 항목 추가(기존 photoalbum 항목 유지).
- 2026-12-09 팀장 재검증(1단계): npm test 48/48, 빌드 성공, runStage1 재실행 편집 저장 재열기 5/5(실패 항목 0), U1~U4 위반 0, U5 스크롤 0. 렌더링 기준 정정은 기존 기준(캔버스 나눔고딕)이 잘못된 비교 대상이었고 서브셋 불량(0.54)을 여전히 잡으므로 기준 완화가 아니라고 판단해 수용. 자체 검증이며 독립 검증 아님. 1단계 통과 판정.
- 2026-12-09 1단계 PDF 구현: 저장 방식 스파이크(pdf.js는 보기만, 저장은 pdf-lib), PDF 뷰어와 편집 도구 4종과 삭제, 손가락 서명판, 샘플 6개와 생성 스크립트, 시험 11건과 브라우저 점검 페이지, 라이선스 화면과 THIRD_PARTY_NOTICES 갱신. 시험 중 pdf-lib 글꼴 서브셋이 글자 모양을 빠뜨리는 결함을 발견해 전체 임베딩으로 수정(reports/stage1.md 5절).
- 2026-12-09 2단계 엑셀 엔진 스파이크: fast-formula-parser 16/20(MIN, MAX, COUNTA, MATCH 미구현), hot-formula-parser 14/20, xlsx-calc 15/20, @sheetxl/formulas 파서 없음. 규칙에 따라 구현 중단, 오너 결정 대기(reports\stage2_engine.md). 개발 서버 중지함.
- 2026-12-09 오너 결정: 엔진은 fast-formula-parser에 MIN, MAX, COUNTA, MATCH 직접 구현(기준 완화 없음). 승인 없이 최종 단계까지 진행, 단계가 끝나면 팀장 검증을 기다리지 않고 보고만 남기고 멈춤(plan.md 12절 기록).
- 2026-12-09 2단계 엑셀 구현 완료: 고정 20개 20/20, 연쇄 3/3, 순환 3/3, 목록 밖 5/5, 샘플 6종 열기 6/6, 편집 저장 재열기 6/6, 5MB 열기 897ms, U1 U2 U3 위반 0, 오류 화면 4/4, 콘솔 오류 0, npm test 121/121. 방식: ExcelJS(서식 보존 15/16)와 fast-formula-parser. 개발 서버 중지. 근거 reports/stage2.md, reports/stage2_engine.md. 열린 문제: 실제 폰 측정과 손가락 조작 미확인, ExcelJS 번들 패키지 42개의 정확한 버전 미확인, 차트 저장 시 손실(안내문 표시).
- 2026-12-09 팀장 재검증(2단계): npm test 121/121, 빌드 성공. 자체 검증. 2단계 통과. 3단계는 한글 샘플 미확보로 보류, 4단계 PPT 착수(오너 일괄 진행 지시).
- 2026-12-09 3단계 HWPX/HWP: 한글 샘플 미확보로 보류 유지(팀장 지시, 대체 샘플 통과 금지).
- 2026-12-09 4단계 PPT 구현 완료: 샘플 5종 열기 5/5, 수정 저장 재열기 5/5, 슬라이드 수 이미지 수 보존 5/5, 슬라이드 이동 5/5, U1 U2 U3 위반 0(요소 162개), 깨진 파일 오류 화면 4/4, 콘솔 오류 0, npm test 140/140. 방식: PptxViewJS(MIT, 저장소 직접 확인) + slide XML 직접 수정. 개발 서버 중지. 근거 reports/stage4.md. 열린 문제: 실제 PowerPoint 제작 파일 미시험, 폰 측정 미확인, 렌더링 캡처 팀장 확인 대기.
- 2026-12-09 팀장 재검증(4단계): npm test 140/140, 빌드 성공, runStage4 재실행 편집 저장 재열기 불일치 0, U1~U3 위반 0, 렌더 캡처 확인(알아볼 수 있음). 자체 검증. 4단계 통과. 5단계 착수.
- 2026-12-09 5단계 PWA 구현 완료: manifest, 서비스 워커(전량 미리 캐시 204개), pdf.js 글꼴 자산 번들과 라이선스 결정, 공유로 열기 시험. 오프라인 4형식 4/4, 외부 요청 0건. 시험 중 Vary 일치 결함 발견 후 수정 재시험. reports/stage5.md.
- 2026-12-09 팀장 재검증(5단계): npm test 140/140, 빌드 성공, dist에 sw.js·manifest 존재. 자체 검증. 5단계 통과. 6단계 독립 통합 검증 착수(박말순, opus).
- 2026-12-09 6단계 지적 수정: share-target 출처 검사(서비스 워커에서 Sec-Fetch-Site 가 안 보여 Origin과 referrer 로 대체, cross-site 403 실측), 50MB와 1개 제한, 만료 공유 항목 정리, 형광펜 수평 끌기 최소 높이, PPT 확인 첫 클릭 원인 미확인(재현 안 됨, 방어 수정만), CSP 메타(dist). 재확인 4형식 4/4, npm test 140/140. reports/stage6_fix.md.
- 2026-12-09 팀장 재검증(6단계 수정): npm test 140/140, 빌드 성공. 6단계 통과(독립 검증: 박말순 opus, 치명 0 중요 1 해결). 7단계 APK 착수(오너 일괄 진행 지시). 빌드 환경: JDK 17, Android SDK %LOCALAPPDATA%\Android\Sdk 존재.
- 2026-12-09 7단계 APK 구현 완료: Capacitor 6.2.4, DocBridge 플러그인, release 서명(키는 프로젝트 밖 _keys\docedit), 연결 프로그램과 공유 인텐트, 라이선스 고지 추가, release\통합문서편집기.apk. 실기 실행 미확인. reports\stage7.md, HANDOFF.md.
- 2026-12-09 오너 지시 3건: 앱 이름 모두문서(AllDoc), 아이콘(src/assets/icon/alldoc.svg 에서 scripts/make_icons.mjs 로 PWA와 안드로이드 생성, reports/icon_preview.png), GitHub Pages 하위 경로 빌드(BASE_PATH, OUT_DIR, .github/workflows/pages.yml). 하위 경로 preview 온라인과 오프라인 4형식 4/4, APK 재서명 release\모두문서.apk(verify 통과), npm test 140/140. 커밋과 푸시는 하지 않음. reports/rename_icon_pages.md.
- 2026-12-09 배포: GitHub 공개 저장소 GCODE77/unified-doc-editor, Pages https://gcode77.github.io/unified-doc-editor/ (접속 200, 첫 화면 확인), 릴리즈 v1.0.0에 AllDoc-v1.0.apk(apksigner verify 통과). 실기기 미확인.
- 2026-12-09 저장소 이름 alldoc으로 변경. 새 주소 https://github.com/GCODE77/alldoc , Pages https://gcode77.github.io/alldoc/ (옛 기록의 unified-doc-editor 는 변경 전 이름).
- 2026-12-09 업데이트 알림: 웹 서비스 워커 대기 배너(문서 열림 시 저장 후 업데이트), APK 하루 1회 GitHub 릴리즈 조회와 설치 안내, 버전 package.json 1.1.0 한 곳(versionCode 10100), CSP api.github.com 은 APK 빌드만, 개인정보 안내, docs/RELEASE.md. npm test 147/147, 가짜 높은 버전 불량 시험 통과, APK 재서명 release\모두문서.apk(같은 키, verify 통과). 커밋과 푸시 안 함. reports/update_notice.md.

- 2026-12-09 UX 점검 지적 반영(reports/ux_fix.md): 변경 추적과 확인창, 저장 토스트, 한글 준비 중 문구, 저장 주 버튼, PDF 한 줄 도구 막대, 배너 재판단, 첫 화면 개편. 360x800 측정 위반 0, npm test 147/147, APK 재서명 완료. 커밋 안 함.
- 2026-12-10 v1.1.0 배포: 업데이트 알림 + UX 개선. npm test 147/147, apksigner 통과(versionCode 10100), Pages 배포 성공, 릴리즈 v1.1.0 latest(AllDoc-v1.1.0.apk). 실기기 미확인.
- 2026-12-10 3단계 한글(reports/stage3.md): 샘플 HWP 1/3, HWPX 1/3로 구현과 시험(rhwp 채택 잠정, wasm 29MB는 처음 열 때 캐시, APK 21.5MB). 판정은 샘플 부족으로 최종 통과 보류. 개인 샘플은 samples_private 에만 있음. npm test 152/152, 360x800 측정 위반 0. 커밋 안 함.
- 2026-12-10 3단계 후속: 저장 HWPX 의 rhwp 추가 zip 항목 제거(원본과 항목 구성 같음), 처음 한 번 인터넷 필요 안내, 버전 1.2.0(versionCode 10200)으로 APK 재빌드와 서명(release\모두문서.apk). npm test 154/154. 커밋 안 함, 3단계 최종 통과는 보류.
- 2026-12-10 v1.2.0 배포: 한글(HWP 보기, HWPX 편집 저장, 시험 중). npm test 154/154, apksigner 통과(versionCode 10200), 커밋 대상 개인정보 0, Pages 배포 성공, 릴리즈 latest v1.2.0. 3단계 최종 판정은 샘플 HWP 1/3, HWPX 1/3로 보류.
- 2026-12-10 이음 참고 1차(reports/ieum_phase1.md, v1.3.0): 한컴 고지문 3곳, zip 폭탄 방지 관문(자체 작성, 폭탄 3종 거절), PDF 쪽 관리(병합, 분할, 추출, 회전, 삭제, 순서). npm test 169/169, 360x800 측정 위반 0, APK 재서명(versionCode 10300). 커밋 안 함.
- 2026-12-10 2차 묶음 워드 docx(reports/ieum_phase2.md, v1.4.0): 보기 mammoth 채택(docx-preview 비교), document.xml 글자 직접 수정과 저장(서식 혼합 문단 조각 보존, 표 칸 포함), detect와 zip 관문과 공유 받기와 인텐트 필터와 첫 화면 아이콘 추가. npm test 182/182, 360x800 측정 위반 0, APK 재서명(versionCode 10400). 커밋 안 함.
- 2026-12-10 3차 묶음 한글(reports/ieum_phase3.md, v1.5.0): HWPX 표 칸 글자 수정과 굵게, 기울임, 한글 흐름 보기(rhwp HTML + 공용 sanitize 이동), HWP 저장은 확인만(미구현, 한컴 열림 미확인). 재열기 대조 칸 107/107, 바뀐 칸 1개. npm test 186/186, 360x800 측정 위반 0, APK 재서명(versionCode 10500). 커밋 전.

## 2026-12-10 v1.6.0
* plan_v2.md 승인(오너 사전 위임, 반박 검토 25건 반영). 0단계(라이선스 검사기, svgsafe)와 8단계(탭) 완료 [Sonnet · high], 리드 재검증: npm test 208/208, 5개 형식 동시 탭 열기·전환 확인, APK 서명 SHA-1 동일.
* 라이선스 예외 7건(pako MIT AND Zlib, big-integer Unlicense, argparse/graceful-fs/path-scurry 도구 전용, chainsaw MIT/X11, buffers 라이선스 표기 없음) 리드 수용. buffers는 출처 확인 필요(열린 문제).
* v1.5.1 결함: package.json BOM 때문에 웹 빌드 실패, Pages 배포 실패, APK에 아이콘 미포함. v1.6.0에서 해결.
* 다음: 9단계 마크다운·HTML.

## 2026-12-10 v1.7.0
* 9단계 마크다운·HTML 완료 [Sonnet · medium]. 리드 재검증: npm test 224/224, 악성 HTML 미리보기에서 스크립트 실행 0, 외부 요청 0, 서명 동일. 남은 점: e2e 자동화 미구축, 실기기 WebView 미확인.
* 다음: 10단계 EPUB.

## 2026-12-10 v1.8.0
* 10단계 EPUB 완료 [Sonnet · high]. 리드 재검증: npm test 250/250, EPUB2·EPUB3 샘플 탭으로 열기 확인, 서명 동일. 남은 점: 실제 시중 EPUB·폰 미확인.
* 다음: 11단계 마인드맵.

## 2026-12-10 v1.9.0
* 11단계 마인드맵(xmind/mm/opml) 완료 [Sonnet · high]. 리드 재검증: npm test 290/290, mm·xmind 탭 열기와 그림 확인, 서명 동일. 남은 점: 실제 XMind/FreeMind 파일·폰 미확인, 가지 끌어 옮기기 없음.
* 다음: 12단계 다이어그램.

## 2026-12-10 v1.10.0
* 12단계 다이어그램(drawio, Mermaid 11.13.0 고정) 완료 [Sonnet · high]. 리드 재검증: npm test 316/316, drawio·Mermaid 탭 화면 확인, 서명 동일. 라이선스 예외 추가 khroma(MIT 파일 있음), robust-predicates(Unlicense) 리드 수용.
* 다음: 13단계 화이트보드.

## 2026-12-10 v1.11.0
* 13단계 화이트보드(.excalidraw) 완료 [Sonnet · high]. 리드 재검증: npm test 346/346, 화면 확인, 서명 동일. 남은 점: 실제 Excalidraw 파일·폰 터치 미확인, 손가락 두 개 확대 없음.
* 다음: 15단계 PDF→HWPX 변환.

## 2026-12-10 v1.12.0
* 15단계 PDF→HWPX 변환 완료 [Sonnet · high]. 리드 재검증: npm test 353/353, en_text.pdf 변환 후 새 탭에서 한글 보기 확인, 서명 동일. 남은 점: 한컴 한글 호환 미확인, 그림·표 미변환.
* 다음: 16단계 AI 편집 창.

## 2026-12-10 v1.13.0
* 16단계 AI 도우미(사용자 키, 기본 꺼짐, 전송 전 확인) 완료 [Sonnet · high]. 리드 재검증: npm test 364/364, AI 코드 콘솔 출력 0, CSP connect-src 에 api.anthropic.com 만 추가, 서명 동일. 남은 점: 실제 키로 성공 응답 미확인, 워드·한글 탭 미지원.
* 다음: 17단계 새로 만들기, 19단계 영어 화면.

## 2026-12-10 v1.14.0
* 17단계 새로 만들기(8종 서식), 19단계 영어 화면 완료 [Sonnet · high]. 리드 재검증 중 발견·수정: 위쪽 버튼 아이콘 사라짐(번역 후 다시 붙이기), 첫 화면 긴 설명을 형식 카드 11개로 개편. npm test 380/380, 한국어·영어 첫 화면 확인, 서명 동일.
* 다음: 18단계 PC 설치 파일.

## 2026-12-10 PC 앱(18단계) 코드 완료, 설치 파일 배포 보류
* Electron 45.7.0 + electron-builder 26.18.0 [Sonnet · high]. 리드 재검증: npm test 381/381, 아이콘 파일 변화 없음, 설치 파일(127MiB)은 저장소 제외 확인.
* 열린 문제(오너 결정): 설치 파일에 들어가는 Chromium 은 FFmpeg 등 LGPL 구성요소를 포함해 라이선스 정책(MIT/Apache/BSD/ISC) 밖. 승인 전 exe 배포 안 함.
* 실제 설치·파일 연결·제거는 미확인.

- 2026-12-10: LGPL 예외 승인됨 → v1.14.0 릴리스에 PC 설치 파일 첨부.

## 2026-12-10 20~22단계 UI 개편(앱 셸, 홈, 리본, drawio 편집기) [Sonnet · default]
* 탭 막대/사이드바/홈/IndexedDB 보관함(500MB), 빠른 막대+리본(계약 선택 확장), xlsx 이름 상자·시트 탭·확대, AI 패널 도킹, drawio 편집기(팔레트·서식 패널·페이지 탭·실행취소). npm test 409/409, i18n ko/en 746 일치, 섀도 없음.
* 못한 것/한계: reports/stage20_shell.md, reports/stage21_ribbon.md 참고. 커밋/태그/버전 변경 없음.

## 2026-12-10 22단계 PDF 도구 + md/html 형식 아이콘 [Sonnet · default]
* 홈 "PDF 도구" 화면(병합·분할·추출·회전·역순·쪽 삭제·빈 쪽·그림->PDF, 입력 합계 200MB, 암호 PDF 거절, 결과 보관함 저장), PDF 리본(형광펜 3색·밑줄·메모·쪽 썸네일 회전/삭제/추출), md/html 공개 로고 아이콘(Markdown mark CC0, HTML5 Logo CC BY 3.0 표기 추가). 새 의존성 없음.
* npm test 422/422, npm run build 통과, check:licenses 통과, i18n ko/en 840 일치, 섀도 없음. 자세한 내용·한계: reports/stage22_pdftools.md. 커밋/태그/버전 변경 없음.

## 2026-12-10 23~24단계 내보내기·인쇄, 자동 저장·복구 [Sonnet · default]
* 리본 "파일 > 내보내기": 인쇄/PDF/PNG/SVG/HTML/마크다운/CSV(종류별로 되는 것만), 변환 시험, 자동 저장 30초(기본 켜짐)+복구 안내+xlsx 시트/셀 복원+Ctrl+Shift+P 빠른 전환. 새 의존성 없음.
* 자세한 내용·한계: reports/stage23_export.md, reports/stage24_autosave.md. 커밋/태그/버전 변경 없음.

## 2026-12-10 25단계 엑셀/CSV 편집기를 Univer 로 교체 [Sonnet · default]
* Univer 0.25.1(Apache-2.0, 개별 preset 10개)로 엑셀 보기를 교체: 한국어 클래식 리본, 수식줄, 시트 탭, 확대, 필터/정렬/조건부 서식/유효성/찾기 바꾸기/메모/하이퍼링크. csv/tsv 도 같은 편집기로 열고 같은 형식으로 저장. xlsx 변환(값, 수식, 서식, 병합, 크기, 틀 고정, 여러 시트, 링크, 메모, 유효성, 조건부 서식, 필터, 이름 정의), 사라지는 내용은 저장 전 경고, 지연 청크(서비스 워커 미리 캐시 제외), 이음오피스 create-univer 를 옮긴 파일 1개와 라이선스 고지.
* npm test 485/485, npm run build 통과, check:licenses 통과, i18n ko/en 908 일치. 자세한 내용·한계: reports/stage25_sheets.md. 커밋/태그/버전 변경 없음.

## 2026-12-10 26단계 워드(.docx) 편집기 + 전체 리본 [Sonnet · default]
* 새 편집기(src/docx/: pkg, read, write, fmt, styles, numbering, tableops, dom, editor, commands, ribbonspec, docxview): 쪽/웹 보기, 눈금자, 확대, 글꼴·크기·굵게 등 글자 서식, 문단(정렬·목록·들여쓰기·줄 간격·음영·스타일), 표(삽입·행/열·병합·테두리·배경), 그림·링크·쪽 나누기·가로줄·특수문자, 머리글/바닥글, 쪽 설정, 글자 수, 메모 보기, 찾기/바꾸기. 읽을 수 없는 구조는 옛 뷰어(docxlegacy.js)로 연다.
* 저장: 바뀌지 않은 블록은 원문 XML 그대로(서명 비교), 바뀐 문단/표만 원래 rPr/pPr 에서 바뀐 속성만 고쳐 다시 만든다. 편집 없이 저장하면 샘플 5개 모두 document.xml 이 글자 그대로 같다.
* 리본 계약 확장(select/color/menu/grid, 줄 그룹, 상황별 표 도구 탭, sync, slimRibbon). 셸: 문서 탭이면 사이드바 자동 접기, Univer 표는 빠른 막대만(내보내기 메뉴).
* 새 의존성 없음. 이음오피스에서 옮긴 작은 파일 4개(NOTICE 고지). docxview 청크 122KB(gzip 43KB), 서비스 워커 미리 캐시에서 제외(지연 전용).
* npm test 511/511, build 통과, check:licenses 통과, i18n ko/en 1082 일치. 자세한 내용·한계: reports/stage26_docs.md. 커밋/태그/버전 변경 없음.

## 2026-12-11 27단계 파워포인트(.pptx) 편집기 + 한글(.hwpx) 편집 리본 [Sonnet · default]
* PPT 새 편집기(src/pptx/: deck, dml, text, shapes, render, slidesize, editor, show, ribbonspec, pptxedit): 왼쪽 썸네일(추가/복제/삭제/끌어서 순서/숨기기), 실제 배치 그리기(글, 도형, 그림, 표, 슬라이드 마스터 상속), 개체 선택/이동/크기/회전/맞춤선, 제자리 글 편집, 홈/삽입/디자인/슬라이드 쇼(F5, Shift+F5)/보기 리본, 발표자 메모, 슬라이드 크기 16:9/4:3/A4/A3, 배경.
* 저장은 xmlmini 로 바뀐 부분만 다시 쓴다: 편집 없이 저장하면 샘플 5개 모든 부품이 바이트 그대로 같다. 저장 뒤 다시 읽어 슬라이드 수 확인, 애니메이션이 걸린 개체를 지우면 저장 전 경고. 이전 pptxview.js 는 읽을 수 없는 구조의 대체 화면으로 남겼다.
* 한글(.hwpx): 기존 목록 편집에 리본 6탭(편집, 서식, 입력, 표, 쪽, 보기) 추가. 글꼴/크기/굵게/기울임/밑줄/색, 정렬/줄 간격/들여쓰기, 찾기·바꾸기(본문+표 칸), 표 삽입/행·열/칸 합치기·나누기, 그림, 쪽 나누기, 쪽 번호, 용지/방향/여백, 확대/축소, 글자 수 줄, 실행취소(rhwp 스냅숏). 서식은 고른 문단 전체에 적용. HWP(구형)는 보기 탭만, 저장 없음 그대로. HWPX 저장은 다시 읽어 구역/쪽 수 확인 뒤에만 내보낸다.
* 새 의존성 없음. 이음오피스에서 옮긴 파일 1개 추가(slidesize.js, NOTICE/라이선스 화면 반영). pptxedit 청크 114KB(gzip 41KB, 서비스 워커 미리 캐시 제외), hwpview 청크 31KB(gzip 11KB).
* npm test 541/541, build 통과, check:licenses 통과, i18n ko/en 1282 일치, shadow 없음. 자세한 내용·한계: reports/stage27_slides_hwp.md. 커밋/태그/버전 변경 없음.

## 2026-12-11 28단계 나머지 형식 전체 리본 통일 [Sonnet · default]
* 마크다운(분할/개요/삽입), HTML(시각 편집, sandbox+정화), 텍스트(찾기/바꾸기, 줄 이동), 마인드맵(서식/메모/링크/끌어 옮기기/레이아웃 방향), 화이트보드(도구 팔레트, 도형 8종, 스티커 8색, 여러 개 선택/맞춤/그룹/잠금, 여러 쪽, 템플릿 7종, F5 발표), EPUB(보기 설정, 단말기 미리보기), PDF(찾기, 쪽 이동, 썸네일), 머메이드(템플릿 4종)에 리본 추가.
* 못한 것: 마크다운 WYSIWYG, 마인드맵 그림/요약/경계/연결선, 화이트보드 크기 조절 핸들과 복사 붙여넣기.
* 새 의존성 없음, 옮겨 온 코드 없음. npm test 577/577, build 통과, check:licenses 통과, i18n ko/en 1584 일치, shadow 없음. 자세한 내용: reports/stage28_unify.md. 커밋/태그/버전 변경 없음.

## 2026-12-12 29단계 마무리: 화이트보드 크기 조절·회전·복사, 마인드맵 연결 요소, 마크다운 블록 편집 [Sonnet · default]
* 화이트보드: 크기 조절 손잡이 8개와 회전 손잡이(Shift 15도 단위), 복사/잘라내기/붙여넣기(id와 그룹 id 새로 발급, 다른 쪽에도 붙임), 쪽 추가/삭제/이름 바꾸기 되돌리기, 닫힌 선 도형 안 글(containerId).
* 마인드맵: xmind 연결선/경계/요약/그림(resources 부품과 manifest 갱신), FreeMind arrowlink/cloud. OPML과 옛 xmind는 단추를 끄고 이유를 보여 줌. 안 건드린 부분은 그대로.
* 마크다운: 미리보기에서 문단/제목/목록 항목/인용을 두 번 눌러 그 블록만 고침. 다시 변환해 확인하고 되돌릴 수 없으면 거절, 안 고친 블록은 바이트 그대로.
* 새 의존성 없음, 옮겨 온 코드 없음. npm test 621/621, build 통과, check:licenses 통과, i18n ko/en 1653 일치, shadow 없음. 브라우저 화면 조작 검증은 미확인(모듈 불러오기와 콘솔 오류 없음만 확인). 자세한 내용: reports/stage29_finish.md. 커밋/태그/버전 변경 없음.

## 2026-12-12 v1.22.0
* 29단계(28단계 못한 것 마무리) 완료 [Sonnet · default]. 리드 재검증: npm test 621/621, build·check:licenses 통과, 화면에서 화이트보드 크기 조절 손잡이·복사/붙여넣기 단추, 마크다운 블록 편집 후 원본 반영, 마인드맵(mm) 경계 넣기 확인, 콘솔 오류 0, 서명 동일, versionCode 12200.
* 미확인: 자동화 도구로 누른 Ctrl+V 는 붙여넣기가 일어나지 않았다(도구가 클립보드 이벤트를 만들지 않는 것으로 보이나 원인 미확인, 리본 단추는 동작). 실제 터치, xmind 연결선·요약·그림 화면 조작.

## v1.23.0 (30단계: 한글 편집 개선 + 남은 부족한 부분) [Opus · default, Sonnet 위임은 사용 한도로 중단]
* 구형 .hwp 편집과 .hwp 저장(exportHwp, 다시 열어 확인), 고른 글자 서식, 머리말/꼬리말, 각주, 메모, 표 칸 그림, 서식째 복사/붙이기, 이모지 위치 버그 수정.
* 화이트보드 화살표가 크기 바꾼 도형을 따라감, PDF 도구 끌어 놓기, PDF 밑줄 3색, 그림→PDF 좌우 반전 방향.
* 시험 636 통과, 빌드·라이선스 통과, 화면 확인(HWP 부분 굵게, 머리말, 375px). 한컴 호환은 미확인. 상세는 reports/stage30_hwp.md.

## v1.24.0 (31단계: 못한 것 마무리) [Opus · default]
* 마크다운 그림 문단과 제목 달린 링크 편집, 한글 홀수/짝수 쪽 머리말·꼬리말, 배포용 문서 편집 변환. 시험 640 통과, 화면 확인. 배포용 실제 파일은 미확인.


## v1.25.0 (32단계: AI @ 참고 문서, 개인정보 가리기) [Opus · default]
* 시험 643 통과, 화면 확인(전송은 취소). 실제 응답 확인은 미확인.


## v1.26.0 (33단계: AI 공급자 추가) [Opus · default]
* OpenAI, Gemini, OpenRouter, Ollama. 시험 648 통과, 화면 확인. 실제 키 전송은 미확인.


## v1.27.0 (34단계: 확장자 확대, PDF 편집, 리본 보강) [Opus 위임 3갈래 · default]
* .xls .json .dio .drawio.svg .drawio.png .vsdx .twd .whiteboard XMind8 열기. PDF 글 고치기, 그림 넣기, OCR, Word/Excel/PPT 변환. 리본 명령 39개. 화이트보드 스티커 색 표시 수정. 시험 681 통과. 실제 파일과 MS Office 열림은 미확인. 보고서 reports/stage34a,b,c.


## v1.28.0 (35단계: 34단계에서 넣지 않은 것) [Opus 위임 3갈래 · default]
* 워드 다단·워터마크·도형·분할 보기, 마크다운 형광·첨자·각주, 원본 찾기 막대, PPT 테마 색·애니메이션, PDF 옛 글 실제 지우기·회전 쪽 지원. 시험 714 통과. Word/PowerPoint 에서 열기는 미확인. 보고서 reports/stage35a_docx, stage35b, stage35c_pdf.


## v1.29.0 (36단계: 35단계에서 아직 안 되는 것) [Opus 위임 3갈래 · default]
* 워드 구역 나누기·구역별 단·첫/짝수 쪽 워터마크·그림 워터마크·도형 회전·그룹·새 모양·분할 보기 아래 창 편집. PPT 애니메이션 창(순서, 시작, 길이, 방향, 끝내기), 테마 색 12색. 마크다운 각주 링크, sup/sub 태그, 찾기 정규식·낱말 단위. PDF 회전 쪽 편집 전부, 나뉜 글 지우기, 회전 쪽 늘어남 오류 수정. 시험 747 통과. Word/PowerPoint 열기 미확인.


## v1.30.0 (2026-12-14) 37단계
* 워드: 구역별 쪽 설정·머리글, 모든 구역 워터마크, 그룹 비례 크기·회전, 선 뒤집기, 별·삼각형·화살표 윤곽선, 짝수/홀수 쪽부터 구역 나누기.
* PPT: 강조(펄스, 회전, 색 바꾸기), 직선 이동 경로, 지연·반복. 찾기 정규식 2초 제한(Worker).
* PDF: 돌아간 쪽 찾기 상자, 옆으로 누운 글 고르기·고치기, 너비 바뀔 때 쪽 재배치.
* 검사: npm test 774/0, i18n 2012 0/0, 라이선스 통과, APK 13000 서명 확인. 화면: 정규식 멈춤 알림 확인. PPT 쇼 재생, Word·PowerPoint 열기는 미확인.

## v1.31.0 (2026-12-14) 38단계
* 워드: 구역마다 쪽 크기·방향 화면 표시, 이어 쓰는 머리글 미리 채우기, 머리글 되돌리기, 그룹 크기 대화상자, 모든 도형 뒤집기, 채우기 없는 도형 투명, 짝수/홀수 쪽 빈 쪽 표시.
* PPT: 펄스·직선 PowerPoint 기본 번호(26, 35/42/63/64), 호 경로, 글꼴 색 강조, 문단별 효과, 다음 클릭까지/끝없이 반복.
* PDF: 뒤집힌 글·기울어진 글 고르기·고치기·찾기 상자, 미리 보기 나눔고딕으로 폭 일치.
* 검사: npm test 798/0, i18n 2030 0/0, 라이선스 통과, APK 13100 서명 확인. Word·PowerPoint 열기, 워드 뒤집기·그룹 크기 화면 조작은 미확인.

## v1.32.0 (2026-12-21) 39단계
* 워드: 쪽 보기에서 구역을 실제 쪽 높이로 나눔(빈 쪽 번호도 이 값), 자 막대·폭 맞춤 커서 구역 기준, 그룹 뒤집기, 되돌린 그림 워터마크의 남는 그림 저장 시 정리, 저장 후 되돌리기 머리글 원본 복원 버그 수정.
* PPT: 쇼에서 한 개체 여러 효과 동시 재생, 펄스 크기 파일값 사용, 글자 범위 효과 읽기·재생.
* PDF: 기울어진 글 상자 기울기대로, 기울어진·거울 글 여러 줄, 거울 글 고르기·고치기, 저장 바이트 앱에서 다시 열어 확인.
* 검사: npm test 823/0, i18n 2031 0/0, 라이선스 통과, APK 13200 서명 확인. Word·PowerPoint 열기, 쇼 실시간 재생은 미확인.

## 40단계, 41단계 (2026-12-22, v1.33.0 으로 배포) [Opus 5.6 직접]
* 40: 한글 HWPX·HWP 골라 저장, PDF 여러 줄 고치기, 워드 쪽 나누기 규칙과 문단 밀림 오류 수정. 보고서 reports/stage40_save_and_limits.md.
* 41: 뮤즈 연결, 연결 순서 안내와 연결 확인, 복사해서 쓰기(피클, 어사이드), 글쓰기 스킬 10종과 SKILL.md 가져오기. 보고서 reports/stage41_ai.md.
* 진짜 키 전송, 한컴오피스·MS 오피스 열기, 안드로이드는 미확인.

## 42단계 (2026-12-23, v1.33.0 으로 배포) [Opus 5.6 직접]
* 무료 AI(OpenRouter 무료 모델, 로그인으로 연결), 무료 채팅 사이트 바로 열기와 붙여넣기, Claude 데스크톱 플러그인, 한글·워드 AI 고치기.
* 오류 수정: 한글 파일을 두 개 열면 먼저 연 문서를 고치거나 저장할 수 없던 문제. 보고서 reports/stage42_free_ai.md.

## 43단계 (2026-12-23, v1.33.0 으로 배포) [Opus 5.6 직접]
* 엑셀·CSV·PPT AI 고치기, 한글·워드·PPT 문단 추가와 삭제, 엑셀·PPT 를 AI 글쓰기 자료로 쓰기. 보고서 reports/stage43_ai_office.md.

## v1.33.0 (2026-12-23) 40~43단계 배포
* 검사: npm test 857/0, 라이선스 통과, APK 13300 서명 확인. 실제 AI 응답, 휴대폰, 한컴·MS 오피스 열기는 미확인.

## 44단계 (2026-12-23, v1.34.0 으로 배포) [Opus 5.6 직접]
* AI 로 엑셀 행·새 시트, PPT 슬라이드·발표자 메모, 한글·워드 맨 앞 문단을 넣고 지우기. 메모 틀이 없는 PPT 에도 메모 쓰기. npm test 862/0. 보고서 reports/stage44_ai_structure.md.

## 45단계 (2026-12-23, v1.34.0 으로 배포) [Opus 5.6 직접]
* 엑셀 차트 넣기·저장·다시 열기(세로 막대, 가로 막대, 꺾은선, 원), 파일에 있던 차트 보존, AI 로 차트와 열 넣고 지우기. npm test 869/0. 이 PC 의 Excel 로 열기 확인. 보고서 reports/stage45_charts.md.

## v1.34.0 (2026-12-23) 44~45단계 배포
* 검사: npm test 869/0, 라이선스 통과, APK 13400 서명 확인. 실제 AI 응답, 휴대폰, 한컴오피스 열기는 미확인.

## 46단계 (2026-12-23, v1.35.0 으로 배포) [Opus 5.6 직접]
* 만든 차트의 종류·범위·제목 고치기. 숫자 서식이 있는 칸이 화면 차트에 안 그려지던 오류(v1.34.0) 수정. PowerPoint·Word·한글 2024 로 저장 파일 열기 확인. npm test 873/0. 보고서 reports/stage46_chart_edit.md.

## 47단계 (2026-12-23, v1.35.0 으로 배포) [Opus 5.6 직접]
* 엑셀 그림 보이기와 저장(자리, 자르기, 회전, 테두리 유지), 앱에서 넣은 그림 저장. Excel 로 원본과 견줌. npm test 878/0. 보고서 reports/stage47_xlsx_images.md.

## v1.35.0 (2026-12-23) 46~47단계 배포
* 검사: npm test 878/0, 라이선스 통과, APK 13500 서명 확인. Excel·Word·PowerPoint·한글 2024 로 시험 파일 열기 확인. 실제 AI 응답, 휴대폰은 미확인.

## 48단계 (2026-12-23, v1.36.0 으로 배포) [Opus 5.6 직접]
* 묶인 그림과 그림 링크 보존, AI 로 있는 차트 고치기와 지우기, 열 너비를 기본 글꼴에 맞춤(Excel 실측), 저장 때 기본 글꼴 유지. npm test 884/0. 보고서 reports/stage48_chart_ai_groups.md.

## 49단계 (2026-12-23, v1.36.0 으로 배포) [Opus 5.6 직접]
* 엑셀 도형, 글상자, 선 보이기와 보존, 원본 테마 유지, 버리는 링크 수 알림. Excel 로 원본과 견줌. npm test 890/0. 보고서 reports/stage49_xlsx_shapes.md.

## 50단계 (2026-12-23, v1.36.0 으로 배포) [Opus 5.6 직접]
* 엑셀 모양 그대로 인쇄, 도형 글 고치기, 기본 날짜 서식 한국식, 이음오피스에서 옮긴 코드 7개 중 6개 새로 작성. npm test 895/0. 보고서 reports/stage50_print_shapetext_notices.md.

## 51단계 (2026-12-23, v1.36.0 으로 배포) [Opus 5.6 직접]
* 엑셀 PDF 내보내기, 인쇄 머리글·바닥글·조건부 서식, 데이터 막대 보존, 기울임 오류 수정. 씽크와이즈 열기는 오너 지시로 유지. npm test 900/0. 보고서 reports/stage51_print_pdf_cf.md.

## 52단계 (2026-12-23, v1.36.0 으로 배포) [Opus 5.6 직접]
* 조건부 서식 아이콘 20종 보존, 도형 넣기와 색 바꾸기, 인쇄에서 그림이 밀리던 오류 수정. npm test 905/0. 보고서 reports/stage52_icons_new_shapes.md.

## 53단계 (2026-12-23, v1.36.0 으로 배포) [Opus 5.6 직접]
* 엑셀 PDF 글자 선택·검색, 순위·평균·중복·글자·날짜 조건부 서식과 수식 기준값 보존, 도형 모양·글자 크기·글자 색. npm test 909/0. 보고서 reports/stage53_pdf_text_cf_shapes.md.

## 54단계 (2026-12-23, v1.36.0 으로 배포) [Opus 5.6 직접]
* 엑셀 PDF 300쪽까지 모양 그대로, 표준 편차 조건 보존, 아이콘 고르기 창과 가려지던 알림 창 수정. npm test 911/0. 보고서 reports/stage54_long_pdf_average.md.

## 55단계 (2026-12-23, v1.36.0 으로 배포) [Opus 5.6 직접]
* 48~54단계 검토와 오류 수정: openpyxl 차트 파일 열기, 이름 정의 보존, 작은따옴표 시트의 인쇄 영역, 먼 도형 자리, 긴 표 인쇄 속도 등. npm test 921/0. 보고서 reports/stage55_review_fixes.md.

## 56단계 (2026-12-23, 배포 전) [Opus 5.6 직접]
* 엑셀 표와 자동 필터 조건 보존, 표 색 인쇄, 행을 넣은 표의 합계 오류 수정. npm test 927/0. 보고서 reports/stage56_xlsx_tables_filters.md.

## 57단계 (2026-12-23, 배포 전) [Opus 5.6 직접]
* 한글 모양 복사와 PPT 서식 복사, 빠지는 표와 필터 저장 전 알림, 색·순위 필터가 걸린 표 파일 열기, PPT 글쓰기를 끊던 자동 저장 수정. npm test 932/0. 보고서 reports/stage57_format_painter.md.

## 58단계 (2026-12-23, 배포 전) [Opus 5.6 직접]
* 색·아이콘·순위·날짜 필터 조건 보존, 한글과 PPT 의 글자 일부 서식 복사. npm test 935/0. 보고서 reports/stage58_filters_partial_painter.md.

## 59단계 (2026-12-23, 배포 전) [Opus 5.6 직접]
* 걸려 있던 필터를 화면에 표시, 색 없음 필터 저장, 휴대폰 PPT 글자 일부 서식 복사, 표의 숫자 열 필터 오류 수정. npm test 941/0. 보고서 reports/stage59_filter_view_touch_painter.md.

## 60단계 (2026-12-23, 배포 전) [Opus 5.6 직접, 검토 에이전트 1]
* 56~59단계를 검토해 표, 필터, 서식 복사 오류 10건 수정. npm test 948/0. 보고서 reports/stage60_review_fixes.md.

* 56~60단계를 v1.37.0 으로 배포(2026-12-23).

## 61단계 (2026-12-23, 배포 전) [Opus 5.6 직접]
* 엑셀 정렬 때 수식과 메모가 줄을 따라가게 수정, 영어로 남은 화면 글 보완. 보고서 reports/stage61_sort_formulas.md.

## 62단계 (2026-12-23, 배포 전) [Opus 5.6 직접]
* 엑셀 편집 동작을 진짜 엑셀과 견주어 이름을 쓰는 수식의 값 오류 수정. 보고서 reports/stage62_edit_compare.md.

* 61~62단계를 v1.37.1 로 배포(2026-12-24).

## 63단계 (2026-12-24, 배포 전) [Opus 5.6 직접]
* 칸을 당겨 지울 때 합계 범위가 엑셀처럼 줄어들게 수정. 보고서 reports/stage63_shift_delete.md.

## 64단계 (2026-12-24, 배포 전) [Opus 5.6 직접]
* 조건부 서식, 입력 제한, 차트의 범위를 엑셀과 견주어 수정. 입력 제한은 XML 을 직접 읽고 쓴다. 보고서 reports/stage64_ranges_validation.md.

## 65단계 (2026-12-24, 배포 전) [Opus 5.6 직접]
* 배열 수식, 보호, 묶기, 페이지 나누기, 인쇄 영역, 특수 서식을 저장해도 남게 함. 보고서 reports/stage65_keep_settings.md.

## 66단계 (2026-12-24, 배포 전) [Opus 5.6 직접]
* 묶은 행·열 접기/펴기, 시간 입력 제한과 범위 편집 허용 보존. 보고서 reports/stage66_outline_time_edit_ranges.md.

## 67단계 (2026-12-24, 배포 전) [Opus 5.6 직접]
* 행·열 묶기와 묶음 풀기, 필터와 접힌 묶음이 함께 있는 파일 처리. 보고서 reports/stage67_group_ungroup.md.

## 68단계 (2026-12-24, 배포 전) [Opus 5.6 직접, 검토만 서브에이전트]
* 63~67단계 재검토로 찾은 오류 12가지와 링크 걸린 수식 칸의 수식이 사라지던 것 수정, 시간 입력 제한 만들기. 보고서 reports/stage68_review_time_links.md.

## 69단계 (2026-12-24, 배포 전) [Opus 5.6 직접]
* 앱에서 쓴 배열 결과 수식을 배열로 저장, #SPILL! 이 든 파일이 엑셀에서 안 열리던 것 수정, 링크 설명 보존. 보고서 reports/stage69_typed_formulas.md.

* 63~69단계를 v1.37.2 로 배포(2026-12-24).
