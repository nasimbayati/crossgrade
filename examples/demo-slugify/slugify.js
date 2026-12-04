// Letters that Unicode NFD does not decompose into base letter + accent.
const SPECIAL = {
  ß: 'ss', ẞ: 'ss', ø: 'o', Ø: 'o', æ: 'ae', Æ: 'ae', œ: 'oe', Œ: 'oe',
  đ: 'd', Đ: 'd', ł: 'l', Ł: 'l', þ: 'th', Þ: 'th', ð: 'd', Ð: 'd', ı: 'i',
};

const DEFAULT_MAX = 60;

function toText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  return ''; // objects, arrays, symbols, functions: not a title
}

function limitOf(options) {
  const n = options && typeof options === 'object' ? options.maxLength : undefined;
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_MAX;
}

export function slugify(text, options = {}) {
  const max = limitOf(options);
  const slug = toText(text)
    .replace(/[^\u0000-\u007f]/g, (ch) => SPECIAL[ch] ?? ch)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length <= max) return slug;
  let cut = slug.slice(0, max);
  // Cut at the last dash unless the cut already ends exactly on a word boundary.
  if (slug[max] !== '-') {
    const lastDash = cut.lastIndexOf('-');
    if (lastDash > 0) cut = cut.slice(0, lastDash);
  }
  return cut.replace(/-+$/, '');
}
