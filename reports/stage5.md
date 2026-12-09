# 5단계 PWA 오프라인 보고 (2026-12-09)

판정 환경: 모두 빌드한 dist 를 vite preview(127.0.0.1:5181)로 띄워 확인했다. 오프라인 시험은 preview 서버 프로세스를 실제로 종료한 뒤(포트 5181 닫힘 확인) 같은 브라우저 창에서 서비스 워커만으로 수행했다. 개발 서버는 쓰지 않았다.

## 합격 기준 결과

| 기준 | 결과 | 근거 |
|---|---|---|
| 네트워크 차단 상태에서 형식별 샘플 1개씩 열기와 저장 N/N (N=4, 합격 형식 PDF, 엑셀, PPT, TXT) | 통과 4/4 (PDF 2개와 합쳐 샘플 5건 5/5) | 서버 종료 후 페이지 새로 열기, 파일 선택 경로로 ko_text.pdf, cjk_nonembedded.pdf, formulas.xlsx, text_only.pptx, ko_utf8.txt 열기와 저장 버튼 저장 파일 생성 확인(저장 크기 747,750 B, 828 B, 7,090 B, 19,128 B, 154 B). 다시 열어 화면 내용 확인: PDF 캔버스에 글자 픽셀 있음, 엑셀 안내와 셀 화면, PPT 슬라이드 3장 캔버스, TXT 인코딩 표시 |
| 설치를 포함한 런타임 외부 도메인 요청 0건 | 통과 0건 | 오프라인 세션 리소스 기록의 외부 출처 0건. 서비스 워커 미리 캐시 목록 204개 모두 같은 출처 상대 경로(절대 URL 0건), 외부 출처 요청은 가로채지도 보내지도 않는 코드. 설치 때 서비스 워커 자체 요청은 페이지 기록에 안 잡혀 목록 검사로 확인 |
| 설치 가능 점검 항목(manifest, 서비스 워커, 아이콘) 누락 0건 | 통과 0건 | manifest 필수 필드(name, short_name, start_url, scope, display, id, icons) 누락 0, 192와 512 아이콘 실제 디코드 성공(192x192, 512x512), maskable 512 포함, link rel manifest 있음, 서비스 워커 activated 이고 scope http://localhost:5181/, 보안 컨텍스트 true. 브라우저의 설치 버튼 동작은 자동 확인 불가(미확인) |
| 총 캐시 용량 기록(P5) | 9,255,762 B (약 8.8MiB), 204개 | 합격선은 오너 결정 후 기입 |
| npm test | 140/140 | 회귀 없음 |
| 의도적 불량 1회 | 통과 | 공유 POST에 파일 없이 전송: "공유한 파일을 받지 못했습니다" 오류 화면. 내용이 텍스트인데 이름이 .pdf 인 파일을 공유로 전달: "확장자(.pdf)와 파일 내용(텍스트)이 서로 다릅니다" 오류 화면 |
| 공유로 열기(결정 23) | 브라우저 시험 통과, 폰 미확인 | 오프라인 상태에서 multipart POST(./share-target)로 xlsx 전달 시 서비스 워커가 받아 303 이동, 앱이 파일을 열고 보관분 삭제(남은 보관 0건). 안드로이드 공유 시트에 앱이 뜨는지는 미확인 |

