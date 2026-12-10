// 그림 파일 고르기(28단계 공용): 사용자가 고른 그림 하나를 data: 주소로 읽는다. 외부 요청 없음.
import { t } from './i18n.js';

export const IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp'];

// 고른 파일 -> { dataUri, name } | null(취소) . 허용하지 않는 형식/크기면 오류를 던진다(userMessage).
export function pickImageDataUri(maxBytes = 3 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = IMAGE_MIMES.join(',');
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      inp.remove();
      if (!f) { resolve(null); return; }
      const fail = (m) => { const e = new Error(m); e.userMessage = m; reject(e); };
      if (!IMAGE_MIMES.includes(f.type)) { fail(t('PNG, JPEG, GIF, WebP, BMP 그림만 넣을 수 있습니다.')); return; }
      if (f.size > maxBytes) { fail(t('그림이 너무 큽니다({mb}MB 이하).', { mb: Math.floor(maxBytes / 1048576) })); return; }
      const fr = new FileReader();
      fr.onload = () => resolve({ dataUri: String(fr.result), name: f.name });
      fr.onerror = () => fail(t('그림을 읽지 못했습니다.'));
      fr.readAsDataURL(f);
    });
    inp.addEventListener('cancel', () => { inp.remove(); resolve(null); });
    inp.click();
  });
}
