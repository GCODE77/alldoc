// 45단계: 차트를 Univer 의 떠 있는 개체(그림 그리기 기능, Apache-2.0)로 시트 위에 보여 준다.
// 차트 정보는 개체의 data.spec 에 있고, 행과 열이 늘거나 줄면 이 파일이 주소를 옮긴다. 옮긴 주소는 되돌리기에도 맞는다.
import { CommandType, ICommandService } from '@univerjs/core';
import { SheetInterceptorService } from '@univerjs/preset-sheets-core';
import { createElement, useEffect, useRef } from 'react';
import { IDrawingManagerService, ISheetDrawingService, InsertSheetDrawingCommand, RemoveSheetDrawingCommand } from '@univerjs/preset-sheets-drawing';
import { drawShape } from '../chart/shapedraw.js';
import { drawChart } from '../chart/chartdraw.js';
import { readData, shiftRef } from '../chart/chartxml.js';
import { opOf, shiftRange } from './refshift.js';

export const CHART_KEY = 'AllDocChart';
export const SHAPE_KEY = 'AllDocShape';
const MOVES = {
  'sheet.mutation.insert-row': ['r', 1], 'sheet.mutation.remove-rows': ['r', -1],
  'sheet.mutation.insert-col': ['c', 1], 'sheet.mutation.remove-col': ['c', -1],
};

