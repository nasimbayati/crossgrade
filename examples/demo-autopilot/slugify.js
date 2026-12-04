// Letters that Unicode NFD does not decompose into a base letter + accent.
const SPECIAL = {
  'ß': 'ss', 'ø': 'o', 'æ': 'ae', 'œ': 'oe',
  'đ': 'd', 'ð': 'd', 'ł': 'l', 'þ': 'th', 'ı': 'i',
};

export function slugify(text, options = {}) {
  const m = options?.maxLength;
  const maxLength = Number.isFinite(m) && m >= 0 ? Math.floor(m) : 60;

  if (typeof text === 'number' || typeof text === 'bigint') text = String(text);
  if (typeof text !== 'string') return '';

  const s = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[ßøæœđðłþı]/g, (c) => SPECIAL[c])
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (s.length <= maxLength) return s;

  let cut = s.slice(0, maxLength);
  if (s[maxLength] !== '-') {
    // The cut lands inside a word: fall back to the last dash boundary if one exists.
    const lastDash = cut.lastIndexOf('-');
    if (lastDash > 0) cut = cut.slice(0, lastDash);
  }
  return cut.replace(/-+$/, '');
}
