// 17단계 새로 만들기 시트: 템플릿을 골라 새 문서(탭)를 만든다.
import { TEMPLATES } from './templates.js';
import { t } from '../common/i18n.js';

export function openNewSheet({ onPick }) {
  document.getElementById('new-sheet')?.remove();
  const ov = document.createElement('div');
  ov.id = 'new-sheet';
  ov.className = 'overlay';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-label', t('새로 만들기'));
  const sheet = document.createElement('section');
  sheet.className = 'sheet';
  const head = document.createElement('header');
  const h = document.createElement('h2');
  h.textContent = t('새로 만들기');
  const close = document.createElement('button');
  close.type = 'button';
  close.id = 'new-sheet-close';
  close.textContent = t('닫기');
  head.append(h, close);
  const p = document.createElement('p');
  p.className = 'tm';
  p.textContent = t('만들 문서 종류를 고르세요. 저장하기 전까지는 이 기기에 파일이 만들어지지 않습니다.');
  const grid = document.createElement('div');
  grid.className = 'new-grid';
  const done = () => ov.remove();
  for (const tpl of TEMPLATES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'new-item';
    b.dataset.template = tpl.id;
    const ic = document.createElement('span');
    ic.className = 'new-ico';
    ic.setAttribute('aria-hidden', 'true');
    ic.textContent = tpl.icon;
    const lb = document.createElement('span');
    lb.className = 'new-label';
    lb.textContent = tpl.label;
    const ex = document.createElement('span');
    ex.className = 'new-ext';
    ex.textContent = '.' + tpl.ext;
    b.append(ic, lb, ex);
    b.addEventListener('click', () => {
      done();
      onPick(tpl.id);
    });
    grid.appendChild(b);
  }
  close.addEventListener('click', done);
  ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(); });
  ov.addEventListener('click', (e) => { if (e.target === ov) done(); });
  sheet.append(head, p, grid);
  ov.appendChild(sheet);
  document.body.appendChild(ov);
  grid.querySelector('button')?.focus();
}
