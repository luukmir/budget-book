import { getDayOfWeek, parseDateParts } from '../../shared/holidays';

const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];

export function formatYen(amount: number, showPlus = false): string {
  const abs = Math.abs(Math.round(amount)).toLocaleString('ja-JP');
  if (amount < 0) return `-¥${abs}`;
  if (showPlus && amount > 0) return `+¥${abs}`;
  return `¥${abs}`;
}

export function formatDateShort(dateStr: string): string {
  const { month, day } = parseDateParts(dateStr);
  const dow = WEEKDAYS_JA[getDayOfWeek(dateStr)];
  return `${month}/${day}(${dow})`;
}

export function formatDateFull(dateStr: string): string {
  const { year, month, day } = parseDateParts(dateStr);
  const dow = WEEKDAYS_JA[getDayOfWeek(dateStr)];
  return `${year}年${month}月${day}日(${dow})`;
}

export function formatYearMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${y}年${m}月`;
}

export function shiftYearMonth(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split('-').map(Number);
  const total = y * 12 + (m - 1) + deltaMonths;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}`;
}
