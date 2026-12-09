// 합성 다이어그램 시험 샘플을 만든다(모두문서 12단계). 사용: node scripts/make_diagram_samples.mjs [출력폴더, 기본 samples/diagram]
// 글은 모두 직접 지어 쓴 문장이다(저작권 문제 없음).
// 만드는 것: drawio 4개(flow_compressed.drawio 압축, org_uncompressed.drawio 비압축, multipage_mixed.drawio 3페이지 압축·비압축 섞음, hostile.drawio),
//           Mermaid 4개(flowchart_ko.mmd, sequence_en.mmd, syntax_error.mmd, hostile.mmd), expected.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compressDiagram } from '../src/diagram/drawiomodel.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || path.join(here, '..', 'samples', 'diagram');
fs.mkdirSync(out, { recursive: true });
const expected = {};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const V = (id, label, x, y, w, h, style = 'rounded=0;whiteSpace=wrap;html=1;', parent = '1') =>
  `<mxCell id="${id}" value="${esc(label)}" style="${esc(style)}" vertex="1" parent="${parent}"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`;
const E = (id, label, s, t, style = 'edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;', pts = []) =>
  `<mxCell id="${id}" value="${esc(label)}" style="${esc(style)}" edge="1" parent="1" source="${s}" target="${t}"><mxGeometry relative="1" as="geometry">${pts.length ? '<Array as="points">' + pts.map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`).join('') + '</Array>' : ''}</mxGeometry></mxCell>`;
const model = (cells) => `<mxGraphModel dx="800" dy="600" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="827" pageHeight="1169"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel>`;
const count = (cells) => cells.filter((c) => /vertex="1"|edge="1"/.test(c)).length;

// 1) 압축: 흐름도(둥근 사각형, 타원, 마름모, 글, 꺾은선, html 라벨, 모르는 도형, 부모 안의 자식)
const flow = [
  V('start', '시작', 40, 40, 100, 50, 'ellipse;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;'),
  V('check', '재고가 있나요?', 40, 140, 120, 80, 'rhombus;whiteSpace=wrap;html=1;fillColor=#fff2cc;strokeColor=#d6b656;'),
  V('ship', '발송 준비<br>(포장)', 260, 155, 120, 50, 'rounded=1;whiteSpace=wrap;html=1;fillColor=#d5e8d4;strokeColor=#82b366;'),
  V('order', '<b>주문</b> 넣기', 40, 280, 120, 50, 'rounded=0;whiteSpace=wrap;html=1;'),
  V('db', '창고 DB', 260, 270, 90, 70, 'shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=15;'),
  V('note', '메모: 급할 때만', 420, 40, 120, 30, 'text;html=1;strokeColor=none;fillColor=none;align=center;verticalAlign=middle;whiteSpace=wrap;'),
  V('grp', '묶음', 420, 140, 200, 120, 'swimlane;whiteSpace=wrap;html=1;'),
  V('inner', '묶음 안의 상자', 20, 40, 120, 40, 'rounded=0;whiteSpace=wrap;html=1;', 'grp'),
  E('e1', '예', 'check', 'ship'),
  E('e2', '아니오', 'check', 'order', 'html=1;endArrow=classic;'),
  E('e3', '', 'start', 'check', 'html=1;'),
  E('e4', '조회', 'ship', 'db', 'edgeStyle=orthogonalEdgeStyle;html=1;dashed=1;', [[320, 240]]),
  E('e5', '', 'order', 'db', 'html=1;endArrow=none;', [[100, 380], [305, 380]]),
];
const flowFile = `<mxfile host="synthetic" modified="2026-01-01T00:00:00.000Z" agent="synthetic-sample" version="24.0.0"><diagram name="흐름도" id="flowpage01">${compressDiagram(model(flow))}</diagram></mxfile>`;
fs.writeFileSync(path.join(out, 'flow_compressed.drawio'), flowFile);
expected['flow_compressed.drawio'] = { format: 'drawio', cells: count(flow), pages: [count(flow)], compressed: [true], sample: { id: 'check', text: '재고가 있나요?' }, htmlCell: { id: 'ship', text: '발송 준비\n(포장)' } };

// 2) 비압축: 조직도(object 래퍼 label, 모르는 속성, CRLF 줄바꿈)
const org = [
  V('boss', '대표', 200, 20, 100, 40, 'rounded=1;whiteSpace=wrap;html=1;fillColor=#f8cecc;'),
  '<object label="개발팀" id="dev" tooltip="내부 메모" customProp="keep-me"><mxCell style="rounded=0;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="60" y="140" width="100" height="40" as="geometry"/></mxCell></object>',
  V('ops', '운영팀', 340, 140, 100, 40),
  V('c1', '서버', 20, 260, 80, 36),
  V('c2', '앱', 120, 260, 80, 36),
  E('o1', '', 'boss', 'dev'),
  E('o2', '', 'boss', 'ops'),
  E('o3', '', 'dev', 'c1'),
  E('o4', '', 'dev', 'c2'),
];
const orgXml = `<?xml version="1.0" encoding="UTF-8"?>\r\n<mxfile host="synthetic" version="24.0.0">\r\n  <diagram id="orgpage01" name="조직도">\r\n    ${model(org)}\r\n  </diagram>\r\n</mxfile>\r\n`;
fs.writeFileSync(path.join(out, 'org_uncompressed.drawio'), orgXml);
expected['org_uncompressed.drawio'] = { format: 'drawio', cells: count(org), pages: [count(org)], compressed: [false], sample: { id: 'dev', text: '개발팀' } };

// 3) 다중 페이지: 1 압축, 2 비압축, 3 압축
const p1 = [V('a', '기획', 40, 40, 90, 40), V('b', '개발', 180, 40, 90, 40), E('x', '다음', 'a', 'b', 'html=1;')];
const p2 = [V('q', 'Question', 40, 40, 100, 40, 'ellipse;whiteSpace=wrap;html=1;'), V('r', 'Answer', 200, 40, 100, 40), V('s', 'Source', 120, 140, 100, 40), E('y', '', 'q', 'r', 'html=1;'), E('z', '', 'r', 's', 'html=1;')];
const p3 = [V('m', '배포', 40, 40, 90, 40, 'rhombus;whiteSpace=wrap;html=1;')];
const multi = `<mxfile host="synthetic" version="24.0.0"><diagram name="1. 일정" id="mp1">${compressDiagram(model(p1))}</diagram><diagram name="2. 질문 답변" id="mp2">${model(p2)}</diagram><diagram name="3. 배포" id="mp3">${compressDiagram(model(p3))}</diagram></mxfile>`;
fs.writeFileSync(path.join(out, 'multipage_mixed.drawio'), multi);
expected['multipage_mixed.drawio'] = { format: 'drawio', cells: count(p1) + count(p2) + count(p3), pages: [count(p1), count(p2), count(p3)], compressed: [true, false, true], sample: { page: 1, id: 'q', text: 'Question' } };

// 4) 악성: html 라벨에 script, onerror, javascript: 링크, url( 색, foreignObject
const hostile = [
  V('h1', '<script>window.__pwn=1</script>안녕 <b onmouseover="window.__pwn=2">굵게</b>', 40, 40, 200, 60, 'whiteSpace=wrap;html=1;fillColor=url(javascript:window.__pwn=3);strokeColor=red;'),
  V('h2', '<img src=x onerror="window.__pwn=4">그림 라벨', 40, 140, 200, 50, 'whiteSpace=wrap;html=1;fillColor=red;background:url(http://evil.example/x);'),
  V('h3', '</text><script>window.__pwn=5</script><foreignObject><div>x</div></foreignObject>', 300, 40, 200, 60, 'html=0;strokeColor=url(#x);fillColor=#00ff00;'),
  V('h4', '"onload="window.__pwn=6" x="', 300, 140, 200, 50, 'image=javascript:window.__pwn=7;shape=image;'),
  '<object label="링크 있는 도형" id="h5" link="javascript:window.__pwn=8"><mxCell style="rounded=1;html=1;" vertex="1" parent="1"><mxGeometry x="40" y="240" width="200" height="40" as="geometry"/></mxCell></object>',
  E('he', '<script>window.__pwn=9</script>', 'h1', 'h2', 'html=1;strokeColor=url(javascript:1);'),
];
fs.writeFileSync(path.join(out, 'hostile.drawio'), `<mxfile><diagram name="hostile" id="hp1">${model(hostile)}</diagram></mxfile>`);
expected['hostile.drawio'] = { format: 'drawio', cells: count(hostile), pages: [count(hostile)], compressed: [false] };

// ---- Mermaid ----
const mm = {
  'flowchart_ko.mmd': { type: 'flowchart', text: 'flowchart TD\n  A[시작] --> B{조건 확인}\n  B -->|예| C[처리하기]\n  B -->|아니오| D[건너뛰기]\n  C --> E((끝))\n  D --> E\n' },
  'sequence_en.mmd': { type: 'sequenceDiagram', text: 'sequenceDiagram\n  participant U as User\n  participant S as Server\n  U->>S: Request file\n  S-->>U: Send bytes\n  Note over U,S: Done in one trip\n  U->>U: Open document\n' },
  'syntax_error.mmd': { type: 'error', text: 'flowchart TD\n  A[열림 --> B{\n  ???\n' },
  'hostile.mmd': {
    type: 'flowchart',
    text: '%%{init: {"securityLevel":"loose","themeCSS":"body{background:red}","themeVariables":{"fontFamily":"x}</style><script>window.__pwn=1</script>"}}}%%\nflowchart LR\n  A["<script>window.__pwn=2</script>"] --> B["<img src=x onerror=window.__pwn=3>"]\n  B --> C[</text><script>window.__pwn=4</script>]\n  click A callback "window.__pwn=5"\n  click B href "javascript:window.__pwn=6"\n  classDef bad fill:#f00,stroke:red,color:#fff;\n  class C bad\n  style A fill:#ff0,stroke:#333\n',
  },
};
for (const [n, v] of Object.entries(mm)) {
  fs.writeFileSync(path.join(out, n), v.text);
  expected[n] = { format: 'mermaid', type: v.type };
}
fs.writeFileSync(path.join(out, 'expected.json'), JSON.stringify(expected, null, 2) + '\n');
console.log('만든 파일: ' + Object.keys(expected).length + '개 -> ' + out);
