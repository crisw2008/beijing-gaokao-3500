/** 全站以北京时间（UTC+8，无夏令时）划分日期。 */

export const DAY_MS = 86_400_000;
export const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

export function dateKeyFromMs(ms: number): string {
  return new Date(ms + BEIJING_OFFSET_MS).toISOString().slice(0, 10);
}

export function localDateKey(value: Date | string | number = new Date()): string {
  const ms = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value);
  return dateKeyFromMs(ms);
}

/** 把日期键转成用于日历计算的 UTC 零点（只做日期加减，不代表真实 UTC 瞬间）。 */
function calendarUtcMs(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDays(dateKey: string, delta: number): string {
  return new Date(calendarUtcMs(dateKey) + delta * DAY_MS).toISOString().slice(0, 10);
}

export function dayDiff(later: string, earlier: string): number {
  return Math.round((calendarUtcMs(later) - calendarUtcMs(earlier)) / DAY_MS);
}

export function startOfDayMs(dateKey: string): number {
  return calendarUtcMs(dateKey) - BEIJING_OFFSET_MS;
}

export function endOfDayMs(dateKey: string): number {
  return startOfDayMs(dateKey) + DAY_MS;
}

export function weekKey(dateKey: string): string {
  // 周一为一周的开始
  const ms = calendarUtcMs(dateKey);
  const dow = new Date(ms).getUTCDay(); // 0=周日
  const back = (dow + 6) % 7;
  return new Date(ms - back * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetweenInclusive(from: string, to: string): string[] {
  const out: string[] = [];
  const diff = dayDiff(to, from);
  for (let i = 0; i <= diff; i += 1) out.push(addDays(from, i));
  return out;
}

export function lastNDates(end: string, n: number): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i -= 1) out.push(addDays(end, -i));
  return out;
}

export function formatDayLabel(dateKey: string): string {
  const today = localDateKey();
  if (dateKey === today) return '今天';
  if (dateKey === addDays(today, -1)) return '昨天';
  if (dateKey === addDays(today, 1)) return '明天';
  const [y, m, d] = dateKey.split('-');
  const currentYear = today.slice(0, 4);
  return y === currentYear ? `${Number(m)}月${Number(d)}日` : `${y}年${Number(m)}月${Number(d)}日`;
}

export function formatFullDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-');
  const dow = ['日', '一', '二', '三', '四', '五', '六'][new Date(calendarUtcMs(dateKey)).getUTCDay()];
  return `${y}年${Number(m)}月${Number(d)}日 星期${dow}`;
}

export function formatDateTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ms));
}

export function formatTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ms));
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 分钟';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return '不足 1 分钟';
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
}

export function formatMinutesFromMs(ms: number): number {
  return Math.max(0, Math.round(ms / 60_000));
}

export function monthsBack(n: number, today = localDateKey()): string[] {
  const out: string[] = [];
  const [y, m] = today.split('-').map(Number);
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}
