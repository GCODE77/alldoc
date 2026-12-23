# 42단계: 무료로 쓰는 AI, 플러그인, 한글·워드 AI 고치기 (2026-12-23)

## 한 일
* 무료 AI: 공급자 "무료 AI (OpenRouter)". 로그인(PKCE)으로 키를 자동 저장. 이름이 :free 로 끝나는 모델과 openrouter/free 만 보내도록 코드에서 막아 요금이 나는 모델로 새지 않는다. 웹은 새 탭에서 돌아오고, 안드로이드와 PC 앱은 화면에 나온 코드를 붙여 넣는다.
* 무료 채팅 계정: "복사해서 쓰기"에 챗GPT, Claude, Gemini, 뮤즈 열기와 붙여넣기 단추. 글은 주소에 넣지 않는다.
* 플러그인: `alldoc-writer.mcpb`(Claude 데스크톱). 도구 3개(문서 만들기, 목록, 읽기)와 글쓰기 틀 10개. 고른 폴더 안에서만 동작, 덮어쓰지 않음, 네트워크 0건. .hwp 는 읽지 못한다.
* 한글·워드 "고치기": 문단 번호를 붙여 보내고 바뀐 문단만 받아 달라진 글자만 바꾼다. 표 칸 포함.
* 오류 수정: 한글 문서를 하나 더 열면 먼저 연 한글 문서의 메모리가 풀려 고치기와 저장이 안 되던 문제(이전부터 있던 것). 이제 탭을 닫을 때 푼다.

## 조사 결과
| 항목 | 결과 | 근거 |
|---|---|---|
| OpenRouter 무료 | 분당 20회, 하루 50회(10달러 이상 충전하면 1000회) | https://openrouter.ai/docs/api/reference/limits.md |
| 로그인 연결 | PKCE, localhost 와 https 주소 허용 | https://openrouter.ai/docs/guides/overview/auth/oauth |
| Gemini 무료 범위 | gemini-helium, gemini-3.8-flash 무료, 보낸 글을 제품 개선에 씀 | https://aistudio.google.com/docs/pricing |
| Claude 플러그인 | 데스크톱 확장은 claude.ai 로그인으로 설치. 무료 요금제 명시는 문서에서 못 찾음 | https://claude.com/docs/connectors/custom/desktop-extensions |
| 챗GPT 무료 | 직접 만든 플러그인(MCP) 추가는 유료만이라는 외부 글이 대부분. OpenAI 원문은 미확인 | https://coworker.ai/blog/chatgpt-mcp |
| Chrome 내장 AI | 공식 지원 언어에 한국어 없음. 넣지 않음 | https://developer.chrome.com/docs/ai/prompt-api?hl=ko |

## 확인
* `tests/stage42.test.js` 7개. 플러그인은 실제로 실행해 만들기, 읽기, 폴더 밖 차단, 덮어쓰기 방지를 시험. 공식 검사 도구(mcpb validate) 통과.
* 화면(가짜 응답): 워드, HWPX, HWP 고치기, 저장, 되돌리기(워드 서식 구조가 그대로인 것 비교), 한글 두 개 열고 각각 저장, SKILL.md 가져오기, PDF 자료, 사이트 열기.
* OpenRouter 실제 주소: 로그인 화면으로 이어지고, 가짜 코드는 거절되는 것 확인.

## 한계 (미확인 포함)
* 실제 로그인을 끝까지 하고 무료 AI 의 답을 받는 것, Claude 데스크톱에 플러그인을 설치하는 것은 미확인(오너 계정 필요).
* 무료 모델의 한국어 품질은 미확인.
* 한글·워드 고치기는 문단 추가, 삭제, 합치기를 하지 않는다. 머리말, 각주, 글상자, 한글 중첩 표와 둘째 구역 이후의 표는 대상이 아니다.
* 엑셀, PPT 는 AI 고치기가 없다.
* 안드로이드 앱 실행, 한컴오피스와 MS 워드에서 열기는 미확인.
