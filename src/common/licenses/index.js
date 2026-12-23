// 앱 안 "오픈소스 라이선스" 화면 데이터. 번들에 들어가는 항목을 여기에 모두 적는다.
// 새 패키지를 번들에 넣을 때 이 목록과 THIRD_PARTY_NOTICES.md 를 함께 갱신한다(6단계에서 누락 0건 기계 검사).
import { t } from '../i18n.js';
import ofl from '../../assets/fonts/OFL-NanumGothic.txt?raw';
import lPdfjs from '../../assets/licenses/pdfjs-dist.LICENSE?raw';
import lPdfLib from '../../assets/licenses/pdf-lib.LICENSE?raw';
import lStd from '../../assets/licenses/pdf-lib-standard-fonts.LICENSE?raw';
import lUpng from '../../assets/licenses/pdf-lib-upng.LICENSE?raw';
import lFontkit from '../../assets/licenses/fontkit.LICENSE?raw';
import lPako from '../../assets/licenses/pako.LICENSE?raw';
import lTslib from '../../assets/licenses/tslib.LICENSE?raw';
import lExcel from '../../assets/licenses/exceljs-bundle.LICENSE?raw';
import lFormula from '../../assets/licenses/formula-parser-bundle.LICENSE?raw';
import lCapacitor from '../../assets/licenses/capacitor.LICENSE?raw';
import lAndroidLibs from '../../assets/licenses/android-libs.LICENSE?raw';
import lPdfAssets from '../../assets/licenses/pdfjs-assets.LICENSE?raw';
import lPptx from '../../assets/licenses/pptx-bundle.LICENSE?raw';
import lRhwp from '../../assets/licenses/rhwp.LICENSE?raw';
import lMammoth from '../../assets/licenses/mammoth-bundle.LICENSE?raw';
import lMarkdown from '../../assets/licenses/markdown-it-bundle.LICENSE?raw';
import lMermaid from '../../assets/licenses/mermaid-bundle.LICENSE?raw';
import lUniver from '../../assets/licenses/univer-bundle.LICENSE?raw';
import lSheetjs from '../../assets/licenses/sheetjs.LICENSE?raw';
import lFormatIcons from '../../assets/licenses/format-icons.LICENSE?raw';
import lTesseract from '../../assets/licenses/tesseract.LICENSE?raw';

