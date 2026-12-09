# 6단계 독립 검증 지적 수정 보고 (2026-12-09)

검증 환경: 빌드한 dist를 vite preview(5181)로 띄워 확인. 수정 후 npm test 140/140, 빌드 성공(캐시 203개 9,255,122 B).

## 중요 1. share-target 출처 검사, 크기, 개수
| 항목 | 결과 |
|---|---|
| cross-site 거절 시험 | 통과. 다른 출처 페이지(127.0.0.1:5183)가 자동 제출한 POST가 403 "blocked"로 거절되고 공유 캐시에 저장 0건. 수정 전에는 같은 시험에서 파일이 저장되어 앱이 열었다(실측) |
| 50MB 초과 | 통과. 51MB 파일은 ?share=toobig 로 이동, 오류 화면 "파일이 너무 큽니다(최대 50.0 MB)", 저장 0건 |
| 파일 2개 | 통과. ?share=multi, 오류 화면 "파일은 한 번에 1개만 열 수 있습니다" |
| 파일 없음 | 통과. ?share=empty |
| 같은 출처 정상 공유(xlsx) | 통과. 열리고 보관분 삭제(남은 0건) |

중요한 실측 사실: 서비스 워커에서는 Sec-Fetch-Site 헤더가 보이지 않는다(이 브라우저에서 요청 헤더 전체를 기록해 확인, sec-fetch 계열 없음). 그래서 지시한 Sec-Fetch-Site 검사만으로는 cross-site 를 막지 못했다. 대신 보이는 Origin 헤더와 referrer 로 거른다. 규칙: Sec-Fetch-Site 가 보이면 none, same-origin 만 허용(보이지 않으면 이 검사는 건너뜀), Origin 이 있으면 앱 자신의 출처만 허용(null 도 거절, 격리 iframe 으로 만들 수 있어 우회로가 됨), referrer 가 있으면 앱 출처만 허용.
미확인(폰 확인 필요): 안드로이드 OS 공유 시트가 보내는 POST에 Origin 이나 referrer 가 붙는지 모른다. 붙으면 이 규칙이 정상 공유도 거절한다(거절돼도 아무것도 저장되지 않고 열기 버튼으로 직접 열 수 있음). 이 규칙이 정상 공유를 막으면 완화 방법은 오너 결정이 필요하다.

## 경미
* 열지 못한 공유 파일 캐시 삭제: 보관 항목에 저장 시각을 넣고, 앱이 시작될 때 이번 id 를 뺀 항목 중 10분 지났거나 시각이 없는 것을 지운다. 시험: 20분 된 항목은 삭제, 방금 항목은 유지.
* 형광펜 수평 끌기: 높이가 화면 14px 미만이면 14px(가운데 기준)로 만든다. 끄는 중 표시도 같은 높이. 시험: 수평 끌기 1건 생성(높이 14px). 너비 4px 미만(세로 끌기, 단순 터치)은 기존대로 만들지 않음. 1단계 샘플 시험(npm test)은 그대로 통과.
* PPT 첫 확인 클릭 미반영: 원인을 모른다. 같은 조작을 10회(합성 클릭, 입력 이벤트 포함) 반복해도 10/10 반영되어 재현하지 못했고, 수정 후 5/5. 사용자 코드를 읽고 세운 가설만 있다: 실제 폰에서 확인 누르는 순간 입력칸이 포커스를 잃어 키보드가 접히고 배치가 밀리면 첫 누름이 빗나갈 수 있다. 이에 대한 방어 수정만 했다(확인, 취소 누르는 동안 입력칸 포커스 유지). 가설 검증과 폰 재현은 못 했다(미확인).
* CSP 메타 태그: 빌드본(dist/index.html)에만 넣었다(개발 서버는 HMR 때문에 제외). 내용: default-src 'self', script-src 'self' 'wasm-unsafe-eval', style-src 'self' 'unsafe-inline', img-src 'self' data: blob:, font-src 'self' data:, connect-src 'self' data: blob:, worker-src 'self' blob:, object-src 'none', base-uri 'self', form-action 'self'. 확인: dist 로 4형식 열기와 저장이 모두 성공하고 CSP 위반 이벤트 0건, 외부 요청 0건. 차단 시험: 외부 fetch, 이미지, 스크립트가 각각 connect-src, img-src, script-src-elem 위반으로 차단됨. 스타일은 앱이 인라인 style 속성을 많이 써서 'unsafe-inline' 을 허용했다(스크립트에는 영향 없음). PptxViewJS 의 YouTube 썸네일과 cdnjs 경로는 CSP 로 차단되나 YouTube 삽입 pptx 샘플은 없어 실측하지 못했다(미확인).
* 기록만: PDF 저장 크기 약 2배(ko_text 730KB에서 1.4MB 수준, 한글 글꼴을 서브셋 없이 통째로 넣기 때문, 1단계 결정 그대로). 큰 청크 3건(pdfview 1.6MB, xlsxview 1.25MB, pptxview 996KB)은 형식별 분리 상태 유지, 폰 실측 없음.

## 수정 후 재확인 (dist preview)
* 4형식 열기와 저장 4/4(PDF 저장 747,750 B, 엑셀 7,090 B, PPT 19,119 B, TXT 154 B), 오류 화면 0건, CSP 위반 0건, 외부 요청 0건. PPT 5회 반복 수정 5/5.
* npm test 140/140, 빌드 성공.
* 시험용 임시 서버(5182, 5183)와 preview 서버를 모두 종료(세 포트 닫힘 확인).

## 변경 파일
pwa/sw.template.js, src/main.js, src/pdf/pdfview.js, src/pptx/pptxview.js, vite.config.js(CSP 플러그인), progress.md. 시험 보조 파일은 작업 폴더 밖 scratchpad 에 둠.
