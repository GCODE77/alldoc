# plan_v2.md 적대적 검토

대상: plan_v2.md (수정하지 않음). 검토일 2026-12-10.
확인 방법: npm 레지스트리(registry.npmjs.org)에서 mermaid·roughjs·markdown-it과 의존 패키지의 license 필드와 dependencies를 직접 조회. src/main.js, src/common/sanitize.js, viewers.js, vite.config.js(CSP, 서비스 워커 미리 캐시)를 읽음.
확인하지 못한 것: 실제 번들 크기(빌드 안 함), WebView의 srcdoc·CSP 상속 동작(실기기 미시험), 실제 xmind·drawio 파일.

## 요약

높음 7건, 중간 13건, 낮음 5건.

## 높음

1. [높음] mermaid 12.x 는 elkjs(EPL-2.0 OR GPL-3.0-or-later)를 의존성으로 끌고 온다. 정책 위반.
   - 근거: 레지스트리 기준 mermaid 12.0.0 과 12.4.1(최신) 의 dependencies 에 elkjs ^0.12 가 있고 elkjs license 는 "EPL-2.0 OR GPL-3.0-or-later" 이다. mermaid 11.4.1, 11.12.0, 11.13.0 에는 elkjs 가 없다(10.9.3 에는 있다). mermaid 자체(MIT)와 plan 2절 49번의 "MIT" 표기만 보면 통과처럼 보이나, 의존 트리가 정책(MIT/Apache/BSD/ISC만)을 깬다. EPL-2.0 은 정책 목록에 없고 GPL 은 금지다.
   - 수정: mermaid 를 11.13.x 로 정확히 고정(^ 쓰지 않음)하거나, 12.x 를 쓰려면 vite resolve.alias 로 elkjs 를 빈 모듈로 바꾸고 번들 산출물에 elk 문자열이 없는지 확인한다. 3단계 이전에 `npm ls --all` 로 전체 license 를 뽑아 허용 목록과 대조하는 스크립트를 12단계 통과 기준에 넣는다.

2. [높음] 나머지 의존성 license 사실이 plan 에 빠져 있다(plan 은 "mermaid MIT, roughjs MIT, markdown-it MIT" 만 적음). 레지스트리로 확인한 결과는 다음과 같다.
   - roughjs 4.6.6: MIT. 의존(hachure-fill, points-on-path, points-on-curve, path-data-parser)은 레지스트리 license 를 개별 조회하지 않았다. 정책 대조 전에 확인이 필요하다.
   - mermaid 11/12 의존: d3 ISC, d3-sankey BSD-3, cytoscape·cose-bilkent·fcose MIT, katex MIT, dagre-d3-es MIT, chevrotain Apache-2.0, @upsetjs/venn.js MIT, es-toolkit MIT, @braintree/sanitize-url MIT. 이 항목들은 정책 통과다.
   - dompurify 3.5.1: "(MPL-2.0 OR Apache-2.0)". 정책상 Apache-2.0 쪽을 선택한다고 THIRD_PARTY_NOTICES.md 에 명시해야 한다. 지금은 암묵적이다.
   - markdown-it 14.x/15.x: MIT 이지만 의존 argparse 가 14.x 는 ^2 (Python-2.0), 15.x 는 ^3 (PSF-2.0)이다. 둘 다 정책 목록 밖이다. argparse 는 markdown-it 의 bin/CLI 전용이라 브라우저 번들에는 들어가지 않을 가능성이 높지만, plan 은 이를 확인하지 않았다.
   - 수정: 번들 산출물(dist)에 argparse 문자열이 없음을 grep 으로 확인하고, THIRD_PARTY_NOTICES.md 에 "argparse 는 설치되나 번들·배포에 포함되지 않음" 을 적는다. 라이선스 검사 스크립트는 devDependency 와 배포 번들을 구분해서 본다. 또는 의존이 없는 markdown 파서로 대체한다.

