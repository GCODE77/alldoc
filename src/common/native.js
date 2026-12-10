// 안드로이드 앱(Capacitor) 전용 연결부. 브라우저와 PWA에서는 isNative 가 false 이고 아무것도 하지 않는다.
// 네이티브 쪽은 android/app/src/main/java/kr/docedit/app/DocBridgePlugin.java 이다.
import { Capacitor, registerPlugin } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();
// PC 앱(Electron): desktop/preload.cjs 가 window.alldocDesktop 을 노출한다. 브라우저와 APK 에서는 undefined.
const D = typeof window !== 'undefined' ? window.alldocDesktop : undefined;
export const isDesktop = !!(D && D.isDesktop === true);

const DocBridge = isNative ? registerPlugin('DocBridge') : null;

const CHUNK = 512 * 1024; // 한 번에 넘기는 바이트 수(base64 로 약 700KB)

function toBase64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

// 다운로드 폴더에 저장. 반환: { name(실제 저장된 이름), uri }
export async function nativeSave(name, bytes, mime) {
  await DocBridge.beginSave({ name, mime });
  try {
    for (let i = 0; i < bytes.length; i += CHUNK) await DocBridge.appendChunk({ data: toBase64(bytes.subarray(i, Math.min(i + CHUNK, bytes.length))) });
    return await DocBridge.finishSave();
  } catch (e) {
    try { await DocBridge.abortSave(); } catch { /* 무시 */ }
    throw e;
  }
}

// 설치 파일 주소를 시스템 브라우저(다운로드)로 연다. 주소 검증은 네이티브에서도 한다.
export function nativeOpenExternal(url) {
  if (isDesktop) return D.openExternal(url);
  return DocBridge.openExternal({ url });
}

// PC 앱: 다른 이름으로 저장 대화상자. 반환 { name, canceled }
export async function desktopSave(name, bytes) {
  return D.saveFile(name, bytes);
}

export function nativeShare(uri, mime) {
  return DocBridge.shareSaved({ uri, mime });
}

// 연결 프로그램과 공유로 들어온 파일. onFile(File) 은 파일을 열고, onError(code) 는 오류 화면을 띄운다.
export async function initIncoming(onFile, onError) {
  if (isDesktop) {
    D.onOpenFile(async (f) => {
      if (!f || f.error) { onError(f && f.error === 'toobig' ? 'toobig' : 'read'); return; }
      try { await onFile(new File([f.bytes], f.name)); } catch { onError('read'); }
    });
    return;
  }
  if (!isNative) return;
  const seen = new Set();
  const handle = async (info) => {
    if (!info || !info.id || seen.has(info.id)) return;
    seen.add(info.id);
    if (info.error) {
      onError(info.error);
      return;
    }
    try {
      const res = await fetch(Capacitor.convertFileSrc('file://' + info.path));
      if (!res.ok) throw new Error('읽기 실패 ' + res.status);
      const blob = await res.blob();
      await onFile(new File([blob], info.name));
    } catch {
      onError('read');
    } finally {
      try { await DocBridge.discardIncoming({ id: info.id }); } catch { /* 무시 */ }
    }
  };
  await DocBridge.addListener('incomingFile', handle);
  handle(await DocBridge.getPendingFile());
}
