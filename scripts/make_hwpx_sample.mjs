// 합성 HWPX 샘플 생성: rhwp 로 빈 문서에 문단 1개와 2x3 표를 만들어 samples/hwpx/synth_table.hwpx 로 저장한다. 개인정보 없음.
import fs from 'fs';
import init, { HwpDocument } from '@rhwp/core';
globalThis.measureTextWidth = (f, t) => t.length * 7;
await init({ module_or_path: fs.readFileSync('node_modules/@rhwp/core/rhwp_bg.wasm') });
const d = HwpDocument.createEmpty();
d.createBlankDocument();
d.insertText(0, 0, 0, 'Synthetic sample body');
const r = JSON.parse(d.createTable(0, 0, 21, 2, 3));
const t = { para: r.paraIdx ?? 0, ctrl: r.controlIdx ?? 0 };
const labels = ['A1', 'B1', 'C1', 'A2', 'B2', 'C2'];
for (let i = 0; i < 6; i++) d.insertTextInCell(0, t.para, t.ctrl, i, 0, 0, 'cell ' + labels[i]);
fs.writeFileSync('samples/hwpx/synth_table.hwpx', d.exportHwpx());
console.log('ok', JSON.stringify(r));
