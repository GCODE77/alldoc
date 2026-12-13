# THIRD_PARTY_NOTICES (초안, 2단계 갱신)

앱에 번들되는 제3자 구성요소와 라이선스 고지. 새 구성요소를 번들에 넣을 때 이 파일과 앱 안 라이선스 화면(src/common/licenses/index.js)을 함께 갱신한다. 6단계에서 번들 패키지 수 대비 누락 0건을 기계 검사한다.

## 현재 번들 포함 항목 (14건: 폰트 1, 라이브러리 10, pdf.js 오프라인 자산 묶음 1, 안드로이드 앱 2)

| 구성요소 | 구분 | 라이선스 | 저작권 | 출처 | 원문 위치 |
|---|---|---|---|---|---|
| NanumGothic Regular (나눔고딕) | 폰트 | SIL Open Font License 1.1 | Copyright (c) 2010, NHN Corporation | https://github.com/google/fonts/tree/main/ofl/nanumgothic | src/assets/fonts/OFL-NanumGothic.txt |
| pdfjs-dist 6.5.438 (pdf.js) | 라이브러리 | Apache-2.0 | Mozilla Foundation 외 | https://github.com/mozilla/pdf.js | src/assets/licenses/pdfjs-dist.LICENSE |
| pdf-lib 1.17.1 | 라이브러리 | MIT | Copyright (c) 2019 Andrew Dillon | https://github.com/Hopding/pdf-lib | src/assets/licenses/pdf-lib.LICENSE |
| tesseract.js 7.0.0, tesseract.js-core 7.0.0 (34B 글자 인식, public/tesseract 에서만 읽음) | 라이브러리 | Apache-2.0 | Copyright (c) 2015 Jerome Wu, Guillermo Webster, Kevin Kwok 외, Tesseract OCR 기여자 | https://github.com/naptha/tesseract.js | src/assets/licenses/tesseract.LICENSE (함께 묶인 idb-keyval, wasm-feature-detect: Apache-2.0, bmp-js, is-url, regenerator-runtime, zlibjs: MIT 원문 포함) |
| @tesseract.js-data/kor 1.0.0, @tesseract.js-data/eng 1.0.0 (4.0.0_best_int 학습 자료) | 데이터 | MIT (package.json 표기, 라이선스 파일 없음. 원 학습 자료 tessdata 는 Apache-2.0) | tesseract.js 기여자, Google Tesseract 학습 자료 | https://github.com/naptha/tessdata | src/assets/licenses/tesseract.LICENSE |
| @pdf-lib/standard-fonts 1.0.0 | 라이브러리 | MIT | Copyright (c) 2018 Andrew Dillon | https://github.com/Hopding/standard-fonts | src/assets/licenses/pdf-lib-standard-fonts.LICENSE |
| @pdf-lib/upng 1.0.1 | 라이브러리 | MIT | Copyright (c) 2017 Photopea | https://github.com/Hopding/upng | src/assets/licenses/pdf-lib-upng.LICENSE |
| @pdf-lib/fontkit 1.1.1 | 라이브러리 | MIT (package.json 표기) | Copyright (c) 2014-present Devon Govett (원본 foliojs/fontkit) | https://github.com/Hopding/fontkit | src/assets/licenses/fontkit.LICENSE (포크 패키지에 라이선스 파일이 없어 원본 저장소 LICENSE 원문을 수록) |
| pako 1.0.11 | 라이브러리 | (MIT AND Zlib) | Copyright (C) 2014-2017 Vitaly Puzrin, Andrei Tuputcyn | https://github.com/nodeca/pako | src/assets/licenses/pako.LICENSE |
| xlsx (SheetJS CE) 0.20.3, vendor\xlsx-0.20.3.tgz(cdn.sheetjs.com 공식 배포본) 에서 설치 (34A 구형 엑셀 .xls 읽기, 씽크와이즈 .twd 의 OLE 읽기, 열 때만 내려받음) | 라이브러리 | Apache-2.0 | (C) 2013-present SheetJS | https://git.sheetjs.com/sheetjs/sheetjs | src/assets/licenses/sheetjs.LICENSE |
| tslib 1.14.1 | 라이브러리 | 0BSD | Microsoft Corp. | https://github.com/Microsoft/tslib | src/assets/licenses/tslib.LICENSE |
| ExcelJS 4.4.0 브라우저 번들과 포함 패키지 66개 | 라이브러리 | MIT (번들 안 패키지는 MIT, ISC, BSD-3-Clause 등, jszip 은 MIT OR GPL-3.0-or-later 중 MIT 선택) | Copyright (c) 2014-2019 Guyon Roche 외 | https://github.com/exceljs/exceljs | src/assets/licenses/exceljs-bundle.LICENSE (67개 원문 모음, 목록은 번들 소스맵 기준. 설치되지 않은 번들 도구 패키지 42개는 조회 시점 최신 배포본의 라이선스 파일이며 번들에 쓰인 정확한 버전은 미확인) |
| fast-formula-parser 1.0.19와 의존 5개(bahttext MIT, bessel Apache-2.0, chevrotain Apache-2.0, jstat MIT, regexp-to-ast MIT) | 라이브러리 | MIT, Apache-2.0 | Copyright (c) 2019 Dishu(Lester) Lyu 외 | https://github.com/LesterLyu/fast-formula-parser | src/assets/licenses/formula-parser-bundle.LICENSE (내부 ssf 폴더는 SheetJS SSF Apache-2.0, 폴더에 라이선스 파일이 없어 SheetJS 의 Apache-2.0 원문을 수록) |
| PptxViewJS 1.2.0, chart.js 4.6.3, @kurkle/color 0.6.6, jszip 3.10.2 (pptx 보기 묶음, 빌드 소스맵 기준 4개) | 라이브러리 | MIT (jszip 은 MIT OR GPL-3.0-or-later 중 MIT 선택) | Copyright 2026 gptsci.com (Alex Wong) 외 | https://github.com/gptsci/pptxviewjs (저장소와 MIT 라이선스 표시 확인, npm 메타에는 저장소 주소가 없음) | src/assets/licenses/pptx-bundle.LICENSE |
| rhwp 0.9.2 (@rhwp/core, 한글 HWP/HWPX 보기와 글자 수정, WASM) | 라이브러리 | MIT (엔진 의존 크레이트와 글꼴은 MIT, Apache-2.0, BSD, Unicode, OFL 등, 패키지 동봉 고지문 전체 수록) | Copyright (c) 2025-2026 Edward Kim | https://github.com/edwardkim/rhwp | src/assets/licenses/rhwp.LICENSE |
| mammoth 1.13.1 와 의존 패키지(@xmldom/xmldom 0.8.15 MIT, xmlbuilder 10.1.1 MIT, base64-js MIT, dingbat-to-unicode BSD-2, lop BSD-2, option BSD-2, underscore MIT, bluebird MIT) (docx 보기) | 라이브러리 | BSD-2-Clause, MIT | Copyright (c) 2013 Michael Williamson 외 | https://github.com/mwilliamson/mammoth.js | src/assets/licenses/mammoth-bundle.LICENSE (번들에 정확히 어떤 의존 패키지가 들어갔는지는 압축된 번들이라 이름으로 확인하지 못해 설치된 의존 목록 전체를 수록) |
| markdown-it 15.0.3 와 의존 패키지(mdurl 2.1.0 MIT, entities 8.1.0 BSD-2-Clause, uc.micro 3.0.0 MIT, linkify-it 6.1.0 MIT, punycode.js 2.3.1 MIT) (마크다운 보기) | 라이브러리 | MIT, BSD-2-Clause | Copyright (c) 2014 Vitaly Puzrin, Alex Kocharin 외 | https://github.com/markdown-it/markdown-it | src/assets/licenses/markdown-it-bundle.LICENSE (argparse 3.0.4 는 markdown-it 의 명령줄 도구용으로 설치되지만 번들과 배포물에 포함되지 않음) |
| Mermaid 11.13.0 와 번들 의존 패키지 55개(@braintree/sanitize-url, @iconify/utils, @mermaid-js/parser, @upsetjs/venn.js, cose-base, cytoscape 와 cose-bilkent·fcose, d3 계열 16개, dagre-d3-es, dayjs, dompurify, katex, khroma, layout-base, lodash-es, marked, roughjs 와 하위 4개, stylis, ts-dedent, uuid, internmap, chevrotain 계열, langium, vscode-languageserver 계열, chevrotain-allstar, path-browserify) (Mermaid 다이어그램 미리보기, 처음 열 때만 내려받는 지연 조각) | 라이브러리 | MIT, ISC, BSD-3-Clause, Apache-2.0 (dompurify 는 MPL-2.0 OR Apache-2.0 중 Apache-2.0 선택) | Copyright (c) 2014-2022 Knut Sveidqvist 외 | https://github.com/mermaid-js/mermaid | src/assets/licenses/mermaid-bundle.LICENSE (설치되지 않은 @mermaid-js/parser 합침 패키지는 조회 시점 최신 배포본 라이선스이며 번들에 쓰인 정확한 버전은 미확인. khroma 는 package.json 에 license 필드가 없어 패키지 안 license 파일이 MIT 임을 확인, robust-predicates 는 Unlicense 표기이나 mermaid 번들에는 들어가지 않고 설치만 되며 check_licenses OVERRIDES 에 기록. mermaid 12.x 는 elkjs 때문에 쓰지 않음, 11.13.0 고정) |
| Univer 0.25.1 (@univerjs/core, engine-render, themes 와 preset-sheets-* 10개 등 52개)와 의존 패키지(react 19.2.4, react-dom, rxjs 7.8.2, @wendellhu/redi, radix-ui, numfmt, opentype.js, lodash-es 등) (엑셀/CSV 편집기, 처음 열 때만 내려받는 지연 조각) | 라이브러리 | Apache-2.0 (Univer), MIT, ISC, BSD-3-Clause 등. 유료 @univerjs-pro 패키지와 @univerjs/presets 메타 패키지는 쓰지 않음 | Copyright DreamNum Co., Ltd. 외 Univer 기여자 | https://github.com/dream-num/univer | src/assets/licenses/univer-bundle.LICENSE (의존성 트리 전체를 고지하며 서버/CLI 전용은 번들에 없을 수 있음. @univerjs/telemetry 는 package.json 에 license 필드가 없어 check_licenses OVERRIDES 에 기록) |
| pdf.js 오프라인 자산: Adobe CMap 169개, Foxit 표준 글꼴 10개, wasm 3개(openjpeg, jbig2, qcms) | 글꼴과 데이터 | BSD 계열(Adobe CMap, Foxit/PDFium, openjpeg), Apache-2.0, MIT 혼합 | Adobe Systems, The PDFium Authors, UCL 외, Mozilla Foundation | pdfjs-dist 6.5.438 패키지 안 파일 | src/assets/licenses/pdfjs-assets.LICENSE (scripts/prepare_assets.mjs 가 생성) |
| Capacitor 6.2.4 (@capacitor/core는 웹 번들, @capacitor/android는 APK) | 라이브러리 | MIT | Copyright (c) 2017-present Drifty Co. | https://github.com/ionic-team/capacitor | src/assets/licenses/capacitor.LICENSE |
| 안드로이드 앱 구성요소(APK 안에만): AndroidX 외 Apache Cordova Android 10.1.1, Kotlin 1.9.10, kotlinx-coroutines 1.6.4, JetBrains annotations, Guava listenablefuture | 라이브러리 | Apache-2.0 | The Android Open Source Project, The Apache Software Foundation, JetBrains 외 | https://developer.android.com/jetpack/androidx | src/assets/licenses/android-libs.LICENSE (개별 배포본 라이선스 파일 대조는 미확인) |
| Markdown mark (마크다운 파일 형식 아이콘) | 아이콘 | CC0 1.0 (퍼블릭 도메인 헌정, 표시 의무 없음) | dcurtis/markdown-mark | https://github.com/dcurtis/markdown-mark | src/assets/licenses/format-icons.LICENSE |
| HTML5 Logo (HTML 파일 형식 아이콘) | 아이콘 | CC BY 3.0 | **HTML5 Logo by W3C, CC BY 3.0** (저작자 표시 필수) | https://www.w3.org/html/logo/ | src/assets/licenses/format-icons.LICENSE |

