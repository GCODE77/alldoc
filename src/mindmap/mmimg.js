// 마인드맵 그림 도우미(29단계, 자체 설계). DOM 이 없다. 파일 맨 앞 바이트(매직 넘버)로 형식을 판별하고 크기를 읽는다.
export const MAX_MM_IMAGE = 3 * 1024 * 1024; // 그림 한 장의 상한(바이트)
export const IMG_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };

// bytes -> 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | ''
export function sniffImage(b) {
  if (!(b instanceof Uint8Array) || b.length < 12) return '';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return 'image/gif';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return '';
}

const u16be = (b, i) => (b[i] << 8) | b[i + 1];
const u32be = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const u16le = (b, i) => b[i] | (b[i + 1] << 8);
const u24le = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);

// 그림 가로세로(픽셀). 못 읽으면 null.
export function imageSize(b) {
  const m = sniffImage(b);
  try {
    if (m === 'image/png' && b.length >= 24) return { w: u32be(b, 16), h: u32be(b, 20) };
    if (m === 'image/gif') return { w: u16le(b, 6), h: u16le(b, 8) };
    if (m === 'image/jpeg') {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const mk = b[i + 1];
        if (mk === 0xff) { i++; continue; }
        if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) return { h: u16be(b, i + 5), w: u16be(b, i + 7) };
        i += 2 + u16be(b, i + 2);
      }
      return null;
    }
    if (m === 'image/webp') {
      const k = String.fromCharCode(b[12], b[13], b[14], b[15]);
      if (k === 'VP8 ' && b.length >= 30) return { w: u16le(b, 26) & 0x3fff, h: u16le(b, 28) & 0x3fff };
      if (k === 'VP8L' && b.length >= 25) { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
      if (k === 'VP8X' && b.length >= 30) return { w: u24le(b, 24) + 1, h: u24le(b, 27) + 1 };
    }
  } catch {
    return null;
  }
  return null;
}

// 화면에 그릴 크기: 최대 maxW x maxH 안에 비율을 지켜 맞춘다(확대는 하지 않는다).
export function fitSize(w, h, maxW = 160, maxH = 120) {
  if (!(w > 0) || !(h > 0)) return { w: maxW, h: Math.round(maxH * 0.75) };
  const k = Math.min(1, maxW / w, maxH / h);
  return { w: Math.max(8, Math.round(w * k)), h: Math.max(8, Math.round(h * k)) };
}

export function toDataUri(bytes, mime) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return 'data:' + mime + ';base64,' + btoa(s);
}
// data:image/...;base64,... -> Uint8Array (허용 형식이 아니면 null)
export function fromDataUri(uri) {
  const m = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(uri || ''));
  if (!m) return null;
  const bin = atob(m[2]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
