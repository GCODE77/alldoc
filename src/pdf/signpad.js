import { t } from '../common/i18n.js';
// 손가락(또는 마우스)으로 그리는 서명판. 확인하면 투명 배경 PNG 와 크기(px)를 돌려준다.
// 취소하거나 아무것도 그리지 않으면 null.
const PAD_W = 320;
const PAD_H = 160;
const LINE = 2.5;
const SCALE = 3; // 내보내는 이미지 배율

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

export function openSignaturePad() {
  return new Promise((resolve) => {
    const overlay = el('div', { class: 'overlay', id: 'sig-dialog' });
    const sheet = el('section', { class: 'sheet', role: 'dialog', 'aria-label': t('서명') });
    const head = el('header');
    head.appendChild(el('h2', {}, t('서명 (손가락으로 그리세요)')));
    sheet.appendChild(head);
    const canvas = el('canvas', { id: 'sig-canvas', class: 'sig-canvas', width: String(PAD_W), height: String(PAD_H), 'aria-label': t('서명 그리기 영역') });
    sheet.appendChild(canvas);
    const row = el('div', { class: 'dialog-row' });
    const bClear = el('button', { type: 'button', id: 'sig-clear' }, t('지우기'));
    const bCancel = el('button', { type: 'button', id: 'sig-cancel' }, t('취소'));
    const bOk = el('button', { type: 'button', id: 'sig-ok', class: 'primary' }, t('확인'));
    row.append(bClear, bCancel, bOk);
    sheet.appendChild(row);
    overlay.appendChild(sheet);
    document.body.appendChild(overlay);

    const ctx = canvas.getContext('2d');
    let strokes = [];
    let cur = null;
    const redraw = () => {
      ctx.clearRect(0, 0, PAD_W, PAD_H);
      ctx.strokeStyle = '#d5d9e0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(10, PAD_H - 30);
      ctx.lineTo(PAD_W - 10, PAD_H - 30);
      ctx.stroke();
      ctx.strokeStyle = '#000';
      ctx.lineWidth = LINE;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const s of strokes.concat(cur ? [cur] : [])) {
        ctx.beginPath();
        s.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        if (s.length === 1) ctx.lineTo(s[0].x + 0.1, s[0].y);
        ctx.stroke();
      }
    };
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: ((e.clientX - r.left) * PAD_W) / r.width, y: ((e.clientY - r.top) * PAD_H) / r.height };
    };
    canvas.addEventListener('pointerdown', (e) => {
      try { canvas.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 등 */ }
      cur = [pos(e)];
      redraw();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!cur) return;
      cur.push(pos(e));
      redraw();
    });
    const end = () => {
      if (cur) strokes.push(cur);
      cur = null;
      redraw();
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    redraw();

    const done = (v) => {
      overlay.remove();
      resolve(v);
    };
    bClear.addEventListener('click', () => {
      strokes = [];
      cur = null;
      redraw();
    });
    bCancel.addEventListener('click', () => done(null));
    bOk.addEventListener('click', async () => {
      if (!strokes.length) return done(null);
      const pts = strokes.flat();
      const pad = 4;
      const minX = Math.max(0, Math.min(...pts.map((p) => p.x)) - pad);
      const minY = Math.max(0, Math.min(...pts.map((p) => p.y)) - pad);
      const maxX = Math.min(PAD_W, Math.max(...pts.map((p) => p.x)) + pad);
      const maxY = Math.min(PAD_H, Math.max(...pts.map((p) => p.y)) + pad);
      const w = Math.max(8, maxX - minX), h = Math.max(8, maxY - minY);
      const off = document.createElement('canvas');
      off.width = Math.ceil(w * SCALE);
      off.height = Math.ceil(h * SCALE);
      const c = off.getContext('2d');
      c.scale(SCALE, SCALE);
      c.translate(-minX, -minY);
      c.strokeStyle = '#000';
      c.lineWidth = LINE;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      for (const s of strokes) {
        c.beginPath();
        s.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
        if (s.length === 1) c.lineTo(s[0].x + 0.1, s[0].y);
        c.stroke();
      }
      const blob = await new Promise((r) => off.toBlob(r, 'image/png'));
      const png = new Uint8Array(await blob.arrayBuffer());
      done({ png, width: w, height: h, dataUrl: off.toDataURL('image/png') });
    });
  }).then((v) => v);
}
