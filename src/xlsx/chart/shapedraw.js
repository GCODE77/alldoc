// 49단계: 도형을 화면에 비슷하게 그린다. 모르는 모양은 네모로 그리고, 저장에는 원본 XML 을 쓰므로 여기서 틀려도 파일은 그대로다.
const NS = 'http://www.w3.org/2000/svg';
const POLY = {
  triangle: [[50, 0], [100, 100], [0, 100]], rtTriangle: [[0, 0], [100, 100], [0, 100]], diamond: [[50, 0], [100, 50], [50, 100], [0, 50]], flowChartDecision: [[50, 0], [100, 50], [50, 100], [0, 50]],
  parallelogram: [[25, 0], [100, 0], [75, 100], [0, 100]], trapezoid: [[25, 0], [75, 0], [100, 100], [0, 100]], pentagon: [[50, 0], [100, 38], [81, 100], [19, 100], [0, 38]], hexagon: [[25, 0], [75, 0], [100, 50], [75, 100], [25, 100], [0, 50]],
  rightArrow: [[0, 25], [50, 25], [50, 0], [100, 50], [50, 100], [50, 75], [0, 75]], leftArrow: [[100, 25], [50, 25], [50, 0], [0, 50], [50, 100], [50, 75], [100, 75]],
  downArrow: [[25, 0], [75, 0], [75, 50], [100, 50], [50, 100], [0, 50], [25, 50]], upArrow: [[25, 100], [75, 100], [75, 50], [100, 50], [50, 0], [0, 50], [25, 50]],
  homePlate: [[0, 0], [75, 0], [100, 50], [75, 100], [0, 100]], chevron: [[0, 0], [75, 0], [100, 50], [75, 100], [0, 100], [25, 50]],
  star5: [[50, 0], [62, 38], [100, 38], [69, 62], [81, 100], [50, 76], [19, 100], [31, 62], [0, 38], [38, 38]],
};
// 글이 들어가는 자리(위, 오른쪽, 아래, 왼쪽에서 들어간 비율)
const ROOM = { ellipse: [0.146, 0.146, 0.146, 0.146], diamond: [0.25, 0.25, 0.25, 0.25], flowChartDecision: [0.25, 0.25, 0.25, 0.25], triangle: [0.5, 0.25, 0, 0.25], rightArrow: [0.25, 0.25, 0.25, 0], leftArrow: [0.25, 0, 0.25, 0.25], downArrow: [0, 0.25, 0.25, 0.25], upArrow: [0.25, 0.25, 0, 0.25] };
const svg = (t, a) => { const e = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };

export function drawShape({ look, rot, thin }, W, H) {
  const turned = (((rot % 180) + 180) % 180) >= 45 && (((rot % 180) + 180) % 180) < 135;
  const real = [thin && thin[0] != null && W <= 13 ? thin[0] : W, thin && thin[1] != null && H <= 13 ? thin[1] : H];
  const [w, h] = turned ? [real[1], real[0]] : real;
  const root = document.createElement('div');
  Object.assign(root.style, { position: 'absolute', left: (real[0] - w) / 2 + 'px', top: (real[1] - h) / 2 + 'px', width: w + 'px', height: h + 'px', transform: rot ? 'rotate(' + rot + 'deg)' : '' });
  const s = svg('svg', { width: Math.max(1, w), height: Math.max(1, h), 'aria-hidden': 'true' });
  Object.assign(s.style, { position: 'absolute', inset: '0', overflow: 'visible', transform: 'scale(' + (look.flipX ? -1 : 1) + ',' + (look.flipY ? -1 : 1) + ')' });
  const pen = { fill: look.fill || 'none', stroke: look.line || 'none', 'stroke-width': look.lineW, ...(look.dash ? { 'stroke-dasharray': '5 4' } : {}) };
  const g = look.geom;
  if (/^(line|straightConnector1|bentConnector\d|curvedConnector\d)$/.test(g)) {
    const pts = /^bent/.test(g) ? [[0, 0], [w / 2, 0], [w / 2, h], [w, h]] : [[0, 0], [w, h]];
    s.append(svg('polyline', { ...pen, fill: 'none', points: pts.map((p) => p.join(',')).join(' ') }));
    const tip = ([x, y], [fx, fy]) => { const a = Math.atan2(y - fy, x - fx); const n = 5 + look.lineW * 2; const at = (d) => (x - n * Math.cos(a + d)) + ',' + (y - n * Math.sin(a + d)); s.append(svg('polygon', { fill: look.line || 'none', points: x + ',' + y + ' ' + at(0.45) + ' ' + at(-0.45) })); };
    if (look.tail) tip(pts[pts.length - 1], pts[pts.length - 2]);
    if (look.head) tip(pts[0], pts[1]);
  } else if (/^(ellipse|flowChartConnector)$/.test(g)) s.append(svg('ellipse', { ...pen, cx: w / 2, cy: h / 2, rx: w / 2, ry: h / 2 }));
  else if (POLY[g]) s.append(svg('polygon', { ...pen, points: POLY[g].map(([x, y]) => (x * w) / 100 + ',' + (y * h) / 100).join(' ') }));
  else s.append(svg('rect', { ...pen, x: 0, y: 0, width: w, height: h, rx: /^(roundRect|flowChartAlternateProcess|flowChartTerminator|wedgeRoundRectCallout)$/.test(g) ? Math.min(w, h) * (g === 'flowChartTerminator' ? 0.5 : 0.16) : 0 }));
  root.append(s);
  if (look.paras.some((p) => p.runs.length)) {
    const box = document.createElement('div');
    const room = ROOM[g] || [0, 0, 0, 0];
    Object.assign(box.style, { position: 'absolute', inset: room.map((v, i) => v * (i % 2 ? w : h) + 'px').join(' '), boxSizing: 'border-box', padding: look.pad.map((v) => v + 'px').join(' '), display: 'flex', flexDirection: 'column', justifyContent: { ctr: 'center', b: 'flex-end' }[look.anchor] || 'flex-start', overflow: 'hidden', lineHeight: '1.2', writingMode: look.vert ? 'vertical-rl' : '' });
    for (const p of look.paras) {
      const line = document.createElement('div');
      Object.assign(line.style, { textAlign: { ctr: 'center', r: 'right', just: 'justify' }[p.align] || 'left', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', minHeight: '1em' });
      for (const r of p.runs) {
        const e = document.createElement('span');
        e.textContent = r.t;
        if (r.size) Object.assign(e.style, { fontSize: (r.size * 4) / 3 + 'px', color: r.color, fontWeight: r.b ? '700' : '400', fontStyle: r.i ? 'italic' : '', textDecoration: r.u ? 'underline' : '' });
        line.append(e);
      }
      box.append(line);
    }
    root.append(box);
  }
  return root;
}
