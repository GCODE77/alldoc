// 파일 라이브러리 저장소: 기기 안 IndexedDB(blob 과 메타). 네트워크를 쓰지 않는다.
// 백엔드를 주입할 수 있게 해 Node 시험에서는 메모리 백엔드를 쓴다. 파일 바이트와 메타는 한 번의 쓰기(트랜잭션)로 함께 바뀐다.
import { t } from '../common/i18n.js';
import { sanitizeView } from '../common/autosave.js';
import { LIB_CAP_BYTES, validateName, typeOfName, wouldExceed, totalBytes, uniqueName, validateFolderName, descendantIds, folderDepth, FOLDER_MAX_DEPTH, keepExtension } from './libcore.js';

export class LibraryError extends Error {
  constructor(code, userMessage) { super(code); this.code = code; this.userMessage = userMessage; }
}

export function memoryBackend() {
  const s = { files: new Map(), blobs: new Map(), folders: new Map() };
  const clone = (v) => (v instanceof Uint8Array ? v.slice() : structuredClone(v));
  return {
    async getAll(store) { return [...s[store].values()].map(clone); },
    async get(store, key) { const v = s[store].get(key); return v === undefined ? undefined : clone(v); },
    async write(puts, dels) {
      for (const [store, key, value] of puts) s[store].set(key, clone(value));
      for (const [store, key] of dels) s[store].delete(key);
    },
    async clear() { for (const m of Object.values(s)) m.clear(); },
  };
}

// 브라우저 IndexedDB. 열 수 없으면(사생활 보호 모드 등) 던진다 -> 호출한 쪽이 "사용할 수 없음"으로 처리한다.
export function idbBackend(dbName = 'alldoc-library') {
  let dbp = null;
  const open = () => {
    if (!dbp) {
      dbp = new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'));
        const rq = indexedDB.open(dbName, 1);
        rq.onupgradeneeded = () => {
          const db = rq.result;
          for (const n of ['files', 'blobs', 'folders']) if (!db.objectStoreNames.contains(n)) db.createObjectStore(n);
        };
        rq.onsuccess = () => resolve(rq.result);
        rq.onerror = () => reject(rq.error || new Error('idb open'));
        rq.onblocked = () => reject(new Error('idb blocked'));
      });
    }
    return dbp;
  };
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('abort')); });
  return {
    async getAll(store) { const db = await open(); return req(db.transaction(store).objectStore(store).getAll()); },
    async get(store, key) { const db = await open(); return req(db.transaction(store).objectStore(store).get(key)); },
    async write(puts, dels) {
      const db = await open();
      const names = [...new Set([...puts.map((p) => p[0]), ...dels.map((d) => d[0])])];
      if (!names.length) return;
      const tx = db.transaction(names, 'readwrite');
      for (const [store, key, value] of puts) tx.objectStore(store).put(value, key);
      for (const [store, key] of dels) tx.objectStore(store).delete(key);
      await done(tx);
    },
    async clear() {
      const db = await open();
      const tx = db.transaction(['files', 'blobs', 'folders'], 'readwrite');
      for (const n of ['files', 'blobs', 'folders']) tx.objectStore(n).clear();
      await done(tx);
    },
  };
}

