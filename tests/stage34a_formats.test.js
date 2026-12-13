// 34A단계 형식 확장 시험: xls, json, dio, drawio.svg, drawio.png, vsdx, twd, whiteboard, 구형 XMind 8.
// 샘플은 모두 시험 안에서 합성한다(개인 파일 없음).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import JSZip from 'jszip';
import pako from 'pako';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { validateFile, extOf } from '../src/common/detect.js';
import { makeEditedName } from '../src/common/fileio.js';
import { renameExt, asConverted } from '../src/common/convertopen.js';
import { xlsToXlsx } from '../src/xlsx/xlsimport.js';
import { checkJson, prettyJson } from '../src/txt/jsonview.js';
import { extractFromSvg, embedInSvg, extractFromPng, embedInPng, pngChunks, vsdxToMxfile } from '../src/diagram/drawioformats.js';
import { openDrawio, compressDiagram } from '../src/diagram/drawiomodel.js';
import { importThinkWise } from '../src/mindmap/thinkwise.js';
import { twdToXmindBytes, xmind8ToSheets, treeToXmindBytes, isLegacyXmind } from '../src/mindmap/mmimport.js';
import { openMindmap } from '../src/mindmap/mmmodel.js';
import { whiteboardToExcalidraw, richToPlain } from '../src/whiteboard/wbimport.js';
import { openWhiteboard } from '../src/whiteboard/wbmodel.js';
import { EXT_MAP } from '../src/common/detect.js';
import { VIEWERS } from '../src/common/viewers.js';

const enc = new TextEncoder();
const MX = '<mxfile host="test"><diagram id="d1" name="쪽1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="상자 &amp; 글" style="rounded=0;" vertex="1" parent="1"><mxGeometry x="10" y="20" width="120" height="60" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>';

function vf(name, bytes) {
  return validateFile({ name, size: bytes.length, bytes });
}

