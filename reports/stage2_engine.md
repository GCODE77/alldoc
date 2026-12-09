# 2단계 수식 엔진 스파이크 결과

상태(최종): 첫 스파이크에서 후보 전부 고정 20개 기준 미달이라 구현을 멈추고 보고했고, 오너가 2026-12-09 "fast-formula-parser에 MIN, MAX, COUNTA, MATCH를 직접 구현해 보탠다(기준 완화 없음)"고 결정했다. 구현 후 재시험: 고정 20개 20/20, 연쇄 재계산 3종 3/3, 순환 참조 3종 3/3(+범위 포함 1건), 목록 밖 함수 5/5, 직접 구현 4개 경계 사례 17/17. 아래 본문은 첫 스파이크 기록이다.

## 재시험 (직접 구현 4개 반영 후)
- src/xlsx/extra_funcs.js: MIN, MAX(참조 안 문자, 논리값, 빈 셀 무시, 직접 인수는 숫자 변환, 숫자 없으면 0, 오류 전파), COUNTA(빈 셀만 제외, 빈 문자열 결과와 오류 포함), MATCH(0 정확히와 ? * 와일드카드, 1 이하 중 최대, -1 이상 중 최소, 대소문자 무시, 형식이 다른 값은 건너뜀, 1차원만, 없으면 #N/A).
- calc.js: 셀에 문자열로 저장된 오류를 읽을 때 오류 값으로 되돌려 전파(SUM 등 기존 함수에도 적용).
- 시험: tests/xlsx_calc.test.js 38/38, tests/xlsx_extra_funcs.test.js 17/17, 전체 npm test 121/121.

## 방법
- 고정 함수 20개(SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, IF, IFERROR, AND, OR, ROUND, ABS, SUMIF, COUNTIF, VLOOKUP, INDEX, MATCH, CONCATENATE, LEFT, DATE)를 함수당 1건, 손으로 계산한 기대값과 비교. 미지원은 실패로 계산.
- 스크립트: tests\spike\spike_engines.cjs (후보 3종 직접 비교), tests\xlsx_calc.test.js (fast-formula-parser 위에 만든 어댑터 src\xlsx\calc.js 시험 38건).

## 결과 (20개 기준)
| 후보 | 라이선스 | 통과 | 실패 내용 |
|---|---|---|---|
| fast-formula-parser 1.0.19 | MIT | 16/20 | MIN, MAX, COUNTA, MATCH 가 "is not implemented"(#NAME?). README의 280개 함수 주장에 이 4개는 포함되지 않음 |
| hot-formula-parser 4.0.0 | MIT | 14/20 | IFERROR, SUMIF, VLOOKUP, INDEX, MATCH 오류, DATE 값 형식 불일치 |
| xlsx-calc 0.9.2 | MIT | 15/20 | COUNT, COUNTIF, DATE 없음, SUMIF 값 오류, INDEX 배열 반환 |
| @sheetxl/formulas 1.0.7 | MIT | 측정 불가 | 함수 라이브러리이며 수식 파서와 평가기가 없음(별도 엔진 필요, 이 패키지 안에서 확인 못 함). 미확인 |
| HyperFormula | 독점 | 제외 | 라이선스(plan.md 기준) |

## 연쇄 재계산과 순환 참조 (fast-formula-parser 기반 어댑터)
- 연쇄 재계산 3종 3/3, 순환 참조 3종(+범위 내 자기 포함 1건) 4/4, 목록 밖 함수 5/5(캐시 유지 또는 "#계산불가"), 입력 해석, 불량 입력 2건(틀린 기대값이 실패로 잡힘) 통과.
- 같은 시험 38건 중 실패 5건은 모두 위 4개 함수(MIN, MAX, COUNTA, MATCH)와 그 20개 일괄 시험이다. 33/38.

## 참고 실험 (구현에 반영하지 않음)
tests\spike\spike_ffp_custom.cjs: fast-formula-parser의 사용자 함수 옵션으로 4개를 우리가 직접 구현하면 4개 모두 기대값(10, 50, 4, 4)이 나온다. 즉 "엔진 단독 20/20"은 아니고 "엔진 16개 + 자체 구현 4개"로 20/20이 가능하다는 가능성만 확인했다.

## 판단 요청
계획의 "모두 실패하면 구현 중단" 조건에 해당한다. 선택지는 오너 결정 사항이다.
1. fast-formula-parser + 자체 구현 4개(MIN, MAX, COUNTA, MATCH) 허용 (위 참고 실험으로 가능성 확인, 전체 20/20은 정식 시험 미실시)
2. 고정 목록을 16개로 줄임(기준 완화이므로 오너 승인 필요)
3. 다른 엔진 추가 탐색

## 미확인
- @sheetxl/formulas를 엔진으로 쓰는 방법(파서 포함 여부, 번들 크기)
- 자체 구현 4개의 엑셀 호환 경계 사례(MATCH 유형 1과 -1, 텍스트 비교 등)
- SheetJS 대 ExcelJS 서식 보존 비교, UI, 샘플, 5MB 성능: 구현 중단으로 미착수