export function attachCharts({ univer, univerAPI, workbook }) {
  const onShape = { fn: null }; // 도형을 두 번 누르면 부른다
  const onEdit = { fn: null }; // 차트를 두 번 누르면 부른다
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
  // 시트 위에 떠 있는 그림(47단계)
  function images() {
    const all = stores[1].getDrawingDataForUnit(unitId) || {};
    return Object.entries(all).flatMap(([sid, s]) => ((s && s.order) || Object.keys((s && s.data) || {})).map((id) => s.data[id]).filter((d) => d && d.drawingType === 0).map((d) => ({ sid, drawing: d })));
  }
  // 도형과 글상자(49단계)
  function shapes() {
    const all = stores[1].getDrawingDataForUnit(unitId) || {};
    return Object.entries(all).flatMap(([sid, s]) => ((s && s.order) || Object.keys((s && s.data) || {})).map((id) => s.data[id]).filter((d) => d && d.componentKey === SHAPE_KEY && d.data && d.data.shape).map((d) => ({ sid, drawing: d })));
  }
  function specs() {
    const out = new Set();
    for (const st of stores) for (const s of Object.values(st.getDrawingDataForUnit(unitId) || {})) for (const d of Object.values((s && s.data) || {})) {
      if (d && d.data && d.data.spec) out.add(d.data.spec);
      else if (d && d.data && d.data.shape && d.data.shape.cell) out.add(d.data.shape.cell); // 칸에 이어진 글상자(55단계)
    }
    return out;
  }
  const cellOf = (sid, r, c) => {
    const sh = workbook.getSheetBySheetId(sid);
    if (!sh || r >= sh.getMaxRows() || c >= sh.getMaxColumns()) return { v: null, s: '' };
    const g = sh.getRange(r, c);
    const v = g.getRawValue(); // getValue 는 숫자 서식이 있으면 "1,200" 같은 글을 준다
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
    return createElement('div', { ref: box, className: 'sv-chart', onDoubleClick: () => { if (onEdit.fn) onEdit.fn(floatDomId); } });
  }
  function Shape({ floatDomId }) {
    const box = useRef(null);
    useEffect(() => {
      let tries = 0;
      const paint = () => {
        const it = shapes().find((x) => x.drawing.drawingId === floatDomId);
        const host = box.current;
        const outer = host && host.parentElement && host.parentElement.parentElement;
        if (!it || !outer) return;
        if (!outer.clientWidth && !outer.clientHeight) { if (tries++ < 20) setTimeout(paint, 100); return; }
        // 돌린 도형과 선은 자리 밖으로 나가므로 자르지 않는다. 스크롤로 머리글에 걸린 동안만 자른다
        const cut = outer.clientWidth < host.clientWidth || outer.clientHeight < host.clientHeight;
        for (const e of [outer, host.parentElement]) e.style.overflow = cut ? 'hidden' : 'visible';
        const { width, height } = it.drawing.transform;
        const pic = drawShape(it.drawing.data.shape, width, height);
        const layer = document.createElement('div');
        Object.assign(layer.style, { position: 'absolute', left: '0', top: '0', width: '0', height: '0', transformOrigin: '0 0', transform: 'scale(' + workbook.getActiveSheet().getZoom() + ')' });
        layer.append(pic);
        host.replaceChildren(layer);
      };
      paint();
      const ro = new ResizeObserver(paint);
      ro.observe(box.current);
      if (box.current.parentElement?.parentElement) ro.observe(box.current.parentElement.parentElement);
      return () => ro.disconnect();
    }, [floatDomId]);
    return createElement('div', { ref: box, className: 'sv-shape', onDoubleClick: () => { if (onShape.fn) onShape.fn(floatDomId); }, style: { position: 'relative', width: '100%', height: '100%' } });
  }
  univerAPI.registerComponent(SHAPE_KEY, Shape);
  univerAPI.registerComponent(CHART_KEY, Chart);
  univerAPI.registerComponent('AllDocChartIcon', () => createElement('svg', { width: '1em', height: '1em', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }, createElement('path', { d: 'M2 2v12h12M5 11V8M8.5 11V4M12 11V6.5' })));

  univerAPI.registerComponent('AllDocShapeIcon', () => createElement('svg', { width: '1em', height: '1em', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round' }, createElement('path', { d: 'M2 2h7v7H2zM14 10.5a3.5 3.5 0 1 1-7 0a3.5 3.5 0 1 1 7 0' })));

  univerAPI.registerComponent('AllDocFoldIcon', () => createElement('svg', { width: '1em', height: '1em', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }, createElement('path', { d: 'M2 5h6v6H2zM3.5 8h3M11 3h3M11 8h3M11 13h3' })));
  univerAPI.registerComponent('AllDocGroupIcon', () => createElement('svg', { width: '1em', height: '1em', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }, createElement('path', { d: 'M5 2H2v12h3M8 5h6M8 8h6M8 11h6' })));
  univerAPI.registerComponent('AllDocUngroupIcon', () => createElement('svg', { width: '1em', height: '1em', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }, createElement('path', { d: 'M5 2H2v3M2 11v3h3M8 5h6M8 8h6M8 11h6M1 8h3' })));

  // 지운 줄에 걸쳐 있던 주소는 되돌릴 때 그대로 살아나야 하므로 지우기 전 주소를 적어 둔다
  const log = [];
  let undoing = false;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // 실행취소 명령은 facade 이벤트로 오지 않아 명령 서비스에서 직접 듣는다
  const cs = inj.get(ICommandService);
  // 64단계: 칸을 당기고, 밀고, 옮길 때도 차트가 따라간다. 행과 열을 넣고 지우는 것은 아래에서 다룬다
  const REFS = 'sheet.mutation.alldoc-chart-refs';
  const holders = () => stores.flatMap((st) => Object.values(st.getDrawingDataForUnit(unitId) || {}).flatMap((s) => Object.values((s && s.data) || {}))).map((d) => ({ id: d && d.drawingId, s: d && d.data && (d.data.spec || (d.data.shape && d.data.shape.cell)) })).filter((x) => x.s && x.s.refs);
  const sub2 = cs.registerCommand({ id: REFS, type: CommandType.MUTATION, handler: (_, p) => { if (p.unitId !== unitId) return true; for (const { id, s } of holders()) if (p.refs[id]) s.refs = p.refs[id]; return true; } });
  const sub3 = inj.get(SheetInterceptorService).interceptCommand({
    getMutations(cmd) {
      const none = { redos: [], undos: [] };
      if (!/^sheet\.command\.(?:(?:insert|delete)-range-move-|move-range$)/.test(cmd.id)) return none;
      const op = opOf(cmd.id, cmd.params);
      if (!op) return none;
      const sid = op.fromSid || workbook.getActiveSheet().getSheetId();
      const redo = {}; const undo = {};
      for (const { id, s } of holders()) {
        const next = s.refs.map((r) => {
          if (r.text != null || r.dead) return r;
          const g = { startRow: r.r0, endRow: r.r1, startColumn: r.c0, endColumn: r.c1 };
          // 다른 시트로 옮길 때 옮겨 간 자리에 있던 참조는 그대로 둔다
          if (r.sid !== sid) return r;
          const q = shiftRange(op.toSid && op.toSid !== sid ? { ...op, to: { startRow: -1, endRow: -1, startColumn: -1, endColumn: -1 } } : op, g);
          if (q === g) return op.toSid && op.toSid !== sid && op.kind === 'move' && r.r0 >= op.from.startRow && r.r1 <= op.from.endRow && r.c0 >= op.from.startColumn && r.c1 <= op.from.endColumn ? { ...r, sid: op.toSid } : r;
          return q ? { ...r, r0: q.startRow, r1: q.endRow, c0: q.startColumn, c1: q.endColumn, sid: op.toSid || r.sid } : { ...r, dead: true };
        });
        if (next.some((r, i) => r !== s.refs[i])) { redo[id] = next; undo[id] = s.refs; }
      }
      const mut = (refs) => [{ id: REFS, params: { unitId, refs } }];
      return Object.keys(redo).length ? { redos: mut(redo), undos: mut(undo) } : none;
    },
  });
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
    images,
    shapes,
    onEdit,
    onShape,
    // 도형을 같은 자리에서 바꾼다(50단계). 부르는 쪽이 batch 로 묶는다
    async replaceShape({ sid, drawing }, shape, step) {
      const { transform, sheetTransform, axisAlignSheetTransform, drawingId } = drawing;
      if (!(await this.remove({ sid, id: drawingId }))) return false;
      step();
      const id = 'shape' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      return univerAPI.executeCommand(InsertSheetDrawingCommand.id, { unitId, drawings: [{ unitId, subUnitId: sid, drawingId: id, drawingType: 8, componentKey: SHAPE_KEY, allowTransform: true, data: { shape }, transform, sheetTransform, axisAlignSheetTransform }] });
    },
    cellOf,
    // 52단계: 새 도형. rest: shapeDrawing 이 준 자리와 data
    insertShape(sid, rest) {
      const drawingId = 'shape' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      return univerAPI.executeCommand(InsertSheetDrawingCommand.id, { unitId, drawings: [{ unitId, subUnitId: sid, drawingId, drawingType: 8, componentKey: SHAPE_KEY, allowTransform: true, ...rest }] });
    },
    focusedShape() {
      const ids = new Set(stores[0].getFocusDrawings().map((d) => d.drawingId));
      return shapes().find((x) => ids.has(x.drawing.drawingId)) || null;
    },
    // place: placeOf / placeAt 이 준 자리
    insert(sid, spec, place) {
      const drawingId = 'chart' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      return univerAPI.executeCommand(InsertSheetDrawingCommand.id, { unitId, drawings: [{ unitId, subUnitId: sid, drawingId, drawingType: 8, componentKey: CHART_KEY, allowTransform: true, data: { spec }, ...place }] });
    },
    // 지금 골라 둔 차트. 없으면 null
    focused() {
      const ids = new Set(stores[0].getFocusDrawings().map((d) => d.drawingId));
      return list().find((x) => ids.has(x.id)) || null;
    },
    remove: (it) => univerAPI.executeCommand(RemoveSheetDrawingCommand.id, { unitId, drawings: [{ unitId, subUnitId: it.sid, drawingId: it.id, drawingType: 8 }] }),
    // 같은 자리에 새 spec 으로 바꿔 넣는다. 부르는 쪽이 batch 로 묶는다
    async replace(it, spec, step) {
      const { transform, sheetTransform, axisAlignSheetTransform } = it.drawing;
      if (!(await this.remove(it))) return false;
      step();
      return this.insert(it.sid, spec, { transform, sheetTransform, axisAlignSheetTransform });
    },
    dispose() { clearTimeout(timer); views.clear(); try { sub0.dispose(); sub2.dispose(); sub3.dispose(); sub.dispose(); } catch { /* 이미 정리됨 */ } },
  };
}
