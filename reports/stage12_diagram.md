# 12단계 다이어그램(drawio, Mermaid) 구현 보고

작성: Sonnet 구현자 / 2026-12-10 / 커밋·푸시·APK 빌드 안 함, samples_private 건드리지 않음

## 결과
* `npm test`: 316개 중 316 통과 (기존 290 + 신규 26, tests/diagram.test.js)
* `npm run build` 성공, `npm run check:licenses` 통과(배포 의존성 433개 검사(mermaid 트리 포함), elkjs 없음)
* 새 의존성: `mermaid` 11.13.0(정확히 고정, ^ 없음), `pako` 1.0.11(이미 jszip, pdf-lib 이 쓰던 같은 버전을 직접 의존으로 올림, 새 코드 추가 없음)

## 크기 수치 (기준: 12단계 시작 시 빌드)
| 항목 | 시작 | 지금 | 증가 | 상한 |
|---|---|---|---|---|
| 첫 화면 번들(index-*.js) gzip | 75,771 B | 84,719 B | +8,948 B | +300KB |
| 서비스 워커 사전 캐시 | 217개, 9,944,462 B | 222개, 10,030,645 B | +86,183 B (+5개) | +1.5MB |
| mermaid 지연 전용(사전 캐시 제외) | - | 46개, 3,042,807 B | (처음 쓸 때만 받아 캐시) | - |
| dist 전체 | 39,189,676 B | 42,321,110 B | +3,131,434 B | APK +5MB(APK 는 안 만듦, dist 증가가 그대로 assets 에 들어가므로 약 3.1MB 로 추정) |

* 첫 화면 번들 증가 대부분은 라이선스 화면에 들어간 mermaid 묶음 원문(약 56KB 글)이다. 코드는 약 0.5KB.
* 사전 캐시 증가는 drawio 청크(drawioview, 약 20KB), mermaidview 얇은 청크, 라이선스 글이다.

## 구현
* `src/diagram/drawiomodel.js` (DOM 없음): mxfile/diagram 여러 페이지, 압축(base64 -> raw inflate -> decodeURIComponent)과 비압축, 루트가 mxGraphModel 인 .drawio. 압축 해제는 pako 스트리밍으로 24MB 상한(폭탄 방지), 8MB 파일 상한, UTF-8 아니면 거절, DOCTYPE 거절(xmlmini). mxCell 과 object/UserObject 래퍼(label 속성) 처리, style 파싱. 글 수정은 value(래퍼는 label) 속성 하나만(xmlmini setAttr). 저장: 고친 압축 페이지만 다시 압축, 나머지(고치지 않은 페이지, 비압축 페이지, 모든 다른 셀)는 원문 그대로. BOM 유지. 셀 수 정의는 파일 머리 주석에 있음.
  * html=1 라벨: 태그를 지운 평문으로 읽고(script, style 은 안의 글까지 삭제, br 과 블록 태그는 줄바꿈, 엔티티 풀기), 글과 br 만 있는 라벨은 평문으로 수정하면 `<br>` 라벨로 되돌려 쓴다(`&`, `<` 이스케이프). `<b>` 같은 서식 태그가 든 라벨은 태그를 지우지 않도록 글자 수정을 잠근다(안내 문구 표시). 이 규칙은 review 의 "원본 HTML 태그를 지우지 않는 규칙" 에 대한 이번 구현의 해석이다.