3. [높음] mermaid securityLevel 과 입력 한도가 plan 에 전혀 없다.
   - 근거: 49번은 "지연 로드, 코드 편집+미리보기" 만 있다. 남의 .mmd 파일을 여는 앱이므로 `securityLevel:'strict'` 를 명시하지 않으면 기본값에 의존한다. 'loose' 는 클릭 콜백과 HTML 라벨을 허용하고, 'sandbox' 는 iframe 을 만드는데 현재 CSP(default-src 'self' 로 frame-src 도 'self')와 충돌할 수 있다.
   - 추가로 `%%{init: ...}%%` 지시문으로 themeCSS 같은 항목은 문서가 바꿀 수 있다. style-src 'unsafe-inline' 이 켜져 있어 CSS 주입은 막히지 않는다(img-src 제한 덕에 외부 전송은 막히지만 화면 위장은 가능). 거대한 그래프로 메인 스레드가 멈추는 문제도 있다(mermaid 는 DOM 측정이 필요해 Worker 에서 못 돌린다).
   - 수정: initialize 에 `securityLevel:'strict', startOnLoad:false, maxTextSize:50000, maxEdges:500, htmlLabels:false`(foreignObject 회피)를 고정하고, 단계 12 통과 기준에 "악성 .mmd 샘플(click 콜백, <img onerror> 라벨, themeCSS 지시문, 엣지 5000개)에서 스크립트 실행 0, 5초 안에 오류 표시로 복귀" 를 넣는다. 결과 SVG 는 mermaid 가 돌려준 문자열을 그대로 innerHTML 에 넣지 말고 DOMPurify(svg 프로파일)나 DOMParser 후 요소 화이트리스트를 한 번 더 통과시킨다. mermaid 버전은 정확히 고정하고 보안 공지를 갱신 주기에 넣는다.

4. [높음] mermaid 지연 로드 청크가 서비스 워커 미리 캐시(precache)에 전부 들어간다. 설치 용량·오프라인 정책 파괴.
   - 근거: vite.config.js 는 dist 의 모든 파일을 미리 캐시 대상으로 삼고 rhwp wasm 만 예외로 뺀다. mermaid 는 unpackedSize 가 61MB(11.4.1)~131MB(12.4.1)이고 빌드 후에도 diagram 별 수십 개 청크, katex 글꼴, cytoscape, 그리고 d3 일부가 생긴다. 지연 로드(dynamic import)라는 사실은 precache 목록에 영향이 없다. plan 의 "300KB 이하(gzip)" 는 초기 번들만 말해 이 문제를 못 잡는다.
   - 수정: 서비스 워커 precache 제외 규칙에 mermaid 청크(파일명 접두어 고정, rollup manualChunks 로 `vendor-mermaid-*` 이름 부여)를 추가해 rhwp 처럼 첫 사용 때 캐시한다. 통과 기준에 "precache 총량 N MB 이하(현재 값 + 허용 증가량을 숫자로)", "APK 크기 증가 M MB 이하" 를 넣는다. 사용하지 않는 다이어그램 종류(sankey, venn, mindmap, architecture 등)는 가능하면 번들에서 제외한다.

5. [높음] 탭 구조(42번)가 숨긴 컨테이너를 유지하는데, mermaid 와 SVG 측정이 숨김 상태에서 깨진다.
   - 근거: mermaid 는 getBBox/레이아웃 측정이 필요하다. display:none 컨테이너에서 렌더하면 크기 0 으로 그려진다. drawio·마인드맵·화이트보드도 SVG 크기·스크롤·줌 상태를 직접 측정하면 같은 문제다. 또 탭 6개를 전부 DOM 에 유지하면 한글(WASM)·PDF 캔버스·큰 SVG 가 동시에 메모리에 있다.
   - 수정: 뷰어 계약에 `onShow()/onHide()` 를 추가해 숨김 중 렌더를 보류하고 보일 때 렌더하게 한다. 비활성 탭에서는 PDF 캔버스·SVG 를 해제하고 편집 상태(문자열)만 보관하는 "휴면" 정책을 둔다. 단계 8 통과 기준에 "비활성 탭에서 mermaid·마인드맵 렌더 후 전환했을 때 크기 정상" 을 추가한다.