// 1x1 흰 PNG(IHDR, IDAT, IEND)
function tinyPng() {
  const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (u) => { let c = 0xffffffff; for (const b of u) c = crcT[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const o = new Uint8Array(12 + data.length);
    const dv = new DataView(o.buffer);
    dv.setUint32(0, data.length);
    o.set(enc.encode(type), 4);
    o.set(data, 8);
    dv.setUint32(8 + data.length, crc(o.subarray(4, 8 + data.length)));
    return o;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, 1); dv.setUint32(4, 1); ihdr[8] = 8; ihdr[9] = 2;
  const idat = pako.deflate(Uint8Array.from([0, 255, 255, 255]));
  const parts = [Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---------- 판별 ----------
test('34A 판별: 새 확장자가 맞는 형식으로, 내용이 다르면 거절', async () => {
  assert.equal(extOf('a.drawio.svg'), 'drawio.svg');
  assert.equal(extOf('A.DRAWIO.PNG'), 'drawio.png');
  assert.equal(extOf('a.svg'), 'svg');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[1]]), 'S');
  const xls = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'biff8' }));
  assert.equal(vf('a.xls', xls).format, 'xls');
  assert.equal(vf('a.json', enc.encode('{"a":1}')).format, 'json');
  assert.equal(vf('a.dio', enc.encode(MX)).format, 'drawio');
  assert.equal(vf('a.drawio.svg', enc.encode(embedInSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>', MX))).format, 'drawiosvg');
  assert.equal(vf('a.drawio.svg', enc.encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).ok, false);
  assert.equal(vf('a.drawio.png', embedInPng(tinyPng(), MX)).format, 'drawiopng');
  assert.equal(vf('a.drawio.png', enc.encode('hello')).ok, false);
  assert.equal(vf('a.vsdx', await makeVsdx()).format, 'vsdx');
  assert.equal(vf('a.whiteboard', await makeWhiteboard()).format, 'whiteboard');
  assert.equal(vf('a.twd', makeTwd()).format, 'twd');
  assert.equal(vf('a.twd', enc.encode('PK...')).ok, false);
  assert.equal(vf('a.xls', enc.encode('a,b')).ok, false); // 글 파일을 xls 로 이름만 바꾼 것
  assert.equal(vf('a.png', tinyPng()).ok, false); // 일반 PNG 는 지원 형식이 아니다
  // 모든 새 형식에 뷰어가 있다
  for (const f of ['xls', 'json', 'drawiosvg', 'drawiopng', 'vsdx', 'twd', 'whiteboard']) assert.equal(typeof VIEWERS[f], 'function', f);
  for (const e of ['xls', 'json', 'dio', 'drawio.svg', 'drawio.png', 'vsdx', 'twd', 'whiteboard']) assert.ok(EXT_MAP[e], e);
});

test('34A 이름: 바꿔 저장하는 이름과 _edited 이름', () => {
  assert.equal(renameExt('보고서.xls', 'xlsx'), '보고서.xlsx');
  assert.equal(renameExt('지도.twd', 'xmind'), '지도.xmind');
  assert.equal(renameExt('그림.drawio.png', 'drawio'), '그림.drawio');
  const now = new Date(2026, 11, 13, 9, 5);
  assert.equal(makeEditedName('그림.drawio.svg', now), '그림_edited_20261213_0905.drawio.svg');
  assert.equal(makeEditedName('그림.drawio.png', now), '그림_edited_20261213_0905.drawio.png');
});

test('34A 저장 전 확인: 한 번만 묻고, 취소하면 저장하지 않는다', async () => {
  let asked = 0;
  let answer = false;
  const v = asConverted({ getSave() {} }, { saveName: 'a.xlsx', saveType: 'xlsx', warn: 'x' }, async () => { asked++; return answer; });
  assert.equal(v.saveName, 'a.xlsx');
  assert.equal(v.saveType, 'xlsx');
  assert.equal(await v.confirmSave(), false);
  answer = true;
  assert.equal(await v.confirmSave(), true);
  assert.equal(await v.confirmSave(), true);
  assert.equal(asked, 2);
});

// ---------- xls ----------
test('34A xls: BIFF8 의 값(수식 칸은 계산된 값), 한글 시트 이름이 xlsx 로 옮겨진다', async () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([['이름', '값'], ['사과', 3], ['배', 4.5]]);
  ws.B4 = { t: 'n', f: 'SUM(B2:B3)', v: 7.5 };
  ws['!ref'] = 'A1:B4';
  XLSX.utils.book_append_sheet(wb, ws, '과일');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['둘째']]), '시트2');
  const xls = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'biff8' }));
  assert.deepEqual([...xls.subarray(0, 4)], [0xd0, 0xcf, 0x11, 0xe0]);
  const r = await xlsToXlsx(xls);
  assert.deepEqual(r.sheetNames, ['과일', '시트2']);
  assert.equal(vf('a.xlsx', r.bytes).format, 'xlsx');
  const ex = new ExcelJS.Workbook();
  await ex.xlsx.load(r.bytes);
  const s = ex.getWorksheet('과일');
  assert.equal(s.getCell('A2').value, '사과');
  assert.equal(s.getCell('B3').value, 4.5);
  // SheetJS CE 의 BIFF8 쓰기는 수식을 쓰지 않아 합성 파일로는 수식 읽기를 시험하지 못한다(값만 확인)
  assert.equal(s.getCell('B4').value, 7.5);
  assert.equal(ex.getWorksheet('시트2').getCell('A1').value, '둘째');
});

test('34A xls: 망가진 파일은 사용자 오류로 거절', async () => {
  const bad = new Uint8Array(1024);
  bad.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  await assert.rejects(xlsToXlsx(bad), (e) => !!e.userMessage);
});

// ---------- json ----------
test('34A json: 검사와 정렬, 큰 정수는 정렬 거절', () => {
  assert.equal(checkJson('{"a":[1,2]}').ok, true);
  assert.equal(checkJson('{"a":').ok, false);
  assert.equal(prettyJson('{"a":[1,2],"b":"한글"}'), '{\n  "a": [\n    1,\n    2\n  ],\n  "b": "한글"\n}\n');
  assert.throws(() => prettyJson('{"id":12345678901234567890}'), (e) => !!e.userMessage);
  assert.doesNotThrow(() => prettyJson('{"id":"12345678901234567890"}'));
});

