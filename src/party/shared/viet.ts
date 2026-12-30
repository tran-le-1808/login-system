/** Tiện ích chữ tiếng Việt: chuẩn hoá, tách âm tiết, kiểm tra âm tiết hợp lệ */

/** chữ thường, dựng sẵn (NFC), gộp khoảng trắng, bỏ ký tự lạ ở hai đầu */
export function normalize(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function syllables(text: string): string[] {
  const n = normalize(text);
  return n ? n.split(' ') : [];
}

// dấu thanh (huyền, sắc, hỏi, ngã, nặng) — dấu mũ / trăng / móc giữ lại
const TONE_MARKS = /[̣̀́̃̉]/g;

/** Bỏ dấu thanh, giữ chữ cái (ă â ê ô ơ ư đ) */
export function stripTone(syl: string): string {
  return syl.normalize('NFD').replace(TONE_MARKS, '').normalize('NFC');
}

/** Bỏ hết dấu (để so gần đúng / tìm kiếm) */
export function plain(text: string): string {
  return normalize(text)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd');
}

/** vần mở oa / oe / uy: dấu kiểu mới (hoà, khoẻ, thuỷ) -> kiểu cũ (hòa, khỏe, thủy) */
const NEW_STYLE_TONE = /(?<!q)(o[aàáảãạeèéẻẽẹ]|u[yỳýỷỹỵ])$/;

/**
 * Đưa âm tiết về một cách đặt dấu thanh duy nhất. Tuỳ bộ gõ, cùng một chữ có thể ra
 * "hòa" hoặc "hoà" — hai chuỗi khác nhau nhưng là một từ.
 */
export function unifyTone(syl: string): string {
  return syl.normalize('NFC').replace(NEW_STYLE_TONE, (rime) => {
    const mark = tone(rime);
    if (!mark) return rime;
    const bare = stripTone(rime);
    return (bare[0] + mark + bare.slice(1)).normalize('NFC');
  });
}

function toneCount(syl: string): number {
  return (syl.normalize('NFD').match(TONE_MARKS) ?? []).length;
}
const SAC = '\u0301';
const NANG = '\u0323';
function tone(syl: string): string {
  const m = syl.normalize('NFD').match(TONE_MARKS);
  return m ? m[0] : '';
}

const INITIAL = /^(ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|[bcdđghklmnprstvx])?/;
const RIME = /^(?:[aăâeêioôơuưy]{1,3})(?:ch|ng|nh|[cmnpt])?$/;

/**
 * Âm tiết có "dáng" tiếng Việt không (lọc chữ bậy kiểu "asdf", "xyz").
 * Không bảo đảm có nghĩa — chỉ dùng cho luật "thoáng".
 */
export function isSyllable(syl: string): boolean {
  if (!syl || syl.length > 8 || !/^\p{L}+$/u.test(syl)) return false;
  if (toneCount(syl) > 1) return false;
  const bare = stripTone(syl);
  const init = bare.match(INITIAL)?.[0] ?? '';
  const rest = bare.slice(init.length);
  if (!rest) return init === 'gi'; // "gì" -> gi + i đã nuốt
  if (!RIME.test(rest)) return false;
  // âm cuối tắc (c, ch, p, t) chỉ đi với thanh sắc / nặng
  if (/(c|ch|p|t)$/.test(rest)) {
    const t = tone(syl);
    if (t !== SAC && t !== NANG) return false;
  }
  return true;
}