6. [높음] HTML 미리보기(45번)의 보안 설명이 부정확하고 시험 방법이 비현실적이다.
   - 근거: (a) "외부 이미지 로드는 CSP로 차단" 은 부모 문서의 CSP 가 srcdoc iframe 에 상속될 때만 성립한다. 부모 CSP 는 meta 태그로 주입되며(vite.config.js), 상속·WebView 동작은 실기기 미확인이다. (b) 샌드박스에서 `<meta http-equiv=refresh>`, `<base>`, `<link rel=stylesheet>`, `<form>` 은 막히지 않는 경로가 있을 수 있다. CSS 만으로도 화면 위장(전체 화면 덮기 피싱 UI)은 가능하다. (c) 통과 기준 "실행 0건(시험으로 확인)" 은 측정 방법이 없다. 기존 시험은 `node --test` 이고 node 에는 iframe sandbox 가 없다. jsdom 으로는 sandbox·CSP 상속을 검증할 수 없다.
   - 수정: srcdoc 안에도 직접 `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">` 를 첫 줄로 강제 삽입한다(사용자 HTML 앞, 사용자 HTML 의 meta/base 는 제거). sandbox 는 빈 값 유지(allow-same-origin 금지)하고 referrerpolicy=no-referrer 를 추가한다. 시험은 실제 브라우저(Playwright 또는 Chrome DevTools 자동화)로 "script 태그, onerror, javascript: 링크, meta refresh, form submit, `<img src=https://...>` 각각에서 부모 변수 변경·네트워크 요청 0" 을 securitypolicyviolation 이벤트 개수와 네트워크 로그로 자동 판정하고, 이 시험을 npm test 와 별도 `npm run test:e2e` 로 만들어 14단계 통과 기준에 넣는다. 실기기 Android WebView 에서 1회 수동 확인도 기록한다.

