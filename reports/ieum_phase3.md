# 이음 참고 3차 묶음 (v1.5.0): 한글

작성: 김순자. 개인정보 규칙에 따라 수치만 기록하고 실제 파일의 내용과 캡처는 남기지 않았다.

## 1. 결과 요약

| 항목 | 결과 |
|---|---|
| HWPX 표 칸 글자 수정, 저장 | 구현. 본문 문단 탭과 표 칸 탭, 표 선택, 칸 목록, 입력, 확인 |
| 굵게, 기울임 토글 | 구현. 선택한 문단 전체에 적용(rhwp applyCharFormat, applyCharFormatInCell) |
| 한글 흐름 보기 | 구현. rhwp HTML 내보내기(문단 exportSelectionHtml, 표 exportControlHtml)를 sanitize 후 표시, 쪽 보기와 전환 단추 |
| 공용 sanitize | src/docx/sanitize.js 를 src/common/sanitize.js 로 이동, docx 와 한글이 같은 허용목록 사용 |
| HWP(구형) 저장 | 확인만 함. 구현하지 않음(3절) |
| 버전 | 1.5.0, versionCode 10500 |
| npm test | 186/186 (신규 4) |

## 2. 시험 수치

실제 파일(samples_private, 파일명과 내용은 기록하지 않음):
- HWPX 1개: 표 4개(19x6, 16x5, 14x3, 8x3 / 칸 40, 24, 27, 16 = 107칸), 쪽 4, 표 목록 항목 총 152문단.
- 표 칸 1곳에 글자 추가 + 굵게 해제 후 저장(48.5KB, 원본 59.4KB는 앱이 다시 만든 결과) 재열기 대조:
  표 수 4/4, 칸 수 107/107, 바뀐 칸 1개(편집한 칸만), 편집 글자 일치, 고치지 않은 106칸 동일(100%), 쪽 수 4/4.
- node 직접 시험(같은 방식): HWPX 편집 칸 일치, 서식 변경 반영(bold 반전, italic 켜짐), 나머지 칸 변화 0.
- 합성 HWPX(samples/hwpx/synth_table.hwpx, scripts/make_hwpx_sample.mjs 로 생성, 개인정보 없음, 8,122B): 2x3 표 수정 + 굵게 + 저장 + 재열기에서 칸 6/6, 편집 일치, 다른 칸 굵게 아님. 테스트 tests/hwp_cells.test.js.
- 흐름 보기: HWPX 표 4개 칸 107개 모두 표시(원본 칸 수와 같음), HWP 같은 수치. 가로 넘침 없음(360px).
- 쪽 보기, 흐름 보기, 표 수정 화면 360x800 기계 측정: 글자 14px 미만 0, 터치 대상 44px 미만 0, 대비 4.5 미만 0.

## 3. HWP(구형) 저장 확인

- rhwp 0.9.2 는 exportHwp(), exportHwpVerify(), exportHwpWithReport() 를 제공한다.
- 실제 HWP 1개로: 표 칸 수정 + 서식 변경 후 exportHwp 962,048B(원본 964,608B), 재열기 성공(쪽 5/5, 표 4/4, 칸 168/168 문단, 편집 일치, 바뀐 칸 1개). exportHwpVerify: 쪽 수 전후 5/5, recovered=true.
- 판단: 구현하지 않음. 이유 1) 한컴 한글에서 열림 확인 못 함(미확인), 2) 구형 바이너리를 앱이 다시 쓰는 것이라 손상 시 되돌릴 수 없고 실제 HWP 표본이 1개뿐, 3) 지시가 안정적일 때만 구현이었음. 3개 이상 표본과 한컴 열림 확인이 되면 재검토.

## 4. 변경 파일

src/hwp/hwpview.js(재작성), src/common/sanitize.js(이동, style 허용목록 옵션 cleanStyle 추가: 굵게, 기울임, 밑줄, 정렬만, 색은 대비 문제로 제외), src/docx/docxview.js(import), src/style.css, src/main.js(안내 문구), package.json, package-lock.json, tests/hwp_cells.test.js, scripts/make_hwpx_sample.mjs, samples/hwpx/synth_table.hwpx.

## 5. UX 기준

- 주 단추: 확인(accent), 한 줄 안내(저장하면 파일을 다시 만든다는 주의 포함), 44px 이상, 저장 토스트, 미저장 보호(기존 dirty 흐름 그대로).
- 의도적 불량: 확장자 .hwpx 인데 내용이 잘린 파일 -> 열기 거부와 안내 문구, 앱 상태 유지. node: 없는 칸 번호 삽입은 예외, 문서 변경 없음.

## 6. 한계, 미확인

- 서식 토글은 문단 전체 단위(글자 일부 선택 불가).
- 중첩 표, 0번 구역 밖의 표, 글상자는 표 칸 수정 대상 아님. 표 항목 목록은 칸당 최대 300개까지 표시.
- 흐름 보기는 그림, 글상자를 표시하지 않음(허용목록 data 이미지만 통과). 글 색은 버림.
- 한컴 한글, 실제 폰에서의 확인 미확인. 3단계 최종 통과는 표본 HWP 1/3, HWPX 1/3 이라 여전히 보류.

## 7. 산출물

release\모두문서.apk 21,655,764B, 서명 SHA-1 98ecec314f1b316d14b3dc9a5b043a410766748c 일치, apksigner 통과, versionCode 10500. dist 는 비APK 빌드로 복구함. 서버(5180 ~ 5183, java) 모두 종료. 커밋, 푸시 안 함. git status 에서 samples_private 는 무시됨.