let seq = 0;
function newId() {
  try { if (globalThis.crypto && globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID(); } catch { /* 아래로 */ }
  return Date.now().toString(36) + '-' + (seq++).toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

export function createLibrary(backend, { cap = LIB_CAP_BYTES, now = () => Date.now() } = {}) {
  let files = [];
  let folders = [];
  let ready = false;
  const subs = new Set();
  const emit = () => { for (const f of subs) { try { f(); } catch { /* 구독자 오류는 무시 */ } } };
  const meta = (id) => files.find((x) => x.id === id) || null;
  const put = (m) => { const i = files.findIndex((x) => x.id === m.id); if (i < 0) files.push(m); else files[i] = m; };
  const tooBig = () => new LibraryError('cap', t('라이브러리 용량({max})을 넘어 저장하지 못했습니다. 안 쓰는 파일을 지워 주세요.', { max: Math.round(cap / 1048576) + 'MB' }));
  const missing = () => new LibraryError('missing', t('라이브러리에 없는 파일입니다.'));

  return {
    async init() {
      files = (await backend.getAll('files')).filter((x) => x && x.id);
      folders = (await backend.getAll('folders')).filter((x) => x && x.id);
      ready = true;
      emit();
    },
    get ready() { return ready; },
    onChange(fn) { subs.add(fn); return () => subs.delete(fn); },
    list() { return files.slice(); },
    folders() { return folders.slice(); },
    get(id) { return meta(id); },
    total() { return totalBytes(files); },
    cap,

    // 새 파일 추가: 바이트와 메타를 함께 쓴다. 한도를 넘으면 아무것도 쓰지 않고 LibraryError('cap').
    async add({ name, bytes, folderId = null, type = null }) {
      const v = validateName(name);
      if (!v.ok) throw new LibraryError('name', v.message);
      if (wouldExceed(files, bytes.length, null, cap)) throw tooBig();
      const taken = files.filter((x) => (x.folderId || null) === (folderId || null)).map((x) => x.name);
      const ts = now();
      const m = { id: newId(), name: uniqueName(v.name, taken), type: type || typeOfName(v.name) || 'txt', size: bytes.length, folderId: folderId || null, updatedAt: ts, favorite: false, lastOpened: ts };
      await backend.write([['files', m.id, m], ['blobs', m.id, bytes]], []);
      put(m);
      emit();
      return { ...m };
    },
    // 저장: 같은 id 의 바이트를 바꾼다(쓰기가 실패하면 원래 사본이 그대로 남는다)
    async updateBytes(id, bytes) {
      const m = meta(id);
      if (!m) throw missing();
      if (wouldExceed(files, bytes.length, id, cap)) throw tooBig();
      const n = { ...m, size: bytes.length, updatedAt: now() };
      await backend.write([['files', id, n], ['blobs', id, bytes]], []);
      put(n);
      emit();
      return { ...n };
    },
    async getBytes(id) {
      const b = await backend.get('blobs', id);
      if (!b) return null;
      return b instanceof Uint8Array ? b : new Uint8Array(b);
    },
    async touchOpened(id) {
      const m = meta(id);
      if (!m) return;
      const n = { ...m, lastOpened: now() };
      await backend.write([['files', id, n]], []);
      put(n);
      emit();
    },
    // 24단계: 마지막 보기 위치(엑셀 시트·셀)를 사본 정보에 적는다. 목록 화면은 다시 그리지 않는다.
    async setView(id, view) {
      const m = meta(id);
      if (!m) return;
      const v = sanitizeView(view);
      if (JSON.stringify(v) === JSON.stringify(m.view || null)) return;
      const n = { ...m };
      if (v) n.view = v; else delete n.view;
      await backend.write([['files', id, n]], []);
      put(n);
    },
    async rename(id, name) {
      const m = meta(id);
      if (!m) throw missing();
      const v = validateName(keepExtension(m.name, String(name || '').trim()));
      if (!v.ok) throw new LibraryError('name', v.message);
      const taken = files.filter((x) => x.id !== id && (x.folderId || null) === (m.folderId || null)).map((x) => x.name);
      const n = { ...m, name: uniqueName(v.name, taken), type: typeOfName(v.name) || m.type };
      await backend.write([['files', id, n]], []);
      put(n);
      emit();
      return { ...n };
    },
    async move(id, folderId) {
      const m = meta(id);
      if (!m) return;
      if (folderId && !folders.some((f) => f.id === folderId)) throw new LibraryError('folder', t('폴더를 찾을 수 없습니다.'));
      const taken = files.filter((x) => x.id !== id && (x.folderId || null) === (folderId || null)).map((x) => x.name);
      const n = { ...m, folderId: folderId || null, name: uniqueName(m.name, taken) };
      await backend.write([['files', id, n]], []);
      put(n);
      emit();
    },
    async setFavorite(id, v) {
      const m = meta(id);
      if (!m) return;
      const n = { ...m, favorite: !!v };
      await backend.write([['files', id, n]], []);
      put(n);
      emit();
    },
    async remove(ids) {
      const set = new Set(ids);
      const dels = [];
      for (const id of set) if (meta(id)) dels.push(['files', id], ['blobs', id]);
      if (!dels.length) return 0;
      await backend.write([], dels);
      files = files.filter((x) => !set.has(x.id));
      emit();
      return dels.length / 2;
    },
    async clearAll() {
      await backend.clear();
      files = [];
      folders = [];
      emit();
    },

    async createFolder(name, parentId = null) {
      const sibs = folders.filter((f) => (f.parentId || null) === (parentId || null)).map((f) => f.name);
      const v = validateFolderName(name, sibs);
      if (!v.ok) throw new LibraryError('name', v.message);
      if (parentId && folderDepth(folders, parentId) >= FOLDER_MAX_DEPTH) throw new LibraryError('depth', t('폴더는 {n}단계까지 만들 수 있습니다.', { n: FOLDER_MAX_DEPTH }));
      const f = { id: newId(), name: v.name, parentId: parentId || null };
      await backend.write([['folders', f.id, f]], []);
      folders.push(f);
      emit();
      return { ...f };
    },
    async renameFolder(id, name) {
      const f = folders.find((x) => x.id === id);
      if (!f) return;
      const sibs = folders.filter((x) => x.id !== id && (x.parentId || null) === (f.parentId || null)).map((x) => x.name);
      const v = validateFolderName(name, sibs);
      if (!v.ok) throw new LibraryError('name', v.message);
      const n = { ...f, name: v.name };
      await backend.write([['folders', id, n]], []);
      folders = folders.map((x) => (x.id === id ? n : x));
      emit();
    },
    // 폴더를 지우면 안의 파일은 지우지 않고 "내 문서"(최상위)로 옮긴다. 하위 폴더도 함께 지운다.
    async deleteFolder(id) {
      const ids = descendantIds(folders, id);
      const puts = [];
      const dels = [...ids].map((fid) => ['folders', fid]);
      const moved = [];
      const rootNames = files.filter((x) => !x.folderId).map((x) => x.name);
      for (const m of files) {
        if (m.folderId && ids.has(m.folderId)) {
          const n = { ...m, folderId: null, name: uniqueName(m.name, rootNames) };
          rootNames.push(n.name);
          moved.push(n);
          puts.push(['files', n.id, n]);
        }
      }
      await backend.write(puts, dels);
      for (const n of moved) put(n);
      folders = folders.filter((f) => !ids.has(f.id));
      emit();
    },
  };
}
