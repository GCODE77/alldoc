# 10단계 EPUB 읽기·글자 수정·저장 구현 보고

작성: Sonnet 구현자 / 2026-12-10 / 커밋·푸시·APK 빌드 안 함, samples_private 건드리지 않음

## 결과
* `npm test`: 250개 중 250 통과 (기존 224 + 신규 26, tests/epub.test.js)
* `npm run build` 성공, `npm run check:licenses` 통과. 새 의존성 없음(jszip 기존, 라이선스 화면·THIRD_PARTY_NOTICES 변경 불필요)
* 번들: epubview 는 지연 로드 청크(첫 화면 번들 영향 없음)

## 구현
* `src/epub/epubmodel.js` (DOM 없음, 노드 시험 가능): container.xml -> OPF(manifest, spine) -> 목차(EPUB3 nav.xhtml 우선, 없으면 EPUB2 toc.ncx. 중첩 depth, #조각 유지). href 는 OPF/nav 기준 상대경로, URL 디코딩(%20), `..` 정리. 장 목록은 spine 순서(xhtml 형식만). 목차 없는 책은 "장 N". 암호화(encryption.xml)는 글꼴 난독화(IDPF, Adobe)만 허용하고 나머지는 DRM 으로 거절. 압축폭탄 검사는 main.js 에서 epub 도 `assertZipSafe` 를 거친 뒤 모델을 연다.
* 문단 모델: 장 XHTML 을 작은 토큰 읽기로 훑어 블록(p, h1-6, li, td, div 등) 안의 글자 조각(text node)을 문단으로 묶는다. head, script, style, svg, math 안 글자는 제외, br 은 공백 한 칸(지우는 수정은 거절). 공백은 하나로 줄여 보여 주고 원본 위치와 매핑한다. 엔티티는 흔한 이름(nbsp, mdash 등)과 숫자 참조를 풀고, 모르는 이름 엔티티와 CDATA 가 든 문단은 잠금(수정 거절).
* 수정: docx 와 같은 방식(replaceMiddle)으로 바뀐 가운데 부분만 조각 안에서 지우고 넣는다. 태그는 한 글자도 바꾸지 않는다. 바뀐 조각만 `& < >` 를 이스케이프해 다시 쓰고(nbsp 같은 엔티티는 글자 그대로 UTF-8 로 쓰이며 XML 은 온전), XML 에서 쓸 수 없는 제어 문자와 줄바꿈은 입력에서 제거한다. 장이 UTF-8 이 아니거나 xml 선언 인코딩이 UTF-8 이 아니면 그 장은 보기만. 6MB 초과 장은 보기 생략.
* 저장: 바뀐 장 파일만 교체. 나머지 항목은 원본 압축 방식을 유지해 JSZip 이 압축된 바이트를 그대로 다시 쓴다(시험에서 압축된 바이트와 압축 방식까지 동일 확인). mimetype 을 맨 앞, 무압축, 확장 필드 없음으로 보장. 수정 없이 저장해도 모든 항목이 동일.
* `src/epub/epubsafe.js` (전용 허용 목록): 책의 CSS, style, link, script, iframe, svg, 이벤트·style 속성은 모두 버리고 허용 태그를 새로 만들어 넣는다. id 는 `epid-` 접두사(앱 id 와 충돌 방지). 링크: http/https/mailto 는 새 창, 책 안 다른 장은 눌러서 장 이동(data 속성), 그 외는 글자만. 그림: zip 항목을 읽어 blob: 주소로 바꾼 것만 표시(png, jpg, gif, webp, bmp, 한 장 10MB, 장당 합계 40MB), 못 바꾸면 `[그림: 대체글]`. 화면 문단과 모델 문단을 글자가 같을 때만 연결해 눌러서 수정할 수 있게 한다.
* `src/epub/epubview.js`: 정보 줄, 목차 버튼(패널, 현재 장 표시), 이전 장/다음 장(44px), 장 위치 표시, 장 본문, 문단을 누르면 아래 글상자에 글자가 들어가고 확인으로 적용(Enter 확인, Shift+Enter 무시). 장을 옮기거나 다시 그릴 때와 dispose 때 blob URL 을 revoke. 뷰어 계약(canSave false + dynamicSave, getSave, getState, dispose)은 docx 뷰어와 같다.
* 갱신: detect.js(epub 확장자, 내용 판별 = mimetype + META-INF/container.xml, hwpx 보다 뒤에 검사, 라벨, 지원 형식 문구), viewers.js(지연 로드), main.js(zip 관문 대상에 epub, 첫 화면 안내 문구), index.html accept, manifest.webmanifest share_target(.epub), AndroidManifest.xml(VIEW, SEND 에 application/epub+zip), style.css.
* 샘플: `scripts/make_epub_samples.mjs` -> samples/epub/ 에 nav3_ko(EPUB3 nav, 한글 4장, 목차 5), ncx2_en(EPUB2 ncx 만, 영어 3장, 목차 4, 공백 든 파일 이름), image3(그림 2개, 3장), hostile(정화 시험) + expected.json. SAMPLES.md 에 표 추가. 글은 모두 직접 지은 합성 문장, 그림은 코드로 만든 PNG.

## 시험(node, tests/epub.test.js 26개)
* 샘플 4개: 장 수, 목차 수, 목차 방식, 첫 장 제목·문단이 expected.json 과 일치, nav 중첩과 ncx %20 경로
* 수정 -> 저장 -> 다시 열기(3개 샘플): 고친 문단만 달라지고 다른 장 문단 전부 동일, 고친 장 외 모든 zip 항목이 압축 푼 내용과 압축된 바이트·방식까지 동일, 고친 장은 태그 열이 원본과 같고 XML 온전(특수문자 `& < > "  ]]>` 포함), mimetype 맨 앞·STORE·확장 필드 0
* 수정 없이 저장 시 전 항목 동일, 엔티티와 em/br 문단 수정, br 걸치는 삭제 거절, 삽입·삭제·이모지, 잠금 문단, script/style/svg/head 제외
* container 없음, spine 비어 있음, DRM 거절과 글꼴 난독화 허용, 비 UTF-8 장 읽기 전용, 목차 없는 책, 그림 읽기 제한, detect(hwpx 와 구분, 확장자 불일치 거부)
* 압축폭탄: 0으로 채운 64MB 장(압축비), 항목 3500개, 선언 크기를 거짓으로 고친 파일을 assertZipSafe 가 모두 거절. 정상 샘플은 통과

## 실제 브라우저 확인 (개발 서버 5180, Claude 브라우저)
* nav3_ko.epub: 장 4개, 목차 5개 표시, 이전/다음 장, 목차 항목으로 이동 후 패널 닫힘, 버튼 높이 44px 실측
* 둘째 장 문단(em, br 포함) 눌러 고침 -> 화면에 반영, 탭에 ●, 저장 시 `application/epub+zip` 4284바이트 다운로드 생성, ● 해제
* hostile.epub: 전역 변수 변화 0, 문서 제목 변화 없음, on*/style 속성 0, 허용 밖 태그 없음(DIV, H1, P, A, SPAN 만), javascript: 링크는 href 제거, 외부 그림은 `[그림: 외부 그림]`, example.invalid 요청 0건, 장 사이 링크로 이동
* image3.epub: 표지·본문 그림이 blob: 주소로 표시(naturalWidth 120, 160), 외부 요청 0건, 장 사이 링크 이동. 360px 안팎 좁은 화면에서 레이아웃 정상

## 한계와 주의
* 눌러서 고칠 수 있는 문단은 화면과 모델의 글자가 같을 때만 연결된다. HTML 파서와 문자열 스캐너 차이로 어긋나는 문단은 보기만 된다(수정 불가 표시 없음).
* 같은 블록 안에 글자 덩어리가 둘 이상 있으면(예: div 안 글, p, 글) 첫 덩어리만 수정 대상으로 연결한다.
* br 을 걸치는 삭제, 모르는 이름 엔티티·CDATA 문단, 비 UTF-8 장은 수정 불가. nbsp 등 엔티티가 든 조각을 고치면 그 조각의 엔티티가 글자 그대로 바뀐다(XML 은 온전).
* 책의 CSS, 글꼴, SVG 표지, 고정 레이아웃은 적용하지 않는다(모양이 원본 리더와 다름). 장 제목은 목차 항목 기준이고 `<title>` 은 읽지 않는다.
* 탭을 여러 개 열면 뷰어 안의 id(ep-body 등)가 중복된다(다른 뷰어와 같은 기존 방식, 탭 pane 안에서만 질의).
* 실제 Android WebView, 실제 전자책 파일(구텐베르크 등), 서비스 워커 사전 캐시 확인은 하지 않았다. 번들 CSP(blob: 이미지 허용)는 vite.config.js 에서 확인만 했고 빌드본 화면 확인은 안 함.
* 메모: 이 환경에서 파일에 쓴 `\uXXXX` 문자열이 실제 문자로 바뀌는 일이 있어 escape 로 되돌렸다(최종 파일은 확인함).