export const NOTICES = [
  {
    name: t('NanumGothic Regular (나눔고딕)'),
    kind: t('폰트'),
    license: 'SIL Open Font License 1.1',
    copyright: 'Copyright (c) 2010, NHN Corporation',
    source: 'https://github.com/google/fonts/tree/main/ofl/nanumgothic',
    text: ofl,
  },
  { name: 'pdfjs-dist 6.5.438 (pdf.js)', kind: t('라이브러리'), license: 'Apache-2.0', copyright: t('Mozilla Foundation 외 pdf.js 기여자'), source: 'https://github.com/mozilla/pdf.js', text: lPdfjs },
  { name: 'pdf-lib 1.17.1', kind: t('라이브러리'), license: 'MIT', copyright: 'Copyright (c) 2019 Andrew Dillon', source: 'https://github.com/Hopding/pdf-lib', text: lPdfLib },
  { name: '@pdf-lib/standard-fonts 1.0.0', kind: t('라이브러리'), license: 'MIT', copyright: 'Copyright (c) 2018 Andrew Dillon', source: 'https://github.com/Hopding/standard-fonts', text: lStd },
  { name: '@pdf-lib/upng 1.0.1', kind: t('라이브러리'), license: 'MIT', copyright: 'Copyright (c) 2017 Photopea', source: 'https://github.com/Hopding/upng', text: lUpng },
  { name: '@pdf-lib/fontkit 1.1.1', kind: t('라이브러리'), license: t('MIT (package.json 표기, 원본 foliojs/fontkit 의 LICENSE 를 아래에 수록)'), copyright: 'Copyright (c) 2014-present Devon Govett', source: 'https://github.com/Hopding/fontkit', text: lFontkit },
  { name: 'pako 1.0.11', kind: t('라이브러리'), license: '(MIT AND Zlib)', copyright: 'Copyright (C) 2014-2017 by Vitaly Puzrin and Andrei Tuputcyn', source: 'https://github.com/nodeca/pako', text: lPako },
  { name: 'xlsx (SheetJS CE) 0.20.3', kind: t('라이브러리'), license: 'Apache-2.0', copyright: '(C) 2013-present SheetJS', source: 'https://git.sheetjs.com/sheetjs/sheetjs', text: lSheetjs },
  { name: t('이음오피스 thinkwise.ts 를 옮긴 src/mindmap/thinkwise.js (씽크와이즈 .twd 읽기)'), kind: t('옮긴 코드'), license: 'Apache-2.0', copyright: 'Copyright 2026 Mainfunc, Inc. ' + t('및 이음오피스 기여자'), source: 'https://github.com/pblsketch/ieumoffice', text: lUniver },
  { name: 'tslib 1.14.1', kind: t('라이브러리'), license: '0BSD', copyright: 'Microsoft Corp.', source: 'https://github.com/Microsoft/tslib', text: lTslib },
  {
    name: t('ExcelJS 4.4.0 (브라우저 번들)와 그 안에 포함된 패키지 66개'),
    kind: t('라이브러리'),
    license: t('MIT (번들 안 패키지는 MIT, ISC, BSD-3-Clause 등, 아래 원문 모음 참고. jszip 은 MIT 선택)'),
    copyright: t('Copyright (c) 2014-2019 Guyon Roche 외'),
    source: 'https://github.com/exceljs/exceljs',
    text: lExcel,
  },
  {
    name: t('fast-formula-parser 1.0.19와 의존 패키지 5개(bahttext, bessel, chevrotain, jstat, regexp-to-ast)'),
    kind: t('라이브러리'),
    license: t('MIT, Apache-2.0 혼합 (아래 원문 모음 참고)'),
    copyright: t('Copyright (c) 2019 Dishu(Lester) Lyu 외'),
    source: 'https://github.com/LesterLyu/fast-formula-parser',
    text: lFormula,
  },
  {
    name: t('PptxViewJS 1.2.0, chart.js 4.6.3, @kurkle/color, jszip 3.10.2 (pptx 보기 묶음)'),
    kind: t('라이브러리'),
    license: t('MIT (jszip 은 MIT OR GPL-3.0-or-later 중 MIT 선택)'),
    copyright: t('Copyright 2026 gptsci.com (Alex Wong) 외, 원문 아래 수록'),
    source: 'https://github.com/gptsci/pptxviewjs',
    text: lPptx,
  },
  {
    name: t('pdf.js 오프라인 자산: Adobe CMap 169개, Foxit 표준 글꼴 10개, wasm 3개(openjpeg, jbig2, qcms)'),
    kind: t('글꼴과 데이터'),
    license: t('BSD 계열(Adobe CMap, Foxit/PDFium, openjpeg), Apache-2.0, MIT 혼합 (아래 원문 수록)'),
    copyright: t('Adobe Systems, The PDFium Authors, UCL 외, Mozilla Foundation'),
    source: t('https://github.com/mozilla/pdf.js (pdfjs-dist 6.5.438 패키지 안 파일)'),
    text: lPdfAssets,
  },
  {
    name: t('mammoth 1.13.1 와 의존 패키지(@xmldom/xmldom, xmlbuilder, base64-js, dingbat-to-unicode, lop, option, underscore, bluebird) (docx 보기)'),
    kind: t('라이브러리'),
    license: t('BSD-2-Clause, MIT (아래 원문 수록, jszip 은 위 pptx 묶음과 같이 MIT 선택)'),
    copyright: t('Copyright (c) 2013 Michael Williamson 외 각 패키지 저자'),
    source: 'https://github.com/mwilliamson/mammoth.js',
    text: lMammoth,
  },
  {
    name: t('markdown-it 15.0.3 와 의존 패키지(mdurl 2.1.0 MIT, entities 8.1.0 BSD-2-Clause, uc.micro 3.0.0 MIT, linkify-it 6.1.0 MIT, punycode.js 2.3.1 MIT) (마크다운 보기). argparse 는 설치되나 명령줄 도구 전용이라 번들에 포함되지 않음'),
    kind: t('라이브러리'),
    license: t('MIT, BSD-2-Clause (아래 원문 수록)'),
    copyright: t('Copyright (c) 2014 Vitaly Puzrin, Alex Kocharin 외 각 패키지 저자'),
    source: 'https://github.com/markdown-it/markdown-it',
    text: lMarkdown,
  },
  {
    name: t('Mermaid 11.13.0 와 번들 의존 패키지 55개(d3 계열, cytoscape, katex, dagre-d3-es, dompurify, langium, chevrotain 등) (Mermaid 다이어그램 미리보기)'),
    kind: t('라이브러리'),
    license: t('MIT, ISC, BSD-3-Clause, Apache-2.0 (dompurify 는 MPL-2.0 OR Apache-2.0 중 Apache-2.0 선택). 12.x 가 의존하는 EPL/GPL 레이아웃 엔진은 포함하지 않음'),
    copyright: t('Copyright (c) 2014-2022 Knut Sveidqvist 외 Mermaid 기여자, 원문 아래 수록'),
    source: 'https://github.com/mermaid-js/mermaid',
    text: lMermaid,
  },
  {
    name: t('Univer 0.25.1 (@univerjs/* 52개)와 의존 패키지(react 19, rxjs, radix-ui, numfmt, opentype.js 등) (엑셀/CSV 편집기)'),
    kind: t('라이브러리'),
    license: t('Apache-2.0 (Univer), MIT, ISC, BSD-3-Clause 등. 독점 @univerjs-pro 패키지는 쓰지 않음'),
    copyright: t('Copyright DreamNum Co., Ltd. 외 Univer 기여자, 원문 아래 수록. 이음오피스(Mainfunc, Inc., Apache-2.0)의 create-univer.ts 와 워드 편집기용 작은 계산 파일(글자 수, 글자 크기, 용지, 목록 모양, 슬라이드 크기와 맞춤선)을 옮겨 쓴 파일과 그 NOTICE 포함'),
    source: 'https://github.com/dream-num/univer',
    text: lUniver,
  },
  {
    name: t('rhwp 0.9.2 (@rhwp/core, 한글 HWP/HWPX 보기와 글자 수정, Rust+WebAssembly)'),
    kind: t('라이브러리'),
    license: t('MIT (엔진이 쓰는 Rust 크레이트와 글꼴 등 서드파티 고지는 아래 원문 뒤에 수록)'),
    copyright: t('Copyright (c) 2025-2026 Edward Kim 외 rhwp 기여자'),
    source: 'https://github.com/edwardkim/rhwp',
    text: lRhwp,
  },
  {
    name: t('Markdown mark (마크다운 형식 아이콘)'),
    kind: t('아이콘'),
    license: 'CC0 1.0',
    copyright: t('Dustin Curtis(dcurtis/markdown-mark), 퍼블릭 도메인 헌정 — 표시 의무 없음'),
    source: 'https://github.com/dcurtis/markdown-mark',
    text: lFormatIcons,
  },
  {
    name: t('HTML5 Logo (HTML 형식 아이콘)'),
    kind: t('아이콘'),
    license: 'CC BY 3.0',
    copyright: 'HTML5 Logo by W3C, CC BY 3.0',
    source: 'https://www.w3.org/html/logo/',
    text: lFormatIcons,
  },
  {
    name: 'tesseract.js 7.0.0, tesseract.js-core 7.0.0, @tesseract.js-data/kor, @tesseract.js-data/eng 1.0.0',
    kind: t('라이브러리'),
    license: 'Apache-2.0 (data packages: MIT)',
    copyright: 'Copyright (c) 2015 Jerome Wu, Guillermo Webster, Kevin Kwok 외 tesseract.js 기여자, Tesseract OCR 기여자',
    source: 'https://github.com/naptha/tesseract.js',
    text: lTesseract,
  },
  {
    name: 'Capacitor 6.2.4 (@capacitor/core, @capacitor/android)',
    kind: t('라이브러리'),
    license: 'MIT',
    copyright: 'Copyright (c) 2017-present Drifty Co.',
    source: 'https://github.com/ionic-team/capacitor',
    text: lCapacitor,
  },
  {
    name: t('안드로이드 앱 구성요소: AndroidX, Apache Cordova Android, Kotlin, kotlinx-coroutines 외'),
    kind: t('라이브러리'),
    license: 'Apache-2.0',
    copyright: t('The Android Open Source Project, The Apache Software Foundation, JetBrains s.r.o. 외'),
    source: t('https://developer.android.com/jetpack/androidx (APK 안에만 포함)'),
    text: lAndroidLibs,
  },
];

