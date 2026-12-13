// 34A단계: .drawio.svg / .drawio.png 는 품은 XML 을 꺼내 drawio 편집기로 열고, 저장할 때 같은 형식(그림 + XML)으로 다시 만든다.
// .vsdx 는 drawio 로 바꿔 열고 .drawio 로 저장한다.
import { t } from '../common/i18n.js';
import { extractFromSvg, extractFromPng, embedInSvg, embedInPng, vsdxToMxfile } from './drawioformats.js';
import { renameExt, addNotice, asConverted } from '../common/convertopen.js';

const enc = new TextEncoder();

export async function mountDrawioImage(container, ctx, kind) {
  const xml = kind === 'png' ? extractFromPng(ctx.bytes) : extractFromSvg(ctx.bytes);
  addNotice(container, kind === 'png'
    ? t('drawio 그림 파일(.drawio.png)입니다. 저장하면 지금 페이지 그림을 다시 그리고 도형 정보를 함께 넣어 같은 형식으로 저장합니다(그림은 이 앱의 단순 그리기 모양).')
    : t('drawio 그림 파일(.drawio.svg)입니다. 저장하면 지금 페이지 그림을 다시 그리고 도형 정보를 함께 넣어 같은 형식으로 저장합니다(그림은 이 앱의 단순 그리기 모양).'), 'dx-img-note');
  const viewer = await (await import('./drawioview.js')).mountDrawio(container, { ...ctx, bytes: enc.encode(xml) });
  const inner = viewer.getSave.bind(viewer);
  viewer.getSave = async () => {
    const { bytes } = await inner();
    const x = new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');
    const svg = viewer.exportSvg();
    if (kind === 'svg') return { bytes: enc.encode(embedInSvg(svg, x)), mime: 'image/svg+xml' };
    const { svgToPng } = await import('../export/raster.js');
    const { png } = await svgToPng(svg, { scale: 1 });
    return { bytes: embedInPng(png, x), mime: 'image/png' };
  };
  return viewer;
}

export async function mountVsdx(container, ctx) {
  const r = await vsdxToMxfile(ctx.bytes);
  const saveName = renameExt(ctx.name, 'drawio');
  const extra = [];
  if (r.lost.group) extra.push(t('묶음 {n}개는 풀어서 옮김', { n: r.lost.group }));
  if (r.lost.image) extra.push(t('그림·삽입 개체 {n}개는 빈 상자로 옮김', { n: r.lost.image }));
  addNotice(container, t('비지오(.vsdx) 파일을 drawio 도형으로 바꿔 열었습니다. 위치, 크기, 글, 연결선만 옮기며 모양은 사각형, 타원, 마름모로 단순해지고 색·선 서식은 옮기지 않습니다.') + (extra.length ? ' ' + extra.join(', ') + '.' : '') + ' ' + t('저장하면 .drawio 파일로 저장됩니다.'), 'vsdx-note');
  const viewer = await (await import('./drawioview.js')).mountDrawio(container, { ...ctx, name: saveName, bytes: enc.encode(r.xml) });
  return asConverted(viewer, { saveName, saveType: 'drawio', warn: t('이 문서는 비지오(.vsdx)에서 바꾼 것이라 {name} (drawio 형식)으로 저장됩니다. 원본 .vsdx 파일은 바뀌지 않습니다. 계속할까요?', { name: saveName }) });
}