Liberation 글꼴 4개(GPL-2.0 + 글꼴 예외)는 정책(GPL은 오너 승인 전 불가)에 따라 번들하지 않았다. quickjs(PDF 스크립트)와 nowasm 대체 스크립트도 쓰지 않아 제외했다. 1단계 미해결(pdf.js 글꼴 자산 라이선스 미확인)은 이 결정으로 종결한다.

폰트 파일(NanumGothic-Regular.ttf, 2054744 바이트, SHA-256 76f45ef4a6bcff344c837c95a7dcc26e017e38b5846d5ae0cdcb5b86be2e2d31)은 수정하지 않고 그대로 사용한다. OFL의 Reserved Font Name 조항 때문에 수정 후 재배포(서브셋 파일 별도 배포 등)를 하게 되면 이름 사용 조건을 다시 확인한다.

## 개발 도구 (번들에 코드가 들어가지 않는 것으로 취급, 확인 필요)

| 도구 | 라이선스 |
|---|---|
| Vite 7.3.8 | MIT (npm 메타 기준, 이번 단계에서 LICENSE 파일 원문은 열어보지 않음) |
| pptxgenjs 4.0.1 | MIT. pptx 샘플 생성에만 쓰며 앱 번들에는 없음 |
| jszip 3.10.2 | MIT 선택(MIT OR GPL-3.0-or-later). 시험의 xlsx 독립 해석과 샘플 생성에만 직접 쓴다(앱에는 ExcelJS 번들 안에 포함) |

