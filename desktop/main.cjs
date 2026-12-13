// 모두문서 PC 앱(Electron) 메인 프로세스. 빌드한 웹 파일(dist-desktop)을 app://alldoc/ 로 불러온다.
'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const ORIGIN = 'app://alldoc';
const MAX_OPEN_BYTES = 50 * 1024 * 1024; // 앱의 DEFAULT_MAX_BYTES 와 같게
const EXTS = ['hwp', 'hwpx', 'pdf', 'docx', 'xlsx', 'pptx', 'txt', 'md', 'html', 'epub', 'xmind', 'mm', 'opml', 'drawio', 'mmd', 'excalidraw', 'xls', 'json', 'dio', 'vsdx', 'twd', 'whiteboard'];
const ko = /^ko/i.test(app.getLocale() || '');
const L = ko
  ? { leave: '나가기', stay: '취소', msg: '저장하지 않은 변경이 있습니다. 그래도 닫으시겠습니까?', saveTitle: '다른 이름으로 저장', all: '모든 파일' }
  : { leave: 'Leave', stay: 'Cancel', msg: 'You have unsaved changes. Close anyway?', saveTitle: 'Save As', all: 'All files' };

// dist-desktop 는 개발 때는 프로젝트 폴더, 설치본에서는 app.asar 안(app.getAppPath 기준)
const WEB_ROOT = path.join(app.getAppPath(), 'dist-desktop');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.bcmap': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
};

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

let win = null;
let rendererReady = false;
const pending = []; // 화면이 준비되기 전에 들어온 파일

function isOpenable(p) {
  const ext = path.extname(p).slice(1).toLowerCase();
  return EXTS.includes(ext) || /\.drawio\.(svg|png)$/i.test(p);
}
// 명령줄 인자에서 열 파일 경로만 고른다(옵션과 앱 경로는 제외, 존재하는 파일, 지원 확장자만)
function filesFromArgv(argv, workDir) {
  const args = argv.slice(process.defaultApp ? 2 : 1);
  const out = [];
  for (const a of args) {
    if (!a || a.startsWith('-')) continue;
    const p = path.resolve(workDir || process.cwd(), a);
    try {
      if (isOpenable(p) && fs.statSync(p).isFile()) out.push(p);
    } catch { /* 없는 경로는 무시 */ }
  }
  return out;
}

async function readForRenderer(p) {
  try {
    const st = await fs.promises.stat(p);
    if (st.size > MAX_OPEN_BYTES) return { error: 'toobig', name: path.basename(p) };
    const buf = await fs.promises.readFile(p);
    return { name: path.basename(p), bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) };
  } catch {
    return { error: 'read', name: path.basename(p) };
  }
}
async function openPaths(paths) {
  for (const p of paths) {
    const f = await readForRenderer(p);
    if (win && !win.isDestroyed() && rendererReady) win.webContents.send('open-file', f);
    else pending.push(f);
  }
}

function safeHttps(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch { return null; }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 480, minHeight: 360, show: false, autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      allowRunningInsecureContent: false, devTools: !app.isPackaged,
    },
  });
  win.once('ready-to-show', () => win.show());
  // 새 창은 모두 막고, https 주소만 시스템 브라우저로 연다
  win.webContents.setWindowOpenHandler(({ url }) => {
    const u = safeHttps(url);
    if (u) shell.openExternal(u).catch(() => {});
    return { action: 'deny' };
  });
  // 앱 출처(app://alldoc) 밖으로 이동 금지
  const guardNav = (e, url) => {
    let ok = false;
    try { ok = new URL(url).origin === ORIGIN || url.startsWith(ORIGIN + '/'); } catch { /* 거부 */ }
    if (!ok) {
      e.preventDefault();
      const u = safeHttps(url);
      if (u) shell.openExternal(u).catch(() => {});
    }
  };
  win.webContents.on('will-navigate', guardNav);
  win.webContents.on('will-redirect', guardNav);
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  // 저장하지 않은 변경이 있어 화면이 닫기를 막으면 확인창
  win.webContents.on('will-prevent-unload', (e) => {
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: [L.leave, L.stay], defaultId: 1, cancelId: 1, message: L.msg, noLink: true });
    if (r === 0) e.preventDefault(); // 닫기 진행
  });
  win.on('closed', () => { win = null; rendererReady = false; });
  win.loadURL(ORIGIN + '/index.html');
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv, workDir) => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    openPaths(filesFromArgv(argv, workDir));
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    // 권한 요청(카메라, 위치 등)은 모두 거부
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    session.defaultSession.setPermissionCheckHandler(() => false);

    protocol.handle('app', async (request) => {
      let rel;
      try {
        const u = new URL(request.url);
        if (u.host !== 'alldoc') return new Response('Forbidden', { status: 403 });
        rel = decodeURIComponent(u.pathname);
      } catch { return new Response('Bad Request', { status: 400 }); }
      if (rel === '/' || rel === '') rel = '/index.html';
      const full = path.normalize(path.join(WEB_ROOT, rel));
      // 폴더 밖 접근 차단
      if (full !== WEB_ROOT && !full.startsWith(WEB_ROOT + path.sep)) return new Response('Forbidden', { status: 403 });
      try {
        const data = await fs.promises.readFile(full);
        return new Response(data, { status: 200, headers: { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' } });
      } catch {
        return new Response('Not Found', { status: 404 });
      }
    });

    ipcMain.on('renderer-ready', (e) => {
      if (!win || e.sender !== win.webContents) return;
      rendererReady = true;
      while (pending.length) win.webContents.send('open-file', pending.shift());
    });
    ipcMain.handle('save-file', async (e, name, bytes) => {
      if (!win || e.sender !== win.webContents) throw new Error('forbidden');
      if (typeof name !== 'string' || !(bytes instanceof Uint8Array)) throw new Error('bad args');
      const safeName = path.basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'document';
      const ext = path.extname(safeName).slice(1);
      const r = await dialog.showSaveDialog(win, {
        title: L.saveTitle,
        defaultPath: path.join(app.getPath('documents'), safeName),
        filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }, { name: L.all, extensions: ['*'] }] : [{ name: L.all, extensions: ['*'] }],
      });
      if (r.canceled || !r.filePath) return { canceled: true, name: safeName };
      await fs.promises.writeFile(r.filePath, bytes);
      return { canceled: false, name: path.basename(r.filePath) };
    });
    ipcMain.handle('open-external', (e, url) => {
      if (!win || e.sender !== win.webContents) throw new Error('forbidden');
      const u = safeHttps(url);
      if (!u) throw new Error('only https');
      return shell.openExternal(u);
    });

    createWindow();
    const first = filesFromArgv(process.argv);
    if (first.length) openPaths(first);
  });

  app.on('window-all-closed', () => app.quit());
}
