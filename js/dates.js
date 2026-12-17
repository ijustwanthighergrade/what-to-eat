// 日期工具（純函式）。日期一律用本地日曆日的 "YYYY-MM-DD" 字串。

export function todayStr(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDateStr(s) {
  if (typeof s !== 'string') return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** a 到 b 差幾天（b - a）。b 比 a 晚為正數。 */
export function daysBetween(a, b) {
  const pa = DATE_RE.exec(a);
  const pb = DATE_RE.exec(b);
  if (!pa || !pb) return NaN;
  const ta = Date.UTC(Number(pa[1]), Number(pa[2]) - 1, Number(pa[3]));
  const tb = Date.UTC(Number(pb[1]), Number(pb[2]) - 1, Number(pb[3]));
  return Math.round((tb - ta) / 86400000);
}

/**
 * 紀錄日期 dateStr 是否在「最近 n 天」內。
 * 定義：今天算第 0 天；n=3 代表今天、昨天、前天（差 0、1、2 天）算在內，差 3 天不算。
 * n <= 0 一律回 false。日期格式不合的紀錄回 false。未來日期（差距為負）視為在內。
 */
export function isWithinDays(dateStr, today, n) {
  if (!(n > 0)) return false;
  const diff = daysBetween(dateStr, today);
  if (Number.isNaN(diff)) return false;
  return diff < n;
}