Vite 빌드 결과물에 Vite 자체 런타임 코드가 일부 포함되는지는 확인하지 않았다(미확인). 번들 파일은 dist/assets 의 js, css, ttf, pdf.js 작업 스크립트(pdf.worker.min mjs) 4개다.

## 상표 고지

"한글", "한컴", "HWP", "HWPX"는 주식회사 한글과컴퓨터의 등록 상표입니다. 이 앱은 한글과컴퓨터와 제휴하거나 승인받은 관계가 없는 독립 프로젝트입니다.

* 개발 의존성(앱 번들에 들어가지 않음): docx 9.16.2(MIT, 샘플 docx 생성), docx-preview 0.4.1(Apache-2.0, docx 보기 후보 비교 시험).

## 한글과컴퓨터 공개 문서 참고

본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.

## 가져온 코드와 설계 참고

* 가져온 코드(Apache-2.0): src/xlsx/univer/createuniver.js 는 오픈소스 이음오피스(IeumOffice, https://github.com/pblsketch/ieumoffice)의 apps/sheets/src/renderer/create-univer.ts 를 JavaScript 로 옮기고 고친 것이다(Copyright 2026 Mainfunc, Inc. 및 이음오피스 기여자). 파일 머리에 출처와 변경 표시를 두었고, Apache-2.0 전문과 원본 NOTICE 전문은 src/assets/licenses/univer-bundle.LICENSE 와 앱의 "오픈소스 라이선스" 화면에 있다.
* 가져온 코드(Apache-2.0, 26단계 워드 편집기): src/docx/wordcount.js(apps/docs/src/renderer/word-count.ts), src/docx/fontsizes.js(font-sizes.ts), src/docx/paper.js(packages/print-layout/src/paper.ts), src/docx/numbering.js 의 목록 모양 함수 bulletPresetLevels/numberPresetLevels/formatNumber(list-presets.ts)는 이음오피스(IeumOffice)에서 JavaScript 로 옮기고 고친 것이다(Copyright 2026 Mainfunc, Inc. 및 이음오피스 기여자). 각 파일 머리에 출처와 변경 표시를 두었다. 나머지 워드 편집기 코드(src/docx/ 의 pkg, read, write, fmt, styles, tableops, dom, editor, commands, ribbonspec, docxview)는 이 프로젝트에서 새로 작성했고 이음오피스의 docx-engine 은 가져오지 않았다. NOTICE 전문은 아래 요약과 앱의 "오픈소스 라이선스" 화면에 있다.
* 가져온 코드(Apache-2.0, 27단계 슬라이드 편집기): src/pptx/slidesize.js(apps/slides 의 slide-size.ts, snap.ts, zoom-steps.ts 에서 순수 계산 함수만)는 이음오피스(IeumOffice)에서 JavaScript 로 옮기고 고친 것이다(Copyright 2026 Mainfunc, Inc. 및 이음오피스 기여자). 파일 머리에 출처와 변경 표시를 두었다. 글꼴 크기 단계는 위 src/docx/fontsizes.js 를 다시 쓴다. 나머지 슬라이드 편집기 코드(src/pptx/ 의 deck, dml, text, shapes, render, editor, show, ribbonspec, pptxedit)는 이 프로젝트에서 새로 작성했고 이음오피스의 슬라이드 엔진은 가져오지 않았다.
* 가져온 코드(Apache-2.0, 34A단계): src/mindmap/thinkwise.js 는 이음오피스(IeumOffice)의 apps/mindmap/src/main/thinkwise.ts(씽크와이즈 0407 .twd 읽기)를 브라우저 JavaScript 로 옮기고 고친 것이다(Copyright 2026 Mainfunc, Inc. 및 이음오피스 기여자). 파일 머리에 출처, 라이선스, 변경 표시를 두었다. .whiteboard 읽기(src/whiteboard/wbimport.js)는 같은 저장소 packages/whiteboard-engine 의 형식 정의만 참고해 새로 작성했다(코드 복사 없음).
* 원본 NOTICE 요약: "GenOffice, Copyright 2026 Mainfunc, Inc. This product includes software developed at Mainfunc, Inc." 나머지 항목(Unicode 데이터, OOXML 스키마, A2UI, 브랜드 그림, 슬라이드 서식 글꼴 등)은 이 앱이 가져오지 않은 파일에 관한 것이다.
* 그 밖의 엑셀 변환 코드(src/xlsx/univer/convert.js, csv.js, lossy.js)와 src/xlsx/sheetview.js 는 이 프로젝트에서 새로 작성했다.
* zip 폭탄 방지 관문(src/common/zipgate.js)은 같은 저장소의 zip-gate 가 쓰는 방식(압축 선언 크기를 믿지 않고 실제로 풀어 확인)을 참고해 새로 작성했다(코드 복사 없음).
* 이음오피스, GenOffice, Genspark 의 이름과 로고는 앱에서 쓰지 않으며 제휴나 승인 관계가 없다.

## 예정 항목 (아직 번들에 없음)

* 해당 없음(1.2.0 에서 rhwp 도입 완료).

## PC 앱(Windows 설치 파일 AllDoc-Setup-x.y.z.exe)에만 들어가는 구성요소 (18단계)

설치 파일은 웹 빌드(위 표 전체)에 아래 런타임을 더해 만든다. 웹과 APK 에는 들어가지 않는다.

| 구성요소 | 라이선스 | 저작권 | 출처 | 원문 위치 |
|---|---|---|---|---|
| Electron 45.7.0 (실행 환경) | MIT | Copyright (c) Electron contributors, Copyright (c) 2013-2020 GitHub Inc. | https://github.com/electron/electron | 설치 폴더의 LICENSE.electron.txt |
| Chromium 과 Electron 에 포함된 제3자 구성요소(Node.js, V8, FFmpeg 등) | 각 구성요소의 라이선스(BSD, MIT, LGPL 계열 FFmpeg 등 다수) | The Chromium Authors 외 | https://www.chromium.org/ | 설치 폴더의 LICENSES.chromium.html (Electron 이 배포본에 동봉, 삭제하지 않음) |
| electron-builder 26.18.0 (설치 파일 제작 도구, NSIS 설치기 포함) | MIT (NSIS 는 zlib/libpng 계열 라이선스) | Copyright (c) 2015 Loopline Systems 외 | https://github.com/electron-userland/electron-builder | 도구이며 앱 코드에는 들어가지 않음. 설치기 스텁(NSIS)만 설치 파일에 포함 |

* 설치 파일에 LICENSE.electron.txt, LICENSES.chromium.html 이 그대로 들어가고, 이 파일(THIRD_PARTY_NOTICES.md)도 resources 폴더에 같이 넣는다.
* check:licenses 는 배포(production) 의존성만 검사하므로 electron, electron-builder(devDependencies)는 검사 대상이 아니다. 둘 다 MIT 임을 npm 메타로 확인했다.
* 설치 파일은 코드 서명이 없다(Windows SmartScreen 경고가 뜬다. docs/RELEASE.md 참고).

## PC 앱(Electron) 예외 — 2026-12-10 소유자 승인

PC 설치 파일(AllDoc-Setup-*.exe)은 Electron(MIT)에 포함된 Chromium을 함께 배포합니다.
Chromium에는 LGPL-2.1 구성요소(FFmpeg 등)가 포함되어 있으며, 소유자 승인으로 예외 허용합니다.
각 구성요소의 라이선스 원문은 설치 폴더의 `LICENSES.chromium.html`, `LICENSE.electron.txt`에 들어 있습니다.
웹·APK 빌드에는 해당하지 않습니다.
