// 대용량(5MB) xlsx 의 Node 측 읽기, 수정, 저장 시간(참고용, 브라우저 수치는 tests/browser/stage2.js runLarge)
import fs from 'node:fs';
import { loadModel, saveModel } from '../../src/xlsx/model.js';
import { CalcEngine, keyOf } from '../../src/xlsx/calc.js';
const bytes = new Uint8Array(fs.readFileSync('samples/xlsx/large_5mb.xlsx'));
let t = performance.now();
const m = await loadModel(bytes);
console.log('읽기', Math.round(performance.now() - t), 'ms, 셀', m.wb.sheets[0].cells.size);
const e = new CalcEngine(m.wb);
t = performance.now();
const ch = e.setCell(0, 30501, 3, '1');
const dirty = new Set(ch.map((c) => c.si + ':' + c.key));
const out = await saveModel(m, dirty);
console.log('편집과 저장', Math.round(performance.now() - t), 'ms, 크기', out.length);
