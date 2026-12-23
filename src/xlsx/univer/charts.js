// 45단계: 차트를 Univer 의 떠 있는 개체(그림 그리기 기능, Apache-2.0)로 시트 위에 보여 준다.
// 차트 정보는 개체의 data.spec 에 있고, 행과 열이 늘거나 줄면 이 파일이 주소를 옮긴다. 옮긴 주소는 되돌리기에도 맞는다.
import { ICommandService } from '@univerjs/core';
import { createElement, useEffect, useRef } from 'react';
import { IDrawingManagerService, ISheetDrawingService, InsertSheetDrawingCommand } from '@univerjs/preset-sheets-drawing';
import { drawChart } from '../chart/chartdraw.js';
import { readData, shiftRef } from '../chart/chartxml.js';

export const CHART_KEY = 'AllDocChart';
const MOVES = {
  'sheet.mutation.insert-row': ['r', 1], 'sheet.mutation.remove-rows': ['r', -1],
  'sheet.mutation.insert-col': ['c', 1], 'sheet.mutation.remove-col': ['c', -1],
};

export function attachCharts({ univer, univerAPI, workbook }) {
  const inj = univer.__getInjector();
  const stores = [inj.get(IDrawingManagerService), inj.get(ISheetDrawingService)];
  const unitId = workbook.getId();
  const views = new Set();
  let timer = 0;
  const refresh = () => { if (!timer) timer = setTimeout(() => { timer = 0; for (const f of views) f(); }, 80); };

  // [{ id, sid, drawing }]
  function list() {
    const all = stores[1].getDrawingDataForUnit(unitId) || {};
    return Object.entries(all).flatMap(([sid, s]) => Object.values((s && s.data) || {}).filter((d) => d && d.componentKey === CHART_KEY && d.data && d.data.spec).map((d) => ({ id: d.drawingId, sid, drawing: d })));
  }
  function specs() {
    const out = new Set();
    for (const st of stores) for (const s of Object.values(st.getDrawingDataForUnit(unitId) || {})) for (const d of Object.values((s && s.data) || {})) if (d && d.data && d.data.spec) out.add(d.data.spec);
    return out;
  }
  const cellOf = (sid, r, c) => {
    const sh = workbook.getSheetBySheetId(sid);
    if (!sh || r >= sh.getMaxRows() || c >= sh.getMaxColumns()) return { v: null, s: '' };
    const g = sh.getRange(r, c);
    const v = g.getValue();
    return { v: v === '' ? null : v, get s() { const x = g.getDisplayValue(); return x == null ? '' : String(x); } };
  };

  function Chart({ floatDomId }) {
    const box = useRef(null);
    useEffect(() => {
      let tries = 0;
      const paint = () => {
        const it = list().find((x) => x.id === floatDomId);
        const host = box.current;
        if (!it || !host) return;
        if (!host.clientWidth) { if (tries++ < 20) setTimeout(paint, 100); return; } // 아직 크기가 정해지지 않았다
        const { spec } = it.drawing.data;
        host.replaceChildren(drawChart(spec, readData(spec, cellOf), host.clientWidth, host.clientHeight));
      };
      paint();
      views.add(paint);
      const ro = new ResizeObserver(paint);
      ro.observe(box.current);
      return () => { views.delete(paint); ro.disconnect(); };
    }, [floatDomId]);
    return createElement('div', { ref: box, className: 'sv-chart' });
  }
  univerAPI.registerComponent(CHART_KEY, Chart);
  univerAPI.registerComponent('AllDocChartIcon', () => createElement('svg', { width: '1em', height: '1em', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }, createElement('path', { d: 'M2 2v12h12M5 11V8M8.5 11V4M12 11V6.5' })));

  // 지운 줄에 걸쳐 있던 주소는 되돌릴 때 그대로 살아나야 하므로 지우기 전 주소를 적어 둔다
  const log = [];
  let undoing = false;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // 실행취소 명령은 facade 이벤트로 오지 않아 명령 서비스에서 직접 듣는다
  const cs = inj.get(ICommandService);
  const sub0 = cs.beforeCommandExecuted((c) => { if (c.id === 'univer.command.undo') undoing = true; });
  const sub = cs.onCommandExecuted((cmd) => {
    if (cmd.id === 'univer.command.undo') undoing = false;
    const mv = MOVES[cmd.id];
    const p = cmd.params || {};
    if (mv && p.unitId === unitId && p.range) {
      const [ax, dir] = mv;
      const at = ax === 'r' ? p.range.startRow : p.range.startColumn;
      const n = (ax === 'r' ? p.range.endRow : p.range.endColumn) - at + 1;
      const key = [p.subUnitId, ax, at, n].join(' ');
      const last = log[log.length - 1];
      const back = undoing && dir > 0 && last && last.key === key ? log.pop() : null;
      const rec = { key, map: new Map() };
      for (const s of specs()) {
        const was = s.refs;
        const o = back && back.map.get(s);
        const next = o && same(o.after, was) ? o.before : was.map((r) => shiftRef(r, p.subUnitId, ax, at, dir * n));
        s.refs = next;
        rec.map.set(s, { before: was, after: next });
      }
      if (!undoing && dir < 0 && rec.map.size) { log.push(rec); if (log.length > 200) log.shift(); }
    }
    if (views.size && /^sheet\.mutation\.|^formula\.mutation\.set-formula-calculation-result/.test(String(cmd.id))) refresh();
  });

  return {
    list,
    cellOf,
    // place: placeOf / placeAt 이 준 자리
    insert(sid, spec, place) {
      const drawingId = 'chart' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      return univerAPI.executeCommand(InsertSheetDrawingCommand.id, { unitId, drawings: [{ unitId, subUnitId: sid, drawingId, drawingType: 8, componentKey: CHART_KEY, allowTransform: true, data: { spec }, ...place }] });
    },
    dispose() { clearTimeout(timer); views.clear(); try { sub0.dispose(); sub.dispose(); } catch { /* 이미 정리됨 */ } },
  };
}
