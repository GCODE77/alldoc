// 모두문서 PC 앱 preload. 샌드박스 안에서 돌고, 화면에는 아래의 최소 API 만 노출한다(Node, ipcRenderer 는 노출하지 않는다).
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

let handler = null;
const queue = [];
ipcRenderer.on('open-file', (_e, f) => {
  if (handler) handler(f);
  else queue.push(f);
});

contextBridge.exposeInMainWorld('alldocDesktop', {
  isDesktop: true,
  platform: process.platform,
  // 파일 연결(더블클릭), 두 번째 실행으로 들어온 파일. cb({ name, bytes: Uint8Array } | { error })
  onOpenFile(cb) {
    if (typeof cb !== 'function') return;
    handler = cb;
    while (queue.length) cb(queue.shift());
    ipcRenderer.send('renderer-ready');
  },
  // 다른 이름으로 저장 대화상자. 반환 Promise<{ name, canceled }>
  saveFile(name, bytes) {
    return ipcRenderer.invoke('save-file', String(name), bytes);
  },
  // https 주소만 시스템 브라우저로 연다(검증은 main 에서도 한다)
  openExternal(url) {
    return ipcRenderer.invoke('open-external', String(url));
  },
});
