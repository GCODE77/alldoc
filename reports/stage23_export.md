# 23단계 내보내기·인쇄

## 만든 것
* `src/export/` core(CSV·SVG 검사·HTML<->마크다운), pdfdoc(글 문서 PDF), docx, svgdom, raster, print, ops(지연 로드), group(리본 묶음).
* 리본 "파일 > 내보내기" 묶음. 종류별: 다이어그램·머메이드·화이트보드·마인드맵 = 인쇄/PDF/PNG/SVG, md = 인쇄/PDF/HTML, docx = 인쇄/PDF/HTML/마크다운, html = 인쇄/PDF/마크다운, txt = 인쇄/PDF, xlsx = 인쇄/CSV(현재 시트, UTF-8 BOM), pdf/pptx/hwp/hwpx/epub = 인쇄.
* 결과는 다운로드 + 보관함에 저장. png/svg 도 보관함 항목으로 열기(다운로드).

## 확인(내장 브라우저)
drawio/머메이드/xmind/excalidraw 에서 PDF·PNG·SVG 내려받기 정상(PNG 눈으로 확인, SVG 파싱 오류 없음), docx->HTML/마크다운(표 포함), md/html/txt->PDF, 한글 PDF 재열기 정상, xlsx CSV(BOM), 인쇄 컨테이너 DOM(window.print 대체로 확인). npm test 459, build, check:licenses, i18n 일치·섀도 없음.

## 못한 것·한계
* SVG->PDF 는 벡터가 아니라 PNG 삽입.
* 글 문서 PDF 는 한글 글꼴 통째 내장으로 약 0.7MB, 굵은 글씨는 가짜 굵게(테두리).
* html 인쇄/PDF 는 원본 CSS 를 잃음. PDF 인쇄는 저장 안 된 주석 제외. pptx/hwp/epub 인쇄는 화면 인쇄.
* 실제 프린터와 Android(APK) 인쇄/대체 저장은 미확인. 머메이드 내보내기는 마지막 렌더 결과 사용.
