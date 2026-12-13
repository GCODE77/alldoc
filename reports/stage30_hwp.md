# 30단계: 한글 편집 개선과 남은 부족한 부분

## 한 줄 요약
구형 한글(.hwp)도 고치고 .hwp 로 저장할 수 있게 했고, 고른 글자에만 서식 넣기, 머리말/꼬리말, 각주, 메모, 표 칸 그림, 서식째 복사/붙이기를 넣었다. 화이트보드 화살표 따라가기, PDF 도구 끌어 놓기, PDF 밑줄 색, 그림→PDF 좌우 반전도 고쳤다.

## 진행 방식
처음에는 보조 작업자(Sonnet)에게 맡겼으나 주간 사용 한도로 코드 변경 없이 멈췄다. 이후 리드(Opus)가 직접 구현했다.

## rhwp(0.9.2) 실제 확인 결과
설치된 `@rhwp/core` 의 rhwp.d.ts 에서 함수 목록을 뽑고, 합성 파일(samples/hwpx/synth_table.hwpx 와 그것을 rhwp 로 바꾼 samples/hwp/synth_table.hwp)로 직접 불러 확인했다.

| 기능 | API | 결과 |
|---|---|---|
| HWP 저장 | exportHwp, exportHwpVerify | 됨. 고친 HWP 를 저장해 다시 열면 형식 hwp, 구역/문단/쪽 수와 글자가 같다 |
| 고른 글자 서식 | applyCharFormat(시작, 끝) | 됨. 위치는 코드 포인트(이모지 1개 = 1) 단위 |
| 머리말/꼬리말 | createHeaderFooter, insertTextInHeaderFooter, deleteHeaderFooter, getHeaderFooterList | 됨. HWP, HWPX 저장 뒤에도 남는다 |
| 각주 | insertFootnote, insertTextInFootnote | 됨 |
| 메모 | insertMemo, setMemoText, removeMemo, getMemoList | 됨. 저장 뒤에도 남는다 |
| 표 칸 그림 | insertPictureInCell | 됨(HWP, HWPX 모두 저장 후 다시 열림) |
| 서식째 복사/붙이기 | copySelection, pasteInternal, hasInternalClipboard | 됨. 붙인 글자에 굵게가 남는다 |
| 용지 가로 | setPageDef(landscape) | 이미 실제로 돌려 그린다(쪽 그림 폭과 높이가 바뀐다). 27단계 보고서의 "가로 표시만 바꾼다"는 틀린 기록이었다 |

## 구현한 것

### 한글 (src/hwp/)
- 구형 HWP: 이제 HWPX 와 같은 편집 리본(편집, 서식, 입력, 표, 쪽, 보기)이 켜진다. 저장은 `_edited.hwp` 로 하고, 원본은 덮어쓰지 않는다. 저장한 바이트를 다시 열어 형식(hwp), 구역 수, 쪽 수를 확인한 뒤에만 내보낸다.
- 고른 글자 서식: 입력칸에서 일부를 고르고 서식(글꼴, 크기, 굵게, 기울임, 밑줄, 색)을 누르면 그 글자에만 들어간다. 고르지 않으면 이전처럼 문단 전체. 아래쪽 굵게/기울임 단추도 같다.
- 입력 탭 새 그룹: 주석(각주, 메모, 메모 목록에서 고치기/지우기), 머리말/꼬리말(넣기, 글 바꾸기, 지우기; 모든 쪽).
- 그림: 표 칸을 고르고 그림을 넣으면 그 칸 안에 들어간다.
- 복사/붙이기: 본문 문단에서 복사한 글을 같은 문서에 붙이면 서식까지 붙는다(클립보드 글이 다르면 이전처럼 글자만).
- 기존 버그 수정: 이모지가 든 문단을 고칠 때 입력칸 위치(UTF-16)와 엔진 위치(코드 포인트)가 어긋나던 문제를 `cpIndex` 로 바로잡았다.

### 나머지
- 화이트보드: 도형 크기를 바꾸면 그 도형에 붙은 화살표 끝이 같은 비율로 따라간다(되돌리기 포함).
- PDF 도구: 화면에 파일을 끌어 놓으면 고르기와 같게 처리(형식 검사는 그대로).
- PDF 주석: 밑줄 색 빨강/파랑/검정(리본 주석 탭 "밑줄" 그룹). 색 없는 옛 항목은 빨강.
- 그림→PDF: JPEG 방향 2, 4, 5, 7(좌우 반전)을 뒤집어 그린 뒤 쪽을 돌린다.

## 시험
- 새 시험: tests/stage30_hwp.test.js 11개, tests/stage30_whiteboard.test.js 2개, tests/pdf_tools.test.js 2개 추가.
- `npm test` 636개 통과, `npm run build`, `npm run check:licenses` 통과, i18n ko/en 1686 일치, shadow 없음.
- 화면(개발 서버 5180): synth_table.hwp 를 열어 편집 리본 확인, "Synthetic" 9글자만 굵게, 머리말 넣기(쪽에 보임), 콘솔 오류 0, 375px 폭 가로 넘침 없음.

## 못한 것, 한계
- 저장한 .hwp 를 한컴 한글 프로그램에서 열어 보는 확인은 미확인(rhwp 자체 다시 읽기만 확인).
- 화면에서 저장 단추로 내려받기, 각주·메모·표 칸 그림·서식째 붙이기는 시험으로만 확인했고 화면 조작은 미확인.
- 머리말/꼬리말은 "양 쪽(모든 쪽)" 하나만 다룬다. 홀수/짝수 쪽 따로는 없음.
- 마크다운 블록 편집의 그림 든 문단, 제목 붙은 링크 지원은 하지 않았다(HTML을 마크다운으로 되돌리는 변환기를 고쳐야 해서 다음으로 미룸).
- 배포용(읽기 전용) 한글 문서는 여전히 열지 못한다(rhwp convertToEditable 은 확인하지 않음, 미확인).
