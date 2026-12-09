# stage6_review.md 6단계 독립 통합 검증

검증자: 박말순 (구현 경과 모름, reports/stage*.md 결론은 참고하지 않음)
검증일: 2026-12-09
범위: PDF, 엑셀, PPT, TXT. 3단계(한글)는 샘플 미확보 보류로 제외.
소스 코드는 수정하지 않았다. 독립 채점은 하지 않았다.

## 1. 실행 결과 요약

| 항목 | 결과 |
|---|---|
| npm test | 140/140 통과, 실패 0 |
| npm run build | 성공. 미리 캐시 203개, 9254183 바이트. 500kB 초과 청크 경고 3건(pdfview 1613kB, xlsxview 1250kB, pptxview 996kB) |
| 360x800 실화면 조작 (열기, 편집, 저장, 다시 열기) | 4/4 형식 통과 (TXT, PDF, xlsx, pptx 각 1건) |
| 번들 포함 패키지 대비 고지 누락 | THIRD_PARTY_NOTICES.md 누락 0/18, 앱 라이선스 화면(src/common/licenses/index.js) 누락 0/18 |
| GPL/AGPL 혼입 | 0건 (jszip 은 MIT OR GPL-3.0 이중, MIT 선택 기록 있음) |
| 외부 도메인 요청 | 0건 (이번 세션 Resource Timing 과 네트워크 로그 기준) |
| 콘솔 오류 | 이번 세션 0건 (로그에 남은 net::ERR_FAILED 4건은 "earlier page load" 표시, 이전 세션 오프라인 시험 흔적으로 판단) |
| 터치 대상 44px 미만 | 0건, 가로 넘침 0 (scrollWidth 360 = 화면 폭 360, xlsx 화면에서 측정) |
| 서비스 워커 | 활성, 페이지 제어 중 |
| 파일 이름·내용 XSS | 실행 0건 (아래 4절) |

## 2. 실화면 조작 상세 (360x800, 빌드본 doc-editor-dist)

파일 주입 방법: 앱 파일 선택기는 OS 대화상자라 자동 조작이 불가능하다. 그래서 scratchpad 의 임시 정적 서버(127.0.0.1:5199, samples 읽기 전용)에서 파일을 받아 DataTransfer 로 file-input 에 넣고 change 이벤트를 발생시켰다. 저장은 URL.createObjectURL 을 가로채 blob 을 보관한 뒤, 같은 방식으로 다시 열었다. 편집과 저장 버튼 조작은 모두 화면 클릭과 키 입력으로 했다. 기존 tests/browser 스크립트는 쓰지 않았다.

| 형식 | 샘플 | 조작 | 다시 열기 확인 | 판정 |
|---|---|---|---|---|
| TXT | txt/ko_utf8.txt (154 B) | 끝에 "검증추가줄 XYZ" 줄 추가 후 저장 | 174 B, 원문과 추가 줄 일치 | 통과 |
| PDF | pdf/ko_text.pdf (730 KB) | 텍스트(한글 "검증한글추가"), 형광펜, 메모, 손글씨 서명 각 1건 후 저장 | 4건 모두 표시, 한글 네모 아님(캡처 확인) | 통과 |
| xlsx | xlsx/formulas.xlsx | A1을 10에서 100으로 변경, A6에 =SUM(A1:A5) 입력 후 저장 | A1=100, A6=240, F1(SUM)=240, F4(MAX)=100, H1(A1+1)=101 | 통과 |
| pptx | pptx/korean_many.pptx | 1번 슬라이드 제목을 "2027년 검증 계획"으로 수정 후 저장 | 제목 반영, 슬라이드 5장 유지 | 통과 |
| PDF 대용량 | pdf/large_20mb.pdf (20.9 MB) | 열기만 | 약 6초 안에 열림(측정은 주입부터 대기 끝까지, 실제 렌더링 완료 시각은 모름) | 열기 통과 |

## 3. 지적 사항

