// 글자 수와 단어 수. 한글, 한자, 가나와 전각 부호는 한 글자를 한 단어로, 나머지는 이어진 글자와 숫자를 한 단어로 센다.
const WIDE = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\u3001-\u303f\u30fb\u30fc\uff01-\uffe6]/u;
const LETTER = /[\p{L}\p{N}\p{M}]/u;
const JOINER = /['-]/; // don't, well-known 은 한 단어

export function countWords(text) {
  let n = 0;
  let inWord = false;
  const chars = [...String(text)];
  chars.forEach((ch, i) => {
    if (WIDE.test(ch)) { n++; inWord = false; } else if (LETTER.test(ch)) { if (!inWord) n++; inWord = true; } else if (!(inWord && JOINER.test(ch) && LETTER.test(chars[i + 1] || ''))) inWord = false;
  });
  return n;
}

// 문단 글 목록 -> { words, charsWithSpaces, charsNoSpaces, paragraphs }
export function textStats(paragraphs) {
  const sum = { words: 0, charsWithSpaces: 0, charsNoSpaces: 0, paragraphs: 0 };
  for (const p of [].concat(paragraphs)) {
    const s = String(p).replace(/[\r\n]/g, '');
    sum.words += countWords(s);
    sum.charsWithSpaces += [...s].length;
    sum.charsNoSpaces += [...s.replace(/\s/g, '')].length;
    if (s.trim()) sum.paragraphs++;
  }
  return sum;
}
