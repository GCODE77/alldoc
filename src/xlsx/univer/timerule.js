// 68단계: 입력 제한의 "시간" 종류(DOM 없음). Univer 0.25.1 은 종류 이름만 있고 판정과 화면이 없어, 소수 제한(하루 = 1)을 물려받아 만든다.
// 기준은 "9:00" 처럼 시각으로 보이고, 파일에는 엑셀처럼 하루의 몇 분의 몇으로 적는다.
export const timeText = (x) => {
  const s = Math.round(Number(x) * 86400);
  if (x === '' || x == null || !(s >= 0 && s < 86400) || Number(x) !== s / 86400) return null; // 딱 떨어지지 않는 값은 그대로 둔다
  const p = (n) => String(n).padStart(2, '0');
  return Math.floor(s / 3600) + ':' + p(Math.floor(s / 60) % 60) + (s % 60 ? ':' + p(s % 60) : '');
};
export const timeValue = (x) => {
  const m = /^\s*(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\s*$/.exec(x == null ? '' : String(x));
  return m && Number(m[1]) < 24 ? (m[1] * 3600 + m[2] * 60 + Number(m[3] || 0)) / 86400 : null;
};

// decimal: 엔진에 등록된 소수 제한. 그 종류의 클래스를 물려받는다
export function timeValidator(decimal, title) {
  const plain = (r) => ({ ...r, formula1: timeValue(r.formula1) ?? r.formula1, formula2: timeValue(r.formula2) ?? r.formula2 });
  const shown = (r) => ({ ...r, formula1: timeText(r.formula1) ?? r.formula1, formula2: timeText(r.formula2) ?? r.formula2 });
  class TimeValidator extends decimal.constructor {
    async parseFormula(rule, ...at) { return super.parseFormula(plain(rule), ...at); }
    validatorFormula(rule, ...at) { return super.validatorFormula(plain(rule), ...at); }
    generateRuleName(rule) { return super.generateRuleName(shown(rule)); }
    generateRuleErrorMessage(rule, position) { return super.generateRuleErrorMessage(shown(rule), position); }
  }
  const v = new TimeValidator(decimal.localeService, decimal.injector);
  Object.assign(v, { id: 'time', title, order: 40.5 });
  // 화면 쪽 설정(기준을 적는 칸)은 나중에 소수 제한에 붙으므로 그때그때 따라간다
  for (const k of ['formulaInput', 'canvasRender', 'dropdownType', 'optionsInput']) Object.defineProperty(v, k, { get: () => decimal[k], set: () => {}, configurable: true });
  return v;
}

// 소수 제한이 등록될 때 시간 제한도 함께 등록한다. 문서의 규칙을 읽기 전이라야 기준 칸을 따라가는 처리에 걸린다
export function addTimeRule(Registry, title) {
  const proto = Registry.prototype;
  if (proto.allDocTime) return;
  proto.allDocTime = true;
  const real = proto.register;
  proto.register = function (v) {
    const own = real.call(this, v);
    if (v.id === 'decimal' && !this.getValidatorItem('time')) real.call(this, timeValidator(v, title()));
    return own;
  };
}