* `src/diagram/drawiosvg.js`: layoutPage(DOM 없음)와 buildDrawioSvg(svgsafe 의 svgEl 만 사용). 사각형, 둥근 사각형, 타원, 마름모, 글, 선(직선, waypoints 꺾은선, orthogonalEdgeStyle 직각 보정, 끝점은 도형 경계에서 자름), 화살표(polygon, marker 안 씀), 점선, 선 라벨(중앙), 부모 오프셋 누적, 숨김 레이어. 모르는 도형(shape=..., swimlane, image 스타일 등)은 회색 상자 + 라벨. 색은 safeColor(url( 은 기본색).
* `src/diagram/drawioview.js`: 마인드맵 뷰어와 같은 계약(onShow 에서 그림, onHide 에서 SVG 비움). 페이지 선택, 확대·축소, 화면에 맞추기, 셀 선택 후 "글 고치기". 단추 높이 44px(마인드맵 CSS 재사용).
* `src/diagram/mermaidsafe.js` (DOM 없음): `stripDirectives`(%%{...}%% 모두, frontmatter 의 config 블록 제거, title 은 유지), `sanitizeSvg`(mermaid 가 돌려준 SVG 문자열을 xmlmini 로 읽어 허용 목록 트리로 변환: script, foreignObject, image, use, iframe, animate, set 은 통째로 제거, a 는 껍데기만 벗김, on*, href, xlink, 외부 url(, javascript:, data:, `<style>` 의 @import 와 자기 SVG id 로 시작하지 않는 선택자, position 등 위험 속성 제거). 화면에는 `treeToDom`(createElementNS + setAttribute + createTextNode)만 쓴다. innerHTML 은 어디에도 없음(시험이 소스 검사).
* `src/diagram/mermaidrender.js`: `import('mermaid')` 는 미리보기를 처음 그릴 때만. initialize 설정 `{startOnLoad:false, securityLevel:'strict', maxTextSize:50000, maxEdges:500, htmlLabels:false, flowchart.htmlLabels:false, suppressErrorRendering:true, logLevel:'fatal'}`. 글 5만 자 초과는 mermaid 를 부르지 않고 안내, 8초 제한 시간, 실패하면 한국어 오류 문구(앱은 살아 있음), mermaid 가 남긴 임시 요소 삭제.
* `src/diagram/mermaidview.js`: 기존 `mountSourceView`(미리보기 | 편집 전환, 저장은 txt 와 같음)를 재사용. onHide 에서 그림을 비우고 onShow 에서 정화된 트리로 다시 그림.
* 연결: detect.js(확장자 drawio, xml, mmd, mermaid; `.xml` 은 첫 요소가 mxfile 일 때만, `.drawio` 는 mxGraphModel 도 허용, 그 밖의 XML 은 사용자 문구로 거절), viewers.js(지연 로드), main.js 안내문, index.html accept, manifest.webmanifest share_target, AndroidManifest.xml(drawio mime 2개), style.css(.mmd-preview).
* `vite.config.js`: generateBundle 에서 "첫 화면에서 mermaid 가져오기를 끊고 닿는 청크"를 공용으로, mermaid 쪽에서만 닿는 청크와 자산을 지연 전용으로 계산해 사전 캐시에서 뺀다(rollup 청크 그래프 기반이라 파일 이름 추정 없음). `pwa/sw.template.js` 는 지연 목록 파일을 처음 받을 때 캐시에 저장한다(rhwp 와 같은 방식). 빌드 로그에 지연 전용 개수와 바이트가 나온다.

## CSP
* 변경 없음. 빌드본(CSP 메타 적용)에서 mermaid 가 정상 렌더(flowchart, sequence)하고 CSP 위반 0건(정상 샘플). `style-src 'unsafe-inline'` 은 원래 있었고 mermaid 의 style 요소와 속성에 필요하다. `unsafe-eval` 은 넣지 않았고 시험이 vite.config.js 에서 검사한다.
* 관찰: hostile 샘플의 `<img src=x onerror=...>` 라벨 하나에서만 `script-src-attr` 위반 보고가 1건 났다(mermaid 가 라벨을 자기 임시 DOM 에 넣는 중 생기는 것으로 보이며 CSP 가 막았고 실행은 안 됨, 개발 서버에서도 실행 0). 결과 SVG 에는 on* 속성이 없다. 이 항목이 CSP 가 마지막 방어선으로 실제로 작동한 경우다.

## 샘플과 시험
* samples/diagram 8개 + expected.json + SAMPLES.md 갱신(scripts/make_diagram_samples.mjs).
* tests/diagram.test.js 26개: 샘플 4개의 셀 수·페이지·압축 여부, 압축 왕복, 글 읽기(br, object label), 부모 좌표 누적과 회색 상자, 수정->저장->다시 열기(압축, 비압축, 다중 페이지), 다른 셀 XML 동일, 압축 형태 유지와 고치지 않은 압축 페이지 바이트 동일, 비압축 되돌리기 바이트 동일, html 라벨 수정과 잠금, .xml 판별, mxGraphModel 루트, 거절 사례(DOCTYPE, 다른 루트, 비 UTF-8, 큼, 압축 폭탄, 손상), 악성 drawio SVG 검사, htmlToPlain, 지시문 제거, 악성 SVG 정화(script, foreignObject, on*, href, url(, @import, 전역 CSS), 설정값, 소스에 innerHTML 등 없음, mermaid 11.13.x 고정과 elkjs 부재(package.json, 설치본 의존, node_modules, package-lock, 의존 트리 전체, dist 전체 js), 사전 캐시 제외와 크기 상한(빌드본이 있을 때).

## 라이선스
* 번들에 들어가는 mermaid 지연 조각의 소스맵으로 패키지를 뽑고 @mermaid-js/parser 안에 합쳐진 패키지까지 55개를 `src/assets/licenses/mermaid-bundle.LICENSE`(원문 37묶음)로 수록, `src/common/licenses/index.js` 와 `THIRD_PARTY_NOTICES.md` 갱신.
* `check:licenses` 가 처음엔 2건 실패: khroma(package.json 에 license 필드 없음, 패키지 안 license 파일이 MIT), robust-predicates(Unlicense, mermaid 번들에는 안 들어가고 설치만 됨). 기존 big-integer 와 같은 방식으로 OVERRIDES 에 이유와 함께 기록(둘 다 "오너 확인 필요").
* 한계: @mermaid-js/parser 에 합쳐진 langium, vscode-languageserver-*, chevrotain-allstar, path-browserify 는 설치되지 않아 조회 시점 최신 배포본의 LICENSE 를 넣었고 번들에 쓰인 정확한 버전은 미확인(헤더에 명시).

## 실제 브라우저 확인 (개발 서버 5180 + 빌드본 5181, Claude 브라우저)
* 압축 drawio: 13개 셀 그림(타원, 마름모, 점선, 직각선, 회색 상자, 부모 안 자식) 확인, 마름모 탭 -> 글 고치기 -> 저장 시 `application/vnd.jgraph.mxfile` 1460바이트, 파일 머리가 여전히 압축 `<diagram>` 형태.
* 다중 페이지 선택 목록 3개, 2페이지 5개 셀. hostile.drawio: SVG 요소는 g, rect, text, tspan, path, polygon 만, on*/url(/href 0, 전역 변수 `__pwn` 0, 인라인 script 0.
* Mermaid(빌드본, CSP 적용): flowchart, sequence 정상, syntax_error 는 오류 문구와 앱 정상, hostile.mmd 는 그림은 나오고(지시문 제거) foreignObject 0, on*/href 0, `__pwn` 0, body 배경 불변(themeCSS 무시). click callback 노드를 눌러도 0.
* 탭 전환: 다른 탭으로 가면 SVG 0개, 돌아오면 정상 크기(drawio 523px, mermaid 304px). 편집 모드에서 글을 고치고 미리보기 전환 시 반영, 저장 단추 활성.
* 서비스 워커: 사전 캐시에 mermaid 조각 없음, 사용한 조각(mermaid.core, flowDiagram, sequenceDiagram)만 실행 시 캐시에 저장됨을 확인.

## 한계와 주의
* 실제 draw.io 프로그램이 만든 파일과 오너 개인 파일은 시험하지 않았다(합성 샘플만). 실제 Android WebView 는 미확인.
* drawio: 1차 범위 밖 = 회전, 그림 도형, 도형 모양별 스타일(원통, 구름 등은 회색 상자), 글 위치 세부(labelPosition), 선 라벨의 상대 위치·오프셋(중앙에 놓음), edgeStyle 의 정확한 직각 경로(근사), 그룹 접기, 도형 이동·추가·삭제. `.drawio.svg`, `.drawio.png` 는 열지 않는다(확장자 미지원).
* Mermaid: 모든 다이어그램 종류가 번들에 들어 있어(Vite 가 종류별 조각으로 나눔, 사용 안 한 종류는 내려받지 않음) 처음 열 때 mermaid.core(약 480KB)와 해당 종류 조각만 받는다. 첫 사용은 오프라인이면 실패 문구가 나온다(받아 둔 뒤에는 오프라인 가능). 일부 종류(mindmap, architecture 등)의 외형은 htmlLabels 끔과 SVG 정화기 허용 목록 때문에 본가와 다를 수 있어 flowchart, sequence 만 확인했다. 메인 스레드 렌더라 큰 그래프는 멈출 수 있어 8초 제한과 글 5만 자 제한을 둠(실제로 멈춘 렌더를 끊지는 못하고 오류 화면으로 돌아오는 것).
* package.json 의 mermaid 는 정확히 11.13.0 이다. 보안 공지 확인과 버전 갱신 주기는 별도로 정해야 한다.
* 개발 서버(5180)는 mermaid 를 처음 불러올 때 vite 가 의존성을 다시 최적화하면서 페이지를 한 번 새로 고침한다(개발 환경에서만).
* 이 환경에서 셸 here-doc 이 일부 파일 쓰기에 실패해 도구로 다시 썼다(최종 파일은 시험으로 확인).
