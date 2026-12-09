# 0단계(라이선스 검사기, svgsafe)와 8단계(탭) 구현 보고

작성: Sonnet 구현자 / 2026-12-10 / 커밋·푸시·APK 빌드 안 함

## 결과
* `npm test`: 208개 중 208 통과, 0 실패 (기존 186 + 신규 22: tabs 10, svgsafe 10, licenses 2)
* `npm run build`: 성공 (서비스 워커 미리 캐시 211개, 9.77MB)

## 0단계
* `scripts/check_licenses.mjs`: package.json의 dependencies에서 시작해 설치된 node_modules를 따라 배포 의존성 318개를 검사. 정책(MIT/Apache-2.0/BSD-2/BSD-3/ISC/0BSD/OFL-1.1) 밖이면 종료 코드 1. OR 이중 라이선스는 허용 쪽이 있으면 통과하고 선택을 출력(jszip: MIT 선택). npm 스크립트 `check:licenses`, 시험 `tests/licenses.test.js`가 npm test에 포함됨.
* **오너/리드 확인이 필요한 예외 7건** (OVERRIDES에 이유와 함께 기록, 정책 목록 표기와 달라서 처음에는 실패했음):
  * pako 1.0.11 `MIT AND Zlib` (pdf-lib, jszip, fontkit이 사용. 실제 배포에 포함됨)
  * big-integer 1.6.52 `Unlicense` (exceljs의 unzipper 경유. 번들 포함 여부 미확인)
  * argparse 3.0.4 `PSF-2.0` (mammoth CLI 전용, dist에 없음을 검색으로 확인)
  * graceful-fs 4.2.12, path-scurry 1.11.1 `BlueOak-1.0.0` (Node/CLI 도구, 브라우저 번들 아님)
  * chainsaw 0.1.0 `MIT/X11` (MIT와 같은 문구)
  * buffers 0.1.1 license 필드 없음 (저장소 표기 MIT/X11로 알고 있으나 이 PC에서 원문 확인 못 함)
  * 허용 목록 자체는 넓히지 않았다. 예외를 승인하지 않으면 OVERRIDES에서 지우면 시험이 실패한다. 버전이 바뀌면 예외는 자동으로 풀려 다시 검사된다.
* `src/common/svgsafe.js`: svgEl(허용 태그/속성 목록, createElementNS+setAttribute+textContent만), safeColor(#hex 3/4/6/8, rgb/rgba, CSS 색 이름 목록, none/transparent. url(, var(, 따옴표 등 거부), safeText(제어문자·양방향 제어 제거, 길이 제한), safeNum, safeLink(http/https/mailto만). marker-end는 `url(#id)`만 허용. 악성 입력 시험 `tests/svgsafe.test.js`(node에 DOM이 없어 가짜 문서를 주입).

## 8단계 (탭)
변경 파일: `src/main.js`(전면 개편), `src/common/tabs.js`(신규, 순수 논리), `index.html`(탭 줄 `#tabbar`, 파일 입력 `multiple`), `src/style.css`(탭 스타일 추가), `package.json`(스크립트 추가, 선행 BOM 제거), 시험 3개.

* 탭 배열 `T`(tabs.js). 탭마다 pane(컨테이너, 비활성이면 `hidden`), viewer, 변경 여부(dirty), 저장 중 표시를 가진다.
* 여러 파일 동시 열기: 열기 선택창 multiple, 끌어놓기 여러 개, 공유·네이티브 수신 파일은 모두 새 탭. 열기 요청은 직렬 큐로 처리해 한도 검사가 어긋나지 않는다. 같은 파일을 두 번 열면 별개 탭.
* 탭 줄: 이름과 변경 시 `● `, 닫기 버튼(✕), 버튼 높이 44px, 가로 스크롤(360px 폭에서 scrollWidth 638 > 360, 문서 전체 가로 넘침 없음), 활성 탭이 보이게 자동 스크롤, 좌우 방향키 이동.
* 탭 닫기: 변경 있으면 기존 askUnsaved(저장/버리기/취소). 저장 실패 시 탭 유지.
* 한도: 최대 6개, 열린 파일 합계 300MB. 읽기 전에 File.size로, 읽은 뒤 실제 바이트로 두 번 검사. 거부 시 한국어 오류 토스트("문서는 한 번에 6개까지 열 수 있습니다…", "열려 있는 문서가 너무 큽니다(합계 …)…").
* 뷰어 계약: `onShow()`, `onHide()`, `dispose()` 선택 항목. 활성 전환 때 onShow/onHide, 탭 닫을 때 dispose를 호출(오류는 삼킴). 없는 기존 뷰어는 그대로 동작.
* 저장 버튼 = 활성 탭 저장. "저장 후 업데이트", 뒤로 가기 확인 = 변경 있는 모든 탭 순차 저장(`saveAll`). 업데이트 배너의 isDirty는 어느 탭이든 변경이 있으면 true. beforeunload도 어느 탭이든 변경이 있으면 작동.
* PDF 쪽 관리 `remount`는 해당 탭의 pane만 다시 만든다.
* 열기 오류: 열린 탭이 없으면 기존 오류 화면, 있으면 문서를 그대로 둔 채 오류 토스트(기존에는 화면이 오류 화면으로 바뀌었음. 의도된 변경).
* 첫 화면에 "여러 문서를 탭으로 함께 열 수 있습니다(최대 6개)." 문구 추가.

## 확인한 것
* node 시험(tabs.js): 한도, 활성 이동, 닫기, 변경 여부, 크기 합계.
* 실제 브라우저(빌드본, 로컬 vite preview): txt 3개 동시 열기, 비활성 탭의 편집이 유지되고 탭별 ● 표시, 전환 시 컨테이너 hidden 정확, 7번째 이후 거부 토스트, 닫기 대화상자 취소(유지)와 버리기(닫힘), 360px에서 가로 스크롤과 버튼 높이 44px.

## 확인하지 못한 것
* 6개 형식(PDF, 엑셀, PPT, 워드, 한글, 텍스트)을 실제 파일로 동시에 열고 전환하는 시험은 하지 못했다(텍스트만 확인). 큰 뷰어가 숨김 상태(display:none)에서 크기를 잘못 재는 문제가 있는지는 각 뷰어로 확인이 필요하다. 지금 뷰어들은 onShow/onHide를 구현하지 않았다. 숨김 중 측정이 필요한 뷰어는 9단계 이후 구현에서 onShow를 쓰게 해야 한다.
* 탭을 연 채 서비스 워커 업데이트 배너와 "저장 후 업데이트" 흐름, 안드로이드 공유 수신의 실기기 동작.
* 비활성 탭의 메모리 해제(휴면) 정책은 넣지 않았다. 6개 한도와 300MB 합계만 적용된다.
* 저장 이름이 같은 탭 두 개를 한꺼번에 저장할 때 웹은 브라우저가 이름을 구분해 주고, 네이티브는 nativeSave가 돌려주는 실제 이름에 의존한다(시험 못 함).
* 공유 대상(SW)에서 "파일은 한 번에 1개만" 제한(`multi` 안내)은 서비스 워커 쪽이라 손대지 않았다.