### 1. [중요] 공유 받기(share-target) POST가 출처 확인 없이 파일을 저장하고 자동으로 연다
- 위치: pwa/sw.template.js handleShare, fetch 처리(`req.method === 'POST' && url.pathname.endsWith('/share-target')`), src/main.js `?shared=` 처리
- 내용: 서비스 워커가 /share-target 으로 오는 POST를 요청 출처(Sec-Fetch-Site, Origin)와 무관하게 받아 Cache Storage 에 저장하고 앱으로 리디렉트하여 자동으로 연다. 크기 제한도 없다(일반 열기는 DEFAULT_MAX_BYTES 50MB 검사가 openFile 에서 적용되지만, 캐시 저장 자체는 제한 없이 먼저 일어난다). 따라서 앱을 설치한 사용자가 아무 웹사이트에서 자동 제출 폼을 만나면, 그 사이트가 고른 파일이 앱에 열리고 대용량이면 저장 공간을 차지할 수 있다. 이번 검증에서 스크립트 실행으로 이어지는 경로는 발견하지 못했다.
- 재현: 빌드본에서 페이지 콘솔로 `fetch('/share-target',{method:'POST',body:FormData(file)})` 실행. 결과 opaqueredirect, doc-editor-share 캐시에 shared/<id> 항목 1건 생성 확인. 다른 출처 페이지에서의 폼 제출은 직접 시험하지 않았다(모름). 서비스 워커 코드상 출처 검사가 없어 같은 결과가 날 것으로 보이나 실측 아님.
- 근거: sw.template.js 44행 부근 조건문에 출처 검사 없음. 시험 후 생성 항목은 직접 삭제했다.
- 수정 제안: Sec-Fetch-Site 가 cross-site 이고 사용자 공유(OS 공유 시트)가 아닌 경우를 구분할 방법을 조사하고, 최소한 크기 상한을 서비스 워커에서 검사, 자동 열기 대신 "공유받은 파일을 열까요" 확인 단계를 둔다.

### 2. [경미] 열리지 않은 공유 파일이 캐시에 남는다
- 위치: pwa/sw.template.js, src/main.js
- 내용: 공유 저장 후 앱이 ?shared=<id> 로 열리지 못하면(리디렉트 중 종료 등) 항목이 삭제되지 않는다. activate 단계의 정리 대상에서 SHARE_CACHE 는 제외된다.
- 재현: 지적 1 재현 후 caches.open('doc-editor-share').keys() 에 항목 잔존 확인.
- 수정 제안: 앱 시작 시 일정 시간 지난 shared 항목 삭제.

### 3. [경미] 형광펜을 가로로만 끌면 아무 표시 없이 무시된다
- 위치: src/pdf/pdfview.js pointerup 처리(`Math.abs(p.px - d.px) < 4 || Math.abs(p.py - d.py) < 4` 이면 return)
- 내용: 글줄을 따라 수평으로 끌면 높이가 4px 미만이라 형광펜이 생기지 않고 안내도 없다. 첫 시도에서 실제로 실패했다. 대각선으로 사각형을 그려야 생긴다.
- 재현: PDF 열기, 형광펜 선택, (50,352)에서 (200,352)로 수평 드래그. 결과 표시 없음.
- 수정 제안: 높이가 작으면 기본 줄 높이를 적용하거나 안내 문구 표시.

### 4. [경미] PPT 글자 수정 "확인" 첫 클릭이 반영되지 않음(1회 관찰)
- 위치: src/pptx/pptxview.js 수정 입력 영역
- 내용: 입력칸에 글자를 넣고 확인을 눌렀을 때 1회는 반영되지 않았고 두 번째 클릭에 "문단 1 수정됨"이 나왔다. 원인은 모른다(입력 조합 상태, 포커스 처리 등 추정 불가). 재현 횟수 1/1회 시도.
- 수정 제안: 같은 조작을 반복 시험해 재현율을 기록.

### 5. [경미] 한글 텍스트 1건 추가로 PDF 크기가 약 2배
- 위치: PDF 저장(src/pdf/save.js)
- 내용: ko_text.pdf 730 KB 에서 텍스트 1건 등 4건 추가 후 1,497,586 바이트(약 1.4 MB). 글꼴 임베딩 때문으로 보이나 서브셋 여부는 확인하지 않았다(모름).
- 수정 제안: 저장 크기 증가량을 1단계 기록에 넣고 서브셋 가능 여부 확인.

