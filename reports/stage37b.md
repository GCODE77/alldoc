# 37B단계 결과: PPT 강조 효과, 이동 경로, 지연과 반복, 정규식 찾기 시간 제한

## 1. 한 일
* 강조 효과 3종(애니메이션 탭 "강조 효과" 그룹, 애니메이션 창)
  * 펄스(커졌다 돌아오기): presetClass emph, presetID 6(크게/작게), animScale 120% 에 autoRev="1".
  * 회전: presetID 8, animRot by="21600000"(360도).
  * 채우기 색 바꾸기: presetID 1, presetSubtype 2, animClr(rgb) 와 fill.type, fill.on set. 색은 애니메이션 창의 색 단추로 바꿉니다(기본 빨강).
  * 강조는 한 개체에 여럿 있을 수 있으므로 우리가 아는 강조만 바꾸고 모르는 강조 효과는 그대로 남깁니다.
* 직선 이동 경로(애니메이션 탭 "이동 경로 > 직선 이동" 메뉴): 위로, 아래로, 왼쪽으로, 오른쪽으로. presetClass path, presetID 0(사용자 지정 경로), animMotion path="M 0 0 L dx dy E"(슬라이드 크기의 25%), rCtr 포함. 창에서 방향을 바꿀 수 있습니다.
* 지연(초)과 반복 횟수: 애니메이션 창의 효과마다 지연 입력(0~60초, 0.25초 단위)과 반복 선택(1, 2, 3, 4, 5, 10번). 효과 cTn 의 stCondLst cond delay 와 repeatCount(1000 = 1번)로 저장합니다. 손대지 않은 효과와 모르는 효과는 그 cTn 의 두 값만 제자리에서 고치고 안쪽 XML 은 그대로 둡니다. 파일에 "indefinite" 나 다른 횟수가 있으면 목록에 그 값도 보입니다.
* 쇼 미리보기: 펄스(scale), 회전(rotate), 직선 이동(translate, 슬라이드 크기의 25%), 색 바꾸기(도형 SVG 채우기 색을 Web Animations 로), 반복 횟수, 지연을 시간표대로 재생합니다. 묶음 길이는 지연 + 길이 x 반복으로 셉니다(펄스는 되돌아오는 시간까지 2배).
* 정규식 찾기 시간 제한(`src/common/regexguard.js`, `src/common/srcview.js`): 정규식 찾기는 blob 주소의 Worker 안에서 하고 2초가 넘으면 Worker 를 끝내고 "정규식이 너무 오래 걸려 찾기를 멈췄습니다. 식을 더 간단히 바꿔 보세요." 를 보여 줍니다. 멈춘 상태에서는 모두 바꾸기를 하지 않습니다. 일반 찾기와 낱말 단위(정규식 아님)는 예전처럼 바로 찾습니다. 같은 조건의 결과는 다시 쓰고, 늦게 온 옛 결과는 버립니다. CSP 는 바꾸지 않았습니다(worker-src 'self' blob: 이미 허용).

## 2. 확인
* 새 시험 `tests/stage37b.test.js` 3개: 강조 3종과 이동 경로 XML, 저장 후 다시 읽기, 다른 zip 부품 바이트 그대로, 리본 단추가 실제 명령을 부름 / 지연과 반복 저장과 시간표, 모르는 효과(presetID 27 로 바꾼 강조)의 안쪽 XML 보존 / 정규식 시간 제한(node worker_threads 로 같은 Worker 코드를 돌려 (a+)+$ 가 300ms 에 멈춤, 틀린 식 오류, 결과 일치).
* npm test: 765개 중 764개 통과. 실패 1개는 i18n 키 검사로, 같은 시각 병렬로 작업 중인 37A(워드) 문구 9개 누락과 2개 남음 때문입니다. 37B 문구는 누락 0입니다(37A 작업 전 시점 i18n_sync 결과 missing 0, extra 0). i18n_shadow: 가려짐 없음.
* npm run build 성공.
* 개발 서버 5180 탭에서 `findAllGuarded` 를 직접 불러 확인: (a+)+$ 가 약 0.5초(제한 500ms)에 timedOut, 보통 정규식은 Worker 로 2건 찾음. 실제 브라우저에서 blob Worker 가 돈다는 것은 확인했습니다.

## 3. 한계와 미확인
* 찾기 막대 화면 조작(메시지 표시)은 미확인입니다. 5180 탭에 복구 대화상자가 떠 있어(다른 작업자와 같은 탭) 닫지 않았습니다.
* PPT 쇼에서 강조, 이동 경로, 지연, 반복 재생 화면은 미확인입니다(시간표 계산만 시험으로 확인).
* PowerPoint 에서 실제로 열어 재생하는 것은 미확인입니다. 펄스는 PowerPoint 의 "펄스" 프리셋(다른 presetID)이 아니라 "크게/작게" 에 자동 되돌리기를 켠 형태입니다. 직선 이동은 "선" 프리셋 번호 대신 사용자 지정 경로(presetID 0)로 저장합니다.
* 색 바꾸기 미리보기는 도형의 SVG 채우기만 바꿉니다(글자 색, 그림은 바뀌지 않음). 색 바꾸기는 채우기 색만이고 글꼴 색 바꾸기는 없습니다.
* 끝없이 반복은 파일에 있을 때만 고를 수 있고, 시간표 계산에서는 한 번으로 셉니다. 정규식 시간 제한은 2초 고정입니다. Worker 를 만들 수 없는 환경에서는 예전처럼 제한 없이 찾습니다.
* 트리거, 문단별 효과, 곡선 경로는 여전히 없습니다.

## 4. 고친 파일
src/pptx/themeanim.js, animpane.js, editor.js, ribbonspec.js, show.js, src/common/srcview.js, src/common/regexguard.js(새 파일), src/common/locales/en/stage37b.js(새 파일), src/common/locales/en.js(등록 import 1줄과 export 줄의 펼침 1개), src/common/locales/ko.js(i18n_sync 생성), src/style.css(끝에 추가), tests/stage37b.test.js, reports/stage37b.md.
