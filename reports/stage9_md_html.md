# 9단계 마크다운·HTML 구현 보고

작성: Sonnet 구현자 / 2026-12-10 / 커밋·푸시·APK 빌드 안 함, samples_private 건드리지 않음

## 결과
* `npm test`: 224개 중 224 통과 (기존 208 + 신규 16, tests/md_html.test.js)
* `npm run build` 성공, `npm run check:licenses` 통과(배포 의존성 324개)
* dist 에 argparse 코드 없음(검색에 걸리는 것은 라이선스 안내 문구뿐)

## 구현
* markdown-it 15.0.3 (정확히 고정). 의존: mdurl, entities(BSD-2), uc.micro, linkify-it, punycode.js(MIT), argparse 3.0.4(PSF-2.0, bin 전용, 번들 제외, 기존 OVERRIDES 예외 문구에 markdown-it 추가). 번들 증가: 지연 로드 청크 mdview 약 103KB(원본), 첫 화면 번들은 변동 없음.
* `src/md/mdsafe.js` (DOM 없음): html:false, linkify:false. validateLink 가 javascript:/vbscript:/file:/data(그림 아님)를 거절. image 규칙은 data:image 만 `<img>`, 나머지는 `[그림: 대체글]`(http/https 면 링크, 아니면 글자). 결과 문자열을 마크다운 전용 허용 목록으로 한 번 더 통과: pre, code(class language-* 만), hr, table/thead/tbody/tr/th/td(text-align 만), blockquote, ol(start)/ul/li, h1-h6, p, br, em, strong, s, del, a(href http/https/mailto, rel noopener noreferrer, target _blank), img(data:image 만). 형태가 어긋난 `<` 는 글자. 2MB 초과는 미리보기 생략(편집 가능). 기존 sanitize.js 는 건드리지 않음(마크다운은 자체 허용 목록 사용).
* `src/html/htmlsafe.js` (DOM 없음, 토크나이저): script, iframe/frame/object/embed/applet/template 를 내용째, base/link 제거, meta http-equiv 전부 제거(refresh 포함, charset 메타는 유지), 주석 제거, on* 속성 제거, srcdoc 속성 제거, 주소 속성(href, src, action, formaction, xlink:href 등)에서 javascript:/vbscript:/그림 아닌 data: 제거(엔티티, 공백, 제어문자, 대소문자 우회 포함), style 속성의 expression/@import 등 제거. `buildSrcdoc` 가 doctype 바로 뒤 문서 맨 앞에 CSP 메타를 넣는다(파서가 head 첫 자식으로 만듦). iframe: `sandbox=""`, `referrerpolicy="no-referrer"`. 5MB 초과는 미리보기 생략.
* `src/common/srcview.js`: 정보 줄, [미리보기|편집] 분할 버튼(높이 44px 실측), 글상자, 미리보기 영역. 저장은 txt 와 같은 decodeText/encodeText(원본 EOL 유지, UTF-8 저장, CP949/UTF-16 은 안내 표시). 기본은 미리보기. 편집 모드에서는 iframe 을 제거한다. `src/md/mdview.js`, `src/html/htmlview.js` 는 viewers.js 에 지연 로드로 등록(md, html).
* 갱신: detect.js(md, markdown -> md, html, htm -> html, 라벨, 지원 형식 문구), index.html accept, 첫 화면 문구, public/manifest.webmanifest share_target(.md .markdown .html .htm), AndroidManifest.xml(VIEW 에 text/markdown, text/html, SEND 에 text/markdown. 웹 공유 대상 SW 는 확장자 필터가 없어 수정 불필요), 라이선스 화면(src/common/licenses/index.js, markdown-it-bundle.LICENSE), THIRD_PARTY_NOTICES.md, style.css.
* 샘플: samples/md 3개, samples/html 3개(악성 각 1개), SAMPLES.md 에 표 추가.

## 시험(node)
열기 수정 저장 재열기 일치 6개 샘플(수정 없이 저장하면 원본 바이트와 동일, CRLF 유지), 확장자 판별과 내용 불일치 거부, 마크다운 렌더(코드 블록, 표 정렬, 인용, 수평선, 목록, 링크), 악성 마크다운(script, on*, javascript:, 외부 그림 0), 허용 목록 통과기, 큰 파일 상한, HTML 악성 샘플 제거 통계, 우회 17종(엔티티, 따옴표 없음, 슬래시, 대소문자, 공백/개행), CSP 메타 위치, 미리보기 전처리가 저장 바이트에 영향 없음.

## 실제 브라우저 확인 (Claude 브라우저, 개발 서버 5180 + 빌드본 5181 로 CSP 가 있는 상위 페이지)
* malicious.html 열기: 제목이 "악성 HTML 시험(보이면 정상...)" 그대로(스크립트 미실행), 상위 문서 title/전역 변수 변화 없음, 상위 `securitypolicyviolation` 0건, 네트워크 기록에 example.invalid 요청 0건(외부 그림은 깨진 그림 아이콘으로만 표시).
* 전처리를 거치지 않은 원본 악성 HTML 을 CSP 메타 + sandbox="" iframe 에 그대로 넣어도 요청 0건, 상위 변화 없음, iframe 내부 접근 불가(null). 즉 최종 방어선 2겹이 단독으로도 작동한다.
* 빌드본(상위 CSP 있음)에서도 srcdoc iframe 이 열리고 style 이 적용되며(제목 빨강), 외부 요청 0건.
* basic.md: pre code 1, table 1(th 3), blockquote, hr 렌더. 편집 모드 전환, 글자 추가 시 저장 버튼 활성화, 미리보기에 반영. malicious.md: DOM 에 script 0, on* 속성 0, javascript: href 0, img 는 data:image 1개뿐.

## 한계와 주의
* HTML 전처리는 토크나이저라 브라우저 파서와 100% 같지 않다(최선 노력). 실행 차단의 근거는 CSP + sandbox. 계획서가 요구한 `npm run test:e2e` 자동화는 만들지 않았고, 브라우저 확인은 수동 절차로 한 번 수행했다. 실기기 Android WebView 확인은 못 했다.
* 외부 이미지는 CSP 로 막히며 깨진 그림으로 보인다. 링크(a href)는 sandbox 때문에 눌러도 이동하지 않는다.
* 마크다운: 작업 목록(체크박스), 각주, 마크다운 안의 mermaid 는 지원하지 않는다(markdown-it 기본 문법만). 상대 경로 링크는 href 를 버리고 글자만 남는다.
* 저장은 UTF-8(BOM 없음)로 통일되어 BOM 이 있던 원본은 BOM 이 사라진다(txt 뷰어와 같은 규칙).
* 개발 서버 첫 markdown-it 로드 때 vite 가 의존성 최적화로 페이지를 한 번 다시 불러온다(개발 서버 한정).
* 오너 확인 대상: argparse(PSF-2.0) 예외 사유에 markdown-it 추가. 브라우저 시험 중 5181 의 낡은 서비스 워커 캐시를 지웠다(시험 환경만).