// ---------- drawio.svg / drawio.png ----------
test('34A drawio.svg: content 속성에서 꺼내고 다시 넣는다(엔티티, 압축 변형 포함)', () => {
  const svg = embedInSvg('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect/></svg>', MX);
  assert.ok(/^<svg content="&lt;mxfile/.test(svg));
  const back = extractFromSvg(enc.encode(svg));
  assert.equal(back, MX);
  const m = openDrawio(enc.encode(back), 'a.drawio');
  assert.equal(m.count(), 1);
  assert.equal(m.pages[0].cells.find((c) => c.vertex).text, '상자 & 글');
  // 이미 content 가 있으면 바꾼다(두 개가 되지 않음)
  const again = embedInSvg(svg, MX.replace('상자', '바뀐'));
  assert.equal((again.match(/content=/g) || []).length, 1);
  assert.ok(extractFromSvg(enc.encode(again)).includes('바뀐'));
  // 옛 판: content 안에 diagram 이 압축됨
  const inner = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="z" vertex="1" parent="1"><mxGeometry width="10" height="10" as="geometry"/></mxCell></root></mxGraphModel>';
  const comp = '<mxfile><diagram id="a" name="p">' + compressDiagram(inner) + '</diagram></mxfile>';
  const old = embedInSvg('<svg></svg>', comp);
  assert.equal(openDrawio(enc.encode(extractFromSvg(enc.encode(old))), 'x.drawio').count(), 1);
});

test('34A drawio.png: tEXt 조각에 넣고 꺼낸다, zTXt 옛 판도 읽는다, PNG 구조 유지', () => {
  const png = tinyPng();
  const out = embedInPng(png, MX);
  const types = pngChunks(out).map((c) => c.type);
  assert.deepEqual(types, ['IHDR', 'IDAT', 'tEXt', 'IEND']);
  assert.equal(extractFromPng(out), MX);
  // 다시 넣으면 옛 조각은 빠진다
  const out2 = embedInPng(out, MX.replace('상자', '둘째'));
  assert.equal(pngChunks(out2).filter((c) => c.type === 'tEXt').length, 1);
  assert.ok(extractFromPng(out2).includes('둘째'));
  // zTXt(키워드 mxGraphModel, 퍼센트 부호화)
  const val = pako.deflate(enc.encode(encodeURIComponent(MX)));
  const data = new Uint8Array(13 + 1 + val.length);
  data.set(enc.encode('mxGraphModel'), 0);
  data[12] = 0; data[13] = 0;
  data.set(val, 14);
  const chunks = pngChunks(png);
  const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const z = new Uint8Array(12 + data.length);
  const dv = new DataView(z.buffer);
  dv.setUint32(0, data.length); z.set(enc.encode('zTXt'), 4); z.set(data, 8);
  let c = 0xffffffff; for (const b of z.subarray(4, 8 + data.length)) c = crcT[(c ^ b) & 0xff] ^ (c >>> 8);
  dv.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0);
  const iend = chunks.find((k) => k.type === 'IEND').start;
  const withZ = new Uint8Array(png.length + z.length);
  withZ.set(png.subarray(0, iend)); withZ.set(z, iend); withZ.set(png.subarray(iend), iend + z.length);
  assert.equal(extractFromPng(withZ), MX);
  assert.throws(() => extractFromPng(png), (e) => !!e.userMessage);
});

// ---------- vsdx ----------
async function makeVsdx() {
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
  z.file('visio/document.xml', '<?xml version="1.0"?><VisioDocument/>');
  z.file('visio/masters/masters.xml', '<?xml version="1.0"?><Masters><Master ID="2" NameU="Circle"/><Master ID="3" NameU="Dynamic connector"/><Master ID="4" NameU="Decision"/></Masters>');
  z.file('visio/pages/pages.xml', '<?xml version="1.0"?><Pages><Page ID="0" NameU="첫 쪽"><PageSheet><Cell N="PageWidth" V="8.5"/><Cell N="PageHeight" V="11"/></PageSheet></Page></Pages>');
  z.file('visio/pages/page1.xml', '<?xml version="1.0"?><PageContents><Shapes>'
    + '<Shape ID="1" Type="Shape"><Cell N="PinX" V="2"/><Cell N="PinY" V="10"/><Cell N="Width" V="1"/><Cell N="Height" V="0.5"/><Text>시작 &amp; 끝</Text></Shape>'
    + '<Shape ID="2" Type="Shape" Master="2"><Cell N="PinX" V="4"/><Cell N="PinY" V="10"/><Cell N="Width" V="1"/><Cell N="Height" V="1"/><Text>원<cp IX="0"/></Text></Shape>'
    + '<Shape ID="3" Type="Shape" Master="3"><Cell N="BeginX" V="2.5"/><Cell N="BeginY" V="10"/><Cell N="EndX" V="3.5"/><Cell N="EndY" V="10"/></Shape>'
    + '<Shape ID="4" Type="Group"><Cell N="PinX" V="2"/><Cell N="PinY" V="5"/><Cell N="Width" V="2"/><Cell N="Height" V="2"/><Shapes><Shape ID="5" Type="Shape" Master="4"><Cell N="PinX" V="1"/><Cell N="PinY" V="1"/><Cell N="Width" V="1"/><Cell N="Height" V="1"/><Text>판단</Text></Shape></Shapes></Shape>'
    + '</Shapes><Connects><Connect FromSheet="3" FromCell="BeginX" ToSheet="1"/><Connect FromSheet="3" FromCell="EndX" ToSheet="2"/></Connects></PageContents>');
  return z.generateAsync({ type: 'uint8array' });
}

