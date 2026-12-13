# 33단계: AI 공급자 추가 (오너 승인 2026-12-13 "허용, 진행해")

## 구현
- 공급자: Anthropic(기존), OpenAI, Google Gemini, OpenRouter, Ollama(이 컴퓨터).
- 설정 화면: "AI 공급자" 고르기, 공급자별 API 키(따로 저장, Anthropic 은 예전 저장 이름 그대로라 올리기 전 키가 유지됨), 모델. Anthropic 은 모델 목록, 나머지는 직접 적기와 제안값.
- 보내기 확인 창에 보내는 곳(공급자 이름과 주소)을 보여 준다.
- CSP connect-src 에 추가한 주소: https://api.openai.com, https://generativelanguage.googleapis.com, https://openrouter.ai, http://localhost:11434, http://127.0.0.1:11434. 시험이 이 목록 밖의 주소를 막는다.
- Gemini 키는 주소가 아니라 머리글(x-goog-api-key)로 보낸다. Ollama 에는 키를 보내지 않는다.
- 개인정보 가리기, @ 참고 문서는 모든 공급자에 똑같이 적용된다.
- 파일: src/ai/aicore.js(PROVIDERS, buildRequest, parseResponse, 저장소), src/ai/aiui.js, vite.config.js, tests/stage33_providers.test.js.

## 확인
- npm test 648개 통과, 빌드(dist CSP 확인), 라이선스, i18n 1712 일치.
- 화면: Gemini 를 고르면 키 이름, 보내는 곳, 기본 모델이 바뀌고, Ollama 를 고르면 키 칸이 숨는다.

## 미확인, 한계
- 실제 키로 각 공급자에 보내 보지 않았다(미확인). 요청 모양은 각 공급자의 공개 형식을 따랐다.
- 제안 모델 이름(gpt-4.1-mini, gemini-2.5-flash 등)은 바뀌었을 수 있어 예시로만 두었고, 사용자가 고쳐 적을 수 있다.
- Ollama 는 브라우저에서 부르려면 OLLAMA_ORIGINS 설정이 필요하고, 안드로이드 앱에서는 휴대폰 자신의 localhost 라 쓸 수 없다. 웹(https)에서 http://localhost 호출이 막히는 브라우저가 있을 수 있다(미확인).
- OpenAI 는 출력 길이 제한을 따로 걸지 않았다(모델마다 받는 이름이 달라서).