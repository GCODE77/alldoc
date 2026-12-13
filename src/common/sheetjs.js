// 34A단계: SheetJS CE 0.20.3(Apache-2.0, vendor/xlsx-0.20.3.tgz, cdn.sheetjs.com 공식 배포본)을 한 곳에서 불러온다.
// 무거우므로(약 1MB) 구형 엑셀(.xls)이나 씽크와이즈(.twd)를 열 때만 동적 import 하고, 서비스 워커 미리 캐시에서도 뺀다(vite.config.js).
// npm 의 xlsx@0.18.5 는 신뢰할 수 없는 파일을 읽을 때 취약점(CVE-2023-30533 등)이 있어 쓰지 않는다.
export { read, write, CFB } from 'xlsx';