### 6. [경미] PptxViewJS 번들에 외부 주소 사용 코드가 들어 있음(이번 시험에서는 실행 안 됨)
- 위치: dist/assets/pptxview-*.js
- 내용: (a) JSZip 을 못 찾으면 cdnjs.cloudflare.com 에서 script 를 불러오는 대체 경로, (b) 슬라이드에 YouTube 삽입이 있으면 img.youtube.com 썸네일 주소를 만드는 코드가 있다. 번들에는 jszip 이 들어 있어 (a)는 정상 경로에서 실행되지 않을 것으로 보인다. (b)의 썸네일을 실제로 요청하는지는 YouTube 삽입 샘플이 없어 확인하지 못했다(모름). 요청한다면 "외부 요청 0건" 원칙과 문서 내용 유출 관점에서 문제다. 또 라이브러리 오류 표시 함수가 innerHTML 을 쓰지만 id="output" 요소가 앱에 없어 실행되지 않는다(index.html 확인).
- 수정 제안: YouTube 삽입 pptx 샘플 1건으로 네트워크 요청 여부 확인. CSP(connect-src, img-src, script-src 'self')를 index.html 에 추가하면 이런 경로를 일괄 차단할 수 있다. 현재 CSP 설정은 없다.

### 7. [경미] 큰 청크 경고 3건
- 위치: npm run build 출력
- 내용: 형식별로 이미 나뉘어 있으나 pdfview 1.6MB, xlsxview 1.25MB 이다. 폰에서 첫 열기 시간에 영향이 있을 수 있으나 실기 측정은 하지 않았다(모름).

## 4. 보안 점검 상세

| 점검 | 방법 | 결과 |
|---|---|---|
| 앱 소스의 innerHTML 등 사용 | src 전체에서 innerHTML, outerHTML, insertAdjacentHTML, document.write, srcdoc, eval, new Function 검색 | 1건, src/main.js 24행 고정 안내 문구(파일 내용 아님). 위험 0건 |
| 파일 이름·내용 주입 | 이름과 내용이 `<img src=x onerror=...>` 와 `<script>` 인 txt 열기 | 실행 0건, img 요소 0개 생성 |
| pdf.js 스크립트 | getDocument 옵션 확인 | enableScripting 미지정, quickjs 미번들(NOTICES 기재). PDF 내 자바스크립트 실행 경로 없음으로 판단 |
| 라이브러리 번들 innerHTML | dist 청크 검색 | pptxview 3건(오류 표시 함수, 위 지적 6), xlsxview 0, pdfview 0 |
| 공유 POST | 지적 1, 2 | 출처 검사 없음 |

## 5. 라이선스 점검 방법
- 번들에 실제 포함된 node_modules 패키지는 scratchpad 의 별도 Vite 설정(write:false)으로 rollup 모듈 ID를 모아 18개를 얻었다: @kurkle/color, @pdf-lib/fontkit, @pdf-lib/standard-fonts, @pdf-lib/upng, bahttext, bessel, chart.js, chevrotain, exceljs, fast-formula-parser, jstat, jszip, pako, pdf-lib, pdfjs-dist, pptxviewjs, regexp-to-ast, tslib.
- 18개 모두 THIRD_PARTY_NOTICES.md 와 앱 라이선스 화면 소스에 이름이 있다. 고지 원문 파일의 내용 정확성은 대조하지 않았다.
- package-lock 운영 의존성 197개 중 license 필드가 없거나 GPL 표기인 것: buffers(필드 없음), jstat(구형 licenses 필드, MIT), jszip(MIT OR GPL). buffers 는 exceljs 의 Node 의존성으로 브라우저 번들 모듈 목록에는 없다. exceljs 는 미리 만든 브라우저 번들을 쓰므로 그 안의 패키지 66개는 NOTICES 의 exceljs-bundle 묶음 설명에 의존했고 개별 대조는 하지 않았다(미확인 66건).
- 글꼴: NanumGothic(OFL 1.1) 고지 있음.

## 6. 미확인 항목 (건수)
1. 다른 출처에서의 share-target 폼 제출 실측 (1건)
2. YouTube 삽입 pptx 의 외부 요청 여부 (1건)
3. exceljs 내부 번들 패키지 66개 개별 고지 대조 (66건)
4. 실제 폰 기기 동작, 오프라인 설치 (오너 수동 확인 항목)
5. 고지 원문 파일 내용의 정확성

## 7. 정리
- 미리보기 서버(doc-editor-dist)와 임시 정적 서버(5199)를 모두 중지했다. 화면 크기 에뮬레이션은 해제했다.
- 시험 중 만든 공유 캐시 항목 1건은 삭제했다. 브라우저에 남아 있던 "test-samples" 캐시는 이번 검증 전부터 있던 것으로 손대지 않았다.
- npm run build 가 prepare:assets 로 public/pdfjs, public/icons 와 dist 를 다시 생성했다(빌드 스크립트의 정상 동작).
