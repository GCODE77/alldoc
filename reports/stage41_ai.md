# 41단계: AI 연결 넓히기와 글쓰기 스킬 (2026-12-22)

## 한 일
* 연결: Claude, GPT, Gemini, 뮤즈(Meta, 새로 추가), OpenRouter, Ollama. 설정에 공급자별 키 받는 순서, 키 만드는 곳 링크, "연결 확인"(모델 목록 받기, 문서 글은 보내지 않음). AI 창에서 바로 바꾸기.
* GPT 는 Responses API 로 바꾸고 답을 보관하지 않게 요청(store:false). 답 길이 한도 16000. 안전 기준 거절 안내.
* 복사해서 쓰기: 키 없이 질문을 복사하고 답을 붙인다. 고치기는 같은 비교, 적용, 되돌리기를 거친다.
* 새 글쓰기: 보고서, 공문, 회의록, 기획서, 이메일, 블로그, 보도자료, 자기소개서, 안내문, 발표 대본. 초안을 고친 뒤 한글, 워드, 마크다운 새 탭으로 연다. 열린 한글, 워드, PDF, 글자 문서를 자료로 쓴다. SKILL.md 가져오기.
* 모듈: `src/ai/skills.js`, `src/ai/aiwrite.js`, `src/newdoc/mdoffice.js`(마크다운을 docx, hwpx 로).

## 조사 결과 (2026-12-22)
| 서비스 | 방법 | 근거 |
|---|---|---|
| 뮤즈 | api.meta.ai/v1, 모델 muse-spark-1.3. 미국 개발자 공개 시험판, 한국 가입 가능 여부 미확인. OpenRouter 로도 가능 | https://dev.meta.ai/docs/protocols/chat-completions , https://dev.meta.ai/resources/blog/build-with-muse-spark |
| 피클 | 공개 API 를 찾지 못함. 복사해서 쓰기 | https://zdnet.co.kr/view/?no=20261217155614 |
| 어사이드 | 외부 앱용 HTTP API 안내 없음(PC 의 CLI, MCP 만). 복사해서 쓰기 | https://docs.aside.com/help/developers.md |

## 확인
* 시험 `tests/stage41.test.js` 10개. 화면에서 가짜 응답으로 글쓰기, 개인정보 가림과 되돌림, 한글·워드·마크다운 열기, 자료 붙이기(한글, 워드), 복사해서 쓰기, 적용과 되돌리기 확인.
* 가짜 키로 다섯 공급자의 실제 주소에 연결해 "키가 올바르지 않음" 응답을 받음(브라우저에서 직접 닿는 것 확인).

## 한계 (미확인 포함)
* 진짜 키로 글을 받아 보는 것은 미확인(오너 키 필요). Gemini 새 모델이 지금 쓰는 요청 방식(generateContent)을 받는지도 진짜 키로 확인해야 한다.
* "고치기"는 텍스트, 마크다운, HTML 만. 한글, 워드 문서 안을 AI 가 바로 고치는 기능은 없다.
* SKILL.md 는 지시문만 쓴다. 딸린 스크립트, 참고 파일, 외부 서비스 플러그인(MCP)은 쓰지 않는다.
* PDF 를 자료로 쓰기, SKILL.md 가져오기 화면, 안드로이드 앱 동작은 화면에서 미확인.
* 한컴오피스와 MS 워드에서 만든 문서 열기는 미확인.