7. [높음] SVG 주입 방어가 plan 에 없다(마인드맵, drawio, 화이트보드, mermaid 출력이 모두 SVG 를 만든다).
   - 근거: 문서의 글(노드 제목, 셀 value, text 요소), 색(style 문자열 fillColor, stroke), 링크(excalidraw link, drawio link/image 스타일)가 파일 내용이다. innerHTML 로 SVG 문자열을 조립하면 `</text><script>` 와 `onload` 로 즉시 XSS 다. CSP 가 inline script 를 막아 주지만 이는 마지막 방어선이어야지 유일한 방어선이면 안 된다. drawio 의 html=1 라벨은 실제 HTML 이고, 값(value)을 foreignObject 에 넣으면 주입 통로다. 기존 sanitize.js 는 SVG 를 모른다.
   - 수정: 모든 SVG 는 `document.createElementNS` + `setAttribute` + `textContent` 로만 만든다(문자열 조립·innerHTML 금지, ESLint no-restricted-syntax 또는 코드 검색 시험으로 강제). 색은 `^#[0-9a-fA-F]{3,8}$|^(rgb|hsl)a?\([0-9.,%\s]+\)$|^[a-z]+$` 만 허용하고 `url(` 은 거부. 링크는 http/https/mailto 만. drawio html=1 라벨은 태그를 제거한 평문으로만 표시하고(편집도 평문) 구조는 보존. 통과 기준에 "악성 샘플(제목에 `</text><script>`, `"onload=`, 색에 `url(javascript:)`)에서 DOM 에 script·on* 속성·외부 URL 0개" 를 자동 시험으로 넣는다.

## 중간

8. [중간] drawio 압축 방식 설명이 틀렸다(48번 "base64+inflate").
   - 사실: `<diagram>` 안 압축 데이터는 XML → encodeURIComponent → raw deflate(zlib 헤더 없음) → base64 순서다. 풀려면 base64 → raw inflate → decodeURIComponent 이다. "inflate" 를 zlib 로 구현하면 모두 실패한다. 또 한 파일에 `<diagram>` 이 여러 개(여러 페이지)일 수 있고, 루트가 `<mxfile>` 이 아니라 `<mxGraphModel>` 인 파일, 그리고 .drawio.svg·.drawio.png 도 존재한다.
   - 수정: 'deflate-raw' 지원 여부(안드로이드 WebView 의 DecompressionStream)를 확인하고 없으면 fflate(MIT)를 쓴다. 통과 기준 샘플에 "다중 페이지, 압축/비압축, 루트가 mxGraphModel" 을 명시한다. 저장 시 압축 diagram 은 압축 형태를 유지할지 비압축으로 바꿀지 정하고(비압축 저장은 drawio 가 읽는다) 시험한다.

9. [중간] drawio 렌더 가정이 단순하다. 그룹/컨테이너는 자식 좌표가 부모 기준 상대 좌표이고, 선(edge)은 source/target 연결과 waypoints, edge label 의 상대 위치가 있다. 회전, swimlane, 도형 스타일(shape=...), 이미지 도형(스타일 `image=`)이 많다. "사각형·타원·선·글만" 이라면 부모 좌표 누적, 선의 끝점 계산 규칙이 빠져 있다. 수정: 1차 범위를 "부모 오프셋 누적, 직선 + waypoints, 중앙 라벨" 로 정확히 적고 못 그리는 것은 회색 상자 + 이름으로 하되 선 연결 불가 시 표시한다. 또 value 수정은 html=1 이면 평문으로만 수정(주 7번)하고 원본 HTML 태그를 지우지 않는 규칙을 정의한다.

10. [중간] xmind 형식 설명이 부정확하다(47번).
   - 사실: 2020 이후 XMind(Zen/2020+)는 content.json 이고, XMind 8 이하는 content.xml 이다. "2018 이전" 이라는 연도는 근거가 약하고, 새 형식 파일에도 호환용 content.xml 이 같이 들어 있는 경우가 있어 "content.xml 이 있으면 구형" 으로 판정하면 오판한다. content.json 은 시트 배열 > rootTopic > children.attached[]/detached[]/summary 등이며 노트, 라벨, 마커, 관계선(relationships), 경계(boundaries), 이미지(resources/) 를 가진다. 가지 추가 시 id 생성 규칙, 접힘 상태도 필요하다.
   - 수정: 판정 순서를 "content.json 우선, 없을 때만 content.xml(보기 전용)" 로 적고, 모르는 필드는 원본 객체를 그대로 보존(spread) 한다는 시험을 추가한다. 가지 수 일치의 기준을 "attached 만 센다 / detached·summary 도 센다" 로 정의한다(현재 "가지 수 원본과 일치" 는 해석이 갈린다).

11. [중간] FreeMind .mm 와 OPML 설명이 빠졌다.
   - .mm: 루트가 `<map version=...>`, 노드는 `<node TEXT ID POSITION FOLDED>` 이다. 서식 있는 노드는 TEXT 속성 대신 `<richcontent TYPE="NODE"><html>` 이고, icon·edge·cloud·arrowlink·attribute 요소와 Freeplane 확장도 있다. 글 수정을 TEXT 속성만 대상으로 하면 richcontent 노드가 읽히지 않는다. position=left/right 로 가지 방향이 정해진다.
   - OPML: 노드는 `<outline text=... _note=... type=... xmlUrl=... />` 이다. 마인드맵이 아니라 개요라 "그림 보기" 의 의미가 다르다. text 속성에 HTML 엔티티가 들어간다.
   - 공통: DOMParser XML 모드는 `&nbsp;` 같은 HTML 엔티티가 있으면 파싱 오류를 낸다(EPUB 장 문서도 마찬가지). DOCTYPE 에 선언된 내부 엔티티 폭발(billion laughs) 가능성이 있다.
   - 수정: DOCTYPE/ENTITY 선언이 있으면 거부, 입력 크기 상한(예: 5MB), 파싱 오류 시 읽기 전용 + 원본 보존 안내를 규칙으로 쓴다. 통과 기준 "가지 수" 를 형식별 정의(richcontent 노드 포함 여부)로 명시한다.

12. [중간] EPUB 수정·저장 규칙이 부족하다(46번, 10단계).
   - 사실: OPF 위치는 META-INF/container.xml 의 rootfile 에서 찾고, spine 의 idref 는 manifest 를 거쳐 href 가 되며 OPF 기준 상대경로·URL 인코딩이다. 목차는 EPUB3 nav.xhtml 과 EPUB2 toc.ncx 두 가지다. 장 문서는 XHTML 이라 XML 파서로 읽으면 `&nbsp;` 같은 엔티티에서 실패하는 파일이 있다(HTML 파서는 serialization 이 달라진다). 장 안의 이미지는 zip 안의 상대경로이고 기존 sanitize.js 는 data:image 만 허용하므로 그림이 전부 사라진다. SVG 표지, CSS(전부 버림), 고정 레이아웃, 암호화 글꼴(encryption.xml), DRM 도 있다. 외부 CSS 를 버리면 보이는 모양이 크게 달라진다.
   - 통과 기준 "다른 항목 바이트 동일" 은 모호하다. JSZip 은 압축 항목을 다시 압축하므로 압축된 바이트는 달라질 수 있다. "압축 해제한 내용이 동일" 로 바꿔야 한다. "mimetype 맨 앞·무압축" 은 JSZip 에서 파일 추가 순서와 compression: 'STORE' 지정이 필요하며 generateAsync 의 platform 옵션과 확장 필드 영향도 있다.
   - 수정: 계획에 (a) 목차 두 방식, (b) 엔티티 처리 방식, (c) 이미지는 zip 안 항목을 읽어 data URL 로 변환하여 sanitize 에 넘기는 방식과 크기 한도, (d) 수정 대상 범위(텍스트 노드만, 인라인 태그 경계 넘는 편집은 금지), (e) 수정한 장 외에는 항목을 압축 해제한 내용이 같음을 시험, (f) 암호화 EPUB 은 읽기 전용 거부를 적는다. 공개 도메인 샘플은 EPUB2 와 EPUB3 각 1개 이상을 넣는다.

13. [중간] 화이트보드(G, 50번) 모델 이해가 부족하다.
   - 사실: .excalidraw 는 JSON `{type:"excalidraw", version:2, elements, appState, files}` 이고 요소 타입에 rectangle, diamond, ellipse, arrow, line, freedraw, text, image, frame, embeddable, iframe 등이 있다. 도형 안의 글은 별도 text 요소(containerId)이고 도형은 boundElements 로 그것을 참조한다. 도형을 이동하면 바인딩된 글, 화살표(startBinding/endBinding)도 같이 갱신해야 한다. 글을 바꾸면 text, originalText, width, height 가 같이 바뀐다(글꼴 크기·폰트(Virgil 등)는 번들하지 않으면 측정이 달라진다). isDeleted:true 요소는 건너뛰되 보존해야 한다. 편집 시 version, versionNonce, updated 를 갱신하는 규칙이 있다. 같은 groupIds 로 묶인 요소는 같이 움직인다. 펜 그리기는 freedraw 의 points(요소 기준 상대 좌표) 규칙이 있다.
   - 수정: 1차 범위를 "단독 도형 이동 시 바인딩된 글·화살표 끝점 재계산, 그룹 이동" 으로 구체화하거나 "바인딩된 도형은 이동 불가 + 안내" 로 줄이고 그 결정을 통과 기준에 넣는다. 통과 기준 "요소 수 일치" 에 isDeleted 포함 여부를 명시하고, 수정 후 모르는 필드가 그대로 남았는지(요소 단위 deep-equal)를 시험한다. 또한 펜 입력은 touch-action:none 이 필요하고 탭 가로 스크롤·페이지 스크롤과 충돌하므로 단계 8·13 에서 시험 항목에 넣는다.

14. [중간] 마크다운 미리보기에서 기존 sanitize.js 를 그대로 쓰면 결과가 깨진다(44번).
   - 근거: sanitize.js 의 ALLOWED 에는 PRE, CODE, HR, DEL, INPUT(작업 목록)이 없다. 허용하지 않는 태그는 글자만 남기므로 코드 블록이 평문으로 합쳐지고, 이미지는 data:image 만 허용이라 일반 마크다운 이미지(상대·http 경로)가 전부 사라진다. 링크 규칙도 markdown-it 의 validateLink 와 이중이다.
   - 수정: ALLOWED 에 PRE, CODE, HR, DEL, 필요 시 class 제한 허용을 추가하는 변경을 계획에 포함하고, 마크다운 통과 기준에 "코드 블록, 표, 작업 목록, 이미지(허용 안 됨 표시) 렌더 정상" 샘플을 추가한다. markdown-it 는 `html:false`(기본), `linkify` 옵션을 명시하고, 큰 파일에서 파서가 멈추지 않도록 크기 상한을 둔다. 마크다운 안에 mermaid 코드 블록은 이번 범위 밖임을 명시한다.

15. [중간] CSP 와 mermaid·인라인 스타일 관계가 계획에 없다.
   - 현재 CSP: script-src 'self' 'wasm-unsafe-eval', style-src 'self' 'unsafe-inline', img-src 'self' data: blob:. mermaid 는 SVG 안에 `<style>` 과 style 속성을 쓰므로 현재 CSP 에서 동작할 가능성이 높지만, 반대로 `unsafe-inline` 이 켜져 있으면 CSS 주입(주 3번)과 데이터 노출 위험이 있다. 또 mermaid(특히 katex, dompurify, d3 일부)는 상황에 따라 `new Function`/eval 류를 쓰는 코드 경로가 있을 수 있어(전부 확인하지 못함) 'unsafe-eval' 이 필요해지면 보안이 크게 후퇴한다. frame-src 는 default-src 'self' 로 fallback 하므로 sandbox iframe 은 srcdoc 에서 별도 시험이 필요하다.
   - 수정: 12단계 첫 작업을 "mermaid 를 현재 CSP 에서 렌더하고 콘솔의 CSP 위반 0건 확인, unsafe-eval 추가는 금지" 로 두고 위반이 생기면 해당 다이어그램 종류를 비활성화한다. 통과 기준에 "CSP 변경 없이 통과" 를 넣는다.

16. [중간] 메모리·크기 한도가 임의의 숫자이고 측정 방법이 없다(43번).
   - 근거: "합계 문서 크기 300MB" 는 파일 크기 합이지 메모리 사용량이 아니다. 한글(WASM 29MB 로드 + 파싱 후 객체)과 PDF 는 파일 크기의 수 배~수십 배를 쓰고, 작은 .excalidraw JSON 이 base64 이미지를 포함해 수십 MB 가 될 수 있다. 탭 6개 상한은 있으나 형식별 가중치가 없다. 또 "실기기 미확인" 이라 적었으나 통과 기준에 실기기 항목이 없다.
   - 수정: 형식별 비용 가중치(예: hwp/pdf 5x, 나머지 2x)를 두고 합계가 한도를 넘으면 가장 오래된 비활성 탭을 휴면시키는 규칙을 쓴다. 단계 14 통과 기준에 "저사양 실기기(RAM 4GB 이하)에서 한글 + PDF + 나머지 4탭 열기·전환 시 앱 종료 0회" 같이 측정 가능한 항목을 넣는다. 안드로이드 WebView 는 메모리 부족 시 프로세스를 죽이므로 탭 상태 자동 임시 저장(복구)도 검토한다.

17. [중간] 단계 순서에 문제가 있다.
   - (a) 보안 공통 모듈(SVG 안전 빌더, XML 안전 파서(DOCTYPE 거부, 크기 한도), 색/URL 검증)이 어느 단계에도 없다. 9~13단계가 각자 만들면 불일치가 생긴다. 8단계(탭)와 9단계 사이에 "공통 기반" 단계를 넣어라.
   - (b) 라이선스·번들 영향 확인(주 1, 2, 4번)이 구현 뒤에 오면 되돌리기 비용이 크다. 구현 전 단계 0 으로 이동한다.
   - (c) 탭(8) 이 6개 형식 동시 열기를 통과 기준으로 삼는데 그 시점에 새 형식 5종이 아직 없다. 8단계 기준은 "기존 6종(txt, pdf, xlsx, hwp(x), docx, pptx) 동시 열기" 로 하고 새 형식 포함 시험은 14단계로 넘겨야 한다. 현재 문장 "6개 형식 동시 열기" 는 기존 형식 6개인지 모호하다.
   - (d) 각 단계 끝마다 릴리즈(v1.6.0~)는 한 형식씩 나가는 부분 기능 릴리즈다. 보안 시험(주 6, 7번)이 전체 완료 전에는 없는 상태로 릴리즈될 수 있다. 보안 공통 시험을 해당 형식 단계의 통과 기준으로 넣어라.

18. [중간] 서비스 워커·공유로 열기 흐름과 탭 연동이 빠졌다. main.js 는 `current` 단일 변수와 공유로 받은 파일 한 개 흐름을 전제로 한다(19, 107, 124, 172, 252행 등). 탭 전환 시 저장 버튼 상태(btnSave), 더티 표시, 업데이트 알림, 뒤로가기(Android 백 버튼), 앱 종료 시 미저장 확인이 전부 탭 단위가 되어야 한다. 수정: 단계 8 통과 기준에 "백 버튼, 앱 백그라운드 복귀, 같은 파일을 두 번 열 때(같은 탭으로 이동할지 새 탭인지) 동작" 을 추가한다. 같은 파일 중복 열기 정책이 없으면 저장이 서로 덮어쓴다.

19. [중간] 통과 기준 일부가 측정 불가이거나 모호하다. 모음.
   - "샘플 각 3개 열기·수정·저장·다시 열기 일치" (9단계): "일치" 의 비교 방법(문자열 동일, 정규화 후 동일 등)이 없다.
   - "가지 수 원본과 일치"(11), "요소 수 일치"(13), "다른 셀 XML 동일"(12): 계산 규칙과 비교 방식(속성 순서·공백 정규화 여부)이 없다. XML 재직렬화는 속성 따옴표, 자기닫힘 태그, 공백이 달라질 수 있어 "동일" 이 거짓 실패하거나(원문 보존 못함) 거짓 성공할 수 있다.
   - "Mermaid 3개 미리보기" (12): 성공의 정의가 없다. 구문 오류 샘플에서 오류 표시 후 앱이 살아 있는가가 중요하다.
   - "기존 테스트 186 전부 통과" 는 좋지만 새 형식 시험 수 하한이 없다.
   - "브라우저로 형식별 화면 확인" (14): 사람 눈 확인이다. 화면 비교 기준이 없다.
   - "1차 웹 번들 증가 300KB 이하(gzip)" (52): 기준 시점(현재 dist)과 측정 명령이 없다. markdown-it 단독이 gzip 으로 수십 KB 이고, drawio·excalidraw·xmind 직접 구현 코드까지 합치면 빠듯할 수 있다.
   - 수정: 각 기준에 비교 함수(정규화 규칙), 숫자, 측정 명령(예: `npm run build` 후 gzip 크기 스크립트), 시험 파일 수 하한을 적는다.

20. [중간] 직접 구현 범위의 규모와 일정이 낙관적이다. drawio 렌더러, excalidraw 렌더러(바인딩·이동·펜), 마인드맵 3형식 편집(추가·삭제), EPUB 편집을 각각 "Sonnet · high" 한 단계로 잡았다. 외부 라이브러리를 쓰지 않는 선택(46, 47, 48, 50번)은 번들엔 유리하나 호환 버그가 전부 자체 책임이 된다. 수정: 각 단계에 "1차 범위 밖" 목록과 실패 시 후퇴안(읽기 전용 + 원본 보존)을 명시하고, 읽기 전용 출시를 먼저, 편집을 다음 릴리즈로 나누는 것을 허용한다.

## 낮음

21. [낮음] "Hamlet = HTML" 해석은 근거가 약하다. 한글 맥락이면 HWPML(.hml, 한컴 XML 문서)이나 다른 도구일 가능성도 있다. plan 에 오너 확인 문구가 있어 그대로 진행되겠지만, 확인 전 HTML 단계(9)를 진행하는 위험은 작다(마크다운과 함께라 구현 비용이 낮음). 수정: 릴리즈 노트에 "Hamlet 은 HTML 로 해석" 을 적고, 오너 확인을 14단계 이전으로 당긴다.

22. [낮음] roughjs 는 "선택" 으로 적혀 있다. 도입하면 손그림 모양이 seed 와 roughness 에 의존해 원본 Excalidraw 와 모양이 일치하지 않을 수 있고(버전 차이), 번들 증가(약 20KB 안팎, 측정 안 함)가 있다. 수정: 1차에서는 제외하고 단순 선으로 그리며, 도입 시 요소의 seed 를 쓰고 버전을 고정한다고 적는다.

23. [낮음] 샘플 정책(51번 아래)은 "직접 만든 합성 파일 또는 공개 도메인" 이다. 구텐베르크 EPUB 은 미국 외에서 저작권이 남을 수 있고 파일마다 Project Gutenberg 라이선스 문구가 있다. drawio·excalidraw·mermaid 공개 예제는 라이선스가 다양하다. 수정: 합성 파일 위주로 하고, 공개 도메인 파일은 출처와 근거를 samples/README 에 기록한다.

24. [낮음] 접근성과 360px 시험이 탭에만 있다. 새 뷰어(SVG 캔버스)의 터치 확대·축소, 키보드 대체 편집, 글자 크기 설정이 계획에 없다. 수정: 새 뷰어 공통 기준으로 "핀치 줌, 360px 폭에서 가로 넘침 없음, 텍스트 편집은 입력 필드로" 를 한 줄 추가한다.

25. [낮음] 변경 기록·승인 게이트: "반박 검토 반영 후 오너 사전 위임으로 진행" 이라고 적었으나 이 검토 결과 반영 여부를 기록하는 칸이 없다. 수정: 5절 변경 기록에 검토 항목별 반영/거절 사유를 남기게 한다.