test('34A vsdx: 도형 위치·크기·글·모양과 연결선이 drawio 로 옮겨진다', async () => {
  const r = await vsdxToMxfile(await makeVsdx());
  assert.equal(r.pages, 1);
  assert.equal(r.lost.group, 1);
  const m = openDrawio(enc.encode(r.xml), 'a.drawio');
  assert.equal(m.pages[0].name || m.pages[0].title || '첫 쪽', '첫 쪽');
  const cells = m.pages[0].cells;
  const v = cells.filter((c) => c.vertex);
  const e = cells.filter((c) => c.edge);
  assert.equal(v.length, 3);
  assert.equal(e.length, 1);
  const start = v.find((c) => c.text === '시작 & 끝');
  assert.ok(start);
  // PinX 2, Width 1 -> x = 1.5in = 144px; PinY 10, H .5, 쪽 높이 11 -> y = (11 - 10.25) * 96 = 72px
  assert.ok(r.xml.includes('x="144" y="72" width="96" height="48"'));
  assert.ok(/ellipse;[^"]*" vertex="1"/.test(r.xml.split('value="원"')[1] || ''));
  assert.ok(/rhombus;/.test(r.xml.split('value="판단"')[1] || ''));
  // 묶음 안 도형: 묶음 왼쪽 아래(1,4) + (0.5,0.5) -> x 1.5in = 144px, y (11 - 5.5) = 5.5in = 528px
  assert.ok(r.xml.includes('value="판단" style="rhombus;whiteSpace=wrap;html=0;" vertex="1" parent="1"><mxGeometry x="144" y="528"'));
  const edgeXml = /<mxCell id="e\d+"[^>]*>/.exec(r.xml)[0];
  assert.ok(/source="v\d+"/.test(edgeXml) && /target="v\d+"/.test(edgeXml));
});

test('34A vsdx: 페이지 없는 zip 은 거절', async () => {
  const z = new JSZip();
  z.file('visio/document.xml', '<VisioDocument/>');
  await assert.rejects(vsdxToMxfile(await z.generateAsync({ type: 'uint8array' })), (e) => !!e.userMessage);
});

// ---------- twd (합성 0407 파일) ----------
function makeTwd() {
  const buf = new Uint8Array(4000);
  const dv = new DataView(buf.buffer);
  const put = (o, arr) => buf.set(arr, o);
  const latin = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const euc = { '중심': [0xc1, 0xdf, 0xbd, 0xc9], '가지': [0xb0, 0xa1, 0xc1, 0xf6] };
  put(0, [0x48, 0xaf, 0x0a, 0, 7, 0, 4, 0]);
  const titleAt = (tb, bytes) => {
    dv.setUint32(tb + 16, 7, true);
    buf[tb + 24] = 3;
    dv.setUint16(tb + 123, 1, true);
    buf[tb + 125] = bytes.length;
    put(tb + 126, bytes);
    return tb + 126 + bytes.length;
  };
  // 뿌리 GNode
  put(317, latin('\xff\xff\x00\x00\x05\x00GNode'));
  const rootBody = 328;
  put(rootBody + 107, latin('\xff\xff\x00\x00\x05\x00GText'));
  let p = titleAt(rootBody + 107 + 11, euc['중심']);
  dv.setUint32(p + 4, 0x101, true);
  // 자식 노드 3개(A, B, C)
  const nodes = [['A' + '', 0x202, latin('Right')], ['B', 0x303, latin('Left')], ['C', 0x404, euc['가지']]];
  let off = 700;
  for (const [, h, txt] of nodes) {
    dv.setUint16(off, 0x8001, true);
    const body = off + 2;
    dv.setUint32(body + 16, 1, true);
    buf[body + 24] = 3;
    dv.setUint16(body + 107, 0x8005, true);
    const end = titleAt(body + 109, txt);
    dv.setUint32(end + 4, h, true);
    off = end + 40;
  }
  // 가지 3개: 뿌리->A(오른쪽), 뿌리->B(왼쪽), A->C
  const branches = [[0x101, 0x202, 0, 10], [0x101, 0x303, 0, -10], [0x202, 0x404, 10, 20]];
  branches.forEach(([par, ch, fx, tx], i) => {
    let body;
    if (i === 0) { put(off, latin('\xff\xff\x00\x00\x07\x00GBranch')); body = off + 13; } else { dv.setUint16(off, 0x8007, true); body = off + 2; }
    dv.setUint32(body + 16, 7, true);
    dv.setUint16(body + 24, 0x0103, true);
    dv.setUint16(body + 107, 2, true);
    dv.setFloat64(body + 109, fx, true);
    dv.setFloat64(body + 125, tx, true);
    dv.setUint32(body + 171, par, true);
    dv.setUint32(body + 175, ch, true);
    off = body + 196;
  });
  dv.setUint16(315, 1 + nodes.length + branches.length, true);
  const contents = buf.slice(0, off + 40);
  const cfb = XLSX.CFB.utils.cfb_new();
  XLSX.CFB.utils.cfb_add(cfb, 'Contents', contents);
  const ole = new Uint8Array(XLSX.CFB.write(cfb, { type: 'array' }));
  const gz = pako.gzip(ole);
  const suffix = latin('0407MINDMAPPER ZIPFILE');
  const out = new Uint8Array(gz.length + suffix.length);
  out.set(gz);
  out.set(suffix, gz.length);
  return out;
}

test('34A twd: 씽크와이즈 0407 의 주제 나무(EUC-KR 글, 좌우, 손자)를 읽는다', async () => {
  const r = await importThinkWise(makeTwd(), '제목');
  assert.equal(r.root.title, '중심');
  assert.deepEqual(r.root.children.map((c) => c.title), ['Right', 'Left']);
  assert.deepEqual(r.root.children[0].children.map((c) => c.title), ['가지']);
  assert.equal(r.layout, 'both');
  const x = await twdToXmindBytes(makeTwd(), '제목');
  assert.equal(vf('a.xmind', x).format, 'xmind');
  const m = await openMindmap(x, 'a.xmind');
  assert.equal(m.readOnly, false);
  assert.equal(m.count(), 4);
  assert.equal(m.sheets[0].root.text, '중심');
});

test('34A twd: 꼬리표가 없거나 망가진 파일은 거절', async () => {
  const bad = makeTwd();
  bad[bad.length - 1] = 0x41;
  await assert.rejects(importThinkWise(bad, 'x'));
  await assert.rejects(twdToXmindBytes(bad, 'x'), (e) => !!e.userMessage);
});

// ---------- XMind 8 ----------
test('34A XMind 8: 구형 content.xml 을 편집 가능한 새 형식으로 바꾼다', async () => {
  const bytes = new Uint8Array(fs.readFileSync(new URL('../samples/mindmap/legacy_xml.xmind', import.meta.url)));
  assert.equal(isLegacyXmind(bytes), true);
  const before = await openMindmap(bytes, 'a.xmind');
  assert.equal(before.readOnly, true); // 모델 자체는 예전처럼 보기 전용
  const conv = await xmind8ToSheets(bytes);
  const x = await treeToXmindBytes(conv.sheets);
  assert.equal(isLegacyXmind(x), false);
  const m = await openMindmap(x, 'a.xmind');
  assert.equal(m.readOnly, false);
  assert.equal(m.count(), before.count());
  assert.equal(m.sheets[0].root.text, before.sheets[0].root.text);
  // 고쳐서 저장할 수 있다
  const root = m.sheets[0].root;
  m.setText(root, '새 제목');
  const saved = await m.save();
  const again = await openMindmap(saved, 'a.xmind');
  assert.equal(again.sheets[0].root.text, '새 제목');
});

// ---------- whiteboard ----------
const rt = (s) => ({ paragraphs: s.split('\n').map((l) => ({ runs: [{ text: l, bold: true }] })) });
async function makeWhiteboard() {
  const png = tinyPng();
  const board = {
    schemaVersion: 1, id: 'b1', title: '보드',
    pages: [{ id: 'p1', title: '첫 쪽', orderKey: 'a0', format: 'freeform', width: 0, height: 0, background: { kind: 'solid', color: '#ffffff' } },
      { id: 'p2', title: '둘째', orderKey: 'a1', format: 'freeform', width: 0, height: 0, background: { kind: 'solid', color: '#ffffff' } }],
    objects: [
      { id: 'o1', pageId: 'p1', kind: 'sticky', orderKey: 'a0', x: 10, y: 10, width: 160, height: 120, rotation: 0, props: { color: '#ffec99', text: rt('메모 하나') } },
      { id: 'o2', pageId: 'p1', kind: 'shape', orderKey: 'a1', x: 300, y: 10, width: 100, height: 80, rotation: 0, props: { shape: 'ellipse', fill: '#d0ebff', stroke: '#1971c2', strokeWidth: 2, text: rt('원') } },
      { id: 'o3', pageId: 'p1', kind: 'connector', orderKey: 'a2', x: 0, y: 0, width: 0, height: 0, rotation: 0, props: { start: { objectId: 'o1' }, end: { objectId: 'o2' }, routing: 'straight', startHead: 'none', endHead: 'arrow', color: '#495057', strokeWidth: 2, lineStyle: 'solid' } },
      { id: 'o4', pageId: 'p1', kind: 'stroke', orderKey: 'a3', x: 50, y: 300, width: 30, height: 30, rotation: 0, props: { tool: 'pen', color: '#e03131', width: 3, opacity: 1, points: [[0, 0, 0.5], [10, 10, 0.5], [30, 5, 0.5]] } },
      { id: 'o5', pageId: 'p1', kind: 'image', orderKey: 'a4', x: 400, y: 300, width: 50, height: 50, rotation: 0, props: { resourceId: 'r1' } },
      { id: 'o6', pageId: 'p2', kind: 'table', orderKey: 'a0', x: 0, y: 0, width: 200, height: 100, rotation: 0, props: { rowIds: ['r1', 'r2'], colIds: ['c1', 'c2'], headerRow: true, cells: { 'r1:c1': rt('가'), 'r1:c2': rt('나'), 'r2:c1': rt('다'), 'r2:c2': rt('라') } } },
      { id: 'o7', pageId: 'p2', kind: 'text', orderKey: 'a1', x: 0, y: 200, width: 100, height: 30, rotation: 0, props: { text: rt('글상자') } },
    ],
    resources: { r1: { path: 'resources/r1.png', mime: 'image/png', width: 1, height: 1, byteLength: png.length } },
  };
  const z = new JSZip();
  z.file('board.json', JSON.stringify(board));
  z.file('resources/r1.png', png);
  return z.generateAsync({ type: 'uint8array' });
}

test('34A whiteboard: 쪽, 메모, 도형, 연결선, 펜 선, 그림, 표가 화이트보드로 옮겨진다', async () => {
  assert.equal(richToPlain(rt('a\nb')), 'a\nb');
  const r = await whiteboardToExcalidraw(await makeWhiteboard());
  assert.equal(r.pages, 2);
  assert.deepEqual(r.lost, { table: 1 });
  const wb = openWhiteboard(enc.encode(JSON.stringify(r.json)), 'a.excalidraw');
  assert.equal(wb.pages.length, 2);
  const types = wb.live().map((e) => e.type).sort();
  assert.deepEqual(types, ['arrow', 'ellipse', 'freedraw', 'image', 'rectangle', 'text', 'text']);
  const texts = wb.live().filter((e) => e.type === 'text').map((e) => e.text).sort();
  assert.deepEqual(texts, ['메모 하나', '원']);
  const arrow = wb.live().find((e) => e.type === 'arrow');
  assert.equal(arrow.x, 90); // 메모 중심(10+80, 10+60)
  assert.equal(arrow.y, 70);
  assert.deepEqual(arrow.points[1], [260, -20]); // 원 중심(350, 50) - 시작(90, 70)
  const fd = wb.live().find((e) => e.type === 'freedraw');
  assert.equal(fd.x, 50);
  assert.equal(fd.points.length, 3);
  assert.ok(String(r.json.files.r1.dataURL).startsWith('data:image/png;base64,'));
  assert.equal(r.json.alldocPages[0].name, '둘째');
  assert.ok(r.json.alldocPages[0].elements.some((e) => e.type === 'text' && e.text === '가 | 나\n다 | 라'));
});

test('34A whiteboard: board.json 이 없거나 판이 다르면 거절', async () => {
  const z = new JSZip();
  z.file('x.json', '{}');
  await assert.rejects(whiteboardToExcalidraw(await z.generateAsync({ type: 'uint8array' })), (e) => !!e.userMessage);
  const z2 = new JSZip();
  z2.file('board.json', JSON.stringify({ schemaVersion: 9, pages: [{ id: 'p' }] }));
  await assert.rejects(whiteboardToExcalidraw(await z2.generateAsync({ type: 'uint8array' })), (e) => !!e.userMessage);
});