// JSZip 은 ExcelJS 번들 안에 포함되어 있고 MIT 와 GPL-3.0-or-later 이중 라이선스 중 MIT 를 선택한다(위 ExcelJS 항목에 원문 수록).
export const PLANNED_NOTES = [
  t('LiberationSans 글꼴(GPL-2.0 + 글꼴 예외)은 정책상 번들하지 않았다. 글꼴이 들어 있지 않은 PDF의 Helvetica, Arial 글자는 기기 기본 글꼴로 보인다.'),
];

export const TRADEMARK_NOTICE =
  t('"한글", "한컴", "HWP", "HWPX"는 주식회사 한글과컴퓨터의 등록 상표입니다. 이 앱은 한글과컴퓨터와 제휴하거나 승인받은 관계가 없는 독립 프로젝트입니다. 본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.');

export const PRIVACY_NOTICE =
  t('개인정보 안내: 문서는 이 기기 안에서만 처리되며 서버로 보내지 않습니다(아래 선택 기능 AI 도우미를 켜지 않는 한). 안드로이드 앱은 새 버전 확인을 위해 하루 한 번 GitHub(api.github.com)에 최신 릴리즈의 버전 정보만 조회합니다. 이때 문서, 파일 이름, 기기 식별자를 보내지 않으며, 일반 웹 요청에 따르는 접속 정보(IP 주소 등)는 GitHub에 전달됩니다. 웹(PWA) 버전은 업데이트 확인을 위해 이 사이트의 서버에서 앱 파일 변경 여부만 확인합니다. 선택 기능인 AI 도우미는 기본이 꺼져 있으며, 사용자가 설정에서 켜고 AI 공급자를 고른 경우에만, 그리고 보내기 확인을 누른 뒤에만("이번 세션 동안 묻지 않기"를 고르면 그동안은 묻지 않음) 현재 문서의 글과 적은 내용, 함께 고른 자료가 그 공급자(Anthropic, OpenAI, Google, Meta, OpenRouter 또는 이 컴퓨터의 Ollama)로 전송됩니다. "연결 확인"은 키로 모델 목록만 받아 오며 문서 글을 보내지 않습니다. 무료 AI(OpenRouter)와 무료 범위의 Gemini 는 보낸 글을 AI 개선에 쓸 수 있습니다. "복사해서 쓰기"는 글을 클립보드로만 옮기며, 붙여 넣은 뒤에는 그 사이트의 정책을 따릅니다. API 키는 이 기기에만 저장되고 고른 공급자의 요청 인증에만 씁니다.');