## 방식 결정과 근거
* 캐시 방식: 설치 때 dist 전체 203개(9.25MB)와 첫 화면을 미리 캐시. 근거: 지연 캐시는 오프라인에서 처음 쓰는 형식이 안 열릴 위험. 캐시 이름에 파일 목록, 크기, 서비스 워커 내용의 해시 버전을 넣어 새 빌드에서 옛 캐시를 지운다.
* 서비스 워커는 직접 작성(pwa/sw.template.js)하고 vite.config.js 플러그인이 dist/sw.js 를 생성. 새 라이브러리 없음(라이선스 추가 없음).
* pdf.js 자산(1단계 미해결 4번 종결): 라이선스 원문을 직접 읽고 결정.
  * 번들: CMap 169개(Adobe, BSD 계열), Foxit 표준 글꼴 10개(PDFium, BSD 3조항), wasm 3개(openjpeg BSD 2조항, jbig2 Apache-2.0와 PDFium BSD, qcms MIT), Mozilla 래퍼 라이선스(Apache-2.0, BSD, MIT). 합계 189개 1,809,963 B.
  * 제외: Liberation 글꼴 4개(GPL-2.0 + 글꼴 예외, GPL 정책상 오너 승인 전 불가), quickjs(PDF 스크립트, 사용 안 함), nowasm 대체 스크립트.
  * 결과 영향: 글꼴 없는 PDF의 Arial, Helvetica 글자는 Foxit 글꼴이 담당하나 Liberation 이 쓰이던 경우는 기기 기본 글꼴로 보임(미확인 범위).
  * 라이선스 원문은 src/assets/licenses/pdfjs-assets.LICENSE 로 모아(scripts/prepare_assets.mjs 가 생성) 앱 라이선스 화면과 THIRD_PARTY_NOTICES.md 에 반영.
* 아이콘: 직접 생성(scripts/prepare_assets.mjs, 외부 자산 없음). any 192, 512와 maskable 512.
* 공유로 열기: manifest share_target(POST, multipart, pdf, xlsx, pptx, txt 허용). hwp, hwpx 는 3단계 보류라 제외.

## 시험 중 발견하고 고친 결함
* 1차 오프라인 시험에서 서비스 워커가 첫 화면은 주었지만 index js 와 css 가 캐시에서 안 불러져 앱이 비어 있었다(콘솔 ERR_FAILED 3건). 원인은 캐시 일치가 응답의 Vary 헤더를 따지는 점으로 추정(직접 증명은 안 함). 일치 때 ignoreVary 를 켜서 고친 뒤 캐시와 서비스 워커를 지우고 처음부터 다시 시험해 통과. 이 보고의 수치는 모두 수정 후 재시험 값이다.
* 템플릿 머리 주석에 자리표시자가 있어 첫 치환이 주석에 들어가 캐시 목록이 비어 있던 것을 발견해 수정.

## 미해결, 미확인
* 폰 실기: 홈 화면 설치, 설치 후 오프라인 열기, 안드로이드 공유 시트 노출은 오너 수동 확인(plan.md 7절)이며 미확인.
* P5 캐시 용량 합격선은 오너 결정 대기.
* 기기 기본 글꼴 대체로 보이는 PDF 글자 모양의 실기 품질은 미확인.
* 설치 때 외부 요청 0건은 코드와 캐시 목록 검사로 확인했고, 설치 순간의 서비스 워커 네트워크 로그는 이 도구로 얻지 못했다.
* CMap 이 오프라인에서 실제로 쓰였는지(글꼴 없는 한글 PDF 글자 표시는 확인, 요청 로그는 미확인).
* 이 도구 환경의 브라우저 한 종류에서만 시험(크롬 계열 아님 여부 미확인).

## 변경 파일
public/manifest.webmanifest, public/icons/*, public/pdfjs/*(생성물), pwa/sw.template.js, scripts/prepare_assets.mjs, vite.config.js, index.html, src/main.js, src/pdf/pdfview.js, src/common/licenses/index.js, src/assets/licenses/pdfjs-assets.LICENSE, THIRD_PARTY_NOTICES.md, samples/make_pdf_cjk.mjs와 samples/pdf/cjk_nonembedded.pdf, package.json(prepare:assets), .claude/launch.json(doc-editor-dist 추가, 기존 항목 유지), research.md(결정 35~37), plan.md(12절), progress.md. 시험용 임시 서버는 작업 폴더 밖 scratchpad 에 두었고 종료함.
