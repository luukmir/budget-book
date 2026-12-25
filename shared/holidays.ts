import {
  CARD_DEFINITIONS,
  type CardSchedule,
  type CardSchedules,
  type CardSource,
} from './types.js';

function resolveCardSchedule(
  card: CardSource,
  schedules?: Partial<CardSchedules>
): CardSchedule {
  const def = CARD_DEFINITIONS[card];
  const custom = schedules?.[card];
  return {
    closingDay: custom?.closingDay ?? def.closingDay,
    paymentDay: custom?.paymentDay ?? def.paymentDay,
  };
}

/**
 * Format Date parts (year, month 1-12, day 1-31) to YYYY-MM-DD.
 */
export function formatDateParts(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parse YYYY-MM-DD into { year, month (1-12), day (1-31) }.
 */
export function parseDateParts(dateStr: string): { year: number; month: number; day: number } {
  const [y, m, d] = dateStr.split('-').map(Number);
  return { year: y, month: m, day: d };
}

/**
 * Get current JST date as YYYY-MM-DD.
 */
export function getTodayJST(now: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(now);
}

/**
 * Return UTC Date for calendar arithmetic without DST/timezone drift.
 */
function toUtcDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

export function addDays(dateStr: string, days: number): string {
  const { year, month, day } = parseDateParts(dateStr);
  const dt = toUtcDate(year, month, day);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatDateParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function getDayOfWeek(dateStr: string): number {
  const { year, month, day } = parseDateParts(dateStr);
  return toUtcDate(year, month, day).getUTCDay(); // 0=Sun .. 6=Sat
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Return Nth weekday (1-indexed nth, weekday 0=Sun..6=Sat) in given year/month (1-12).
 */
function getNthWeekday(year: number, month: number, weekday: number, nth: number): number {
  const firstDow = toUtcDate(year, month, 1).getUTCDay();
  const offset = (weekday - firstDow + 7) % 7;
  return 1 + offset + (nth - 1) * 7;
}

/**
 * Approximate Vernal Equinox Day (春分の日) in Japan (valid 1980-2099).
 */
function getVernalEquinoxDay(year: number): number {
  return Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}

/**
 * Approximate Autumnal Equinox Day (秋分の日) in Japan (valid 1980-2099).
 */
function getAutumnalEquinoxDay(year: number): number {
  return Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}

const holidayCache = new Map<number, Set<string>>();

/**
 * Compute all Japanese national holidays (国民の祝日, 振替休日, 国民の休日)
 * plus Japanese bank year-end/new-year holidays (12/31, 1/2, 1/3) for a given year.
 */
export function getJapaneseBankHolidays(year: number): Set<string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;

  const baseHolidays = new Set<string>();
  const add = (m: number, d: number) => baseHolidays.add(formatDateParts(year, m, d));

  // Fixed & Happy Monday national holidays (post-2020 rules)
  add(1, 1); // 元日
  add(1, getNthWeekday(year, 1, 1, 2)); // 成人の日 (2nd Monday of Jan)
  add(2, 11); // 建国記念の日
  add(2, 23); // 天皇誕生日
  add(3, getVernalEquinoxDay(year)); // 春分の日
  add(4, 29); // 昭和の日
  add(5, 3); // 憲法記念日
  add(5, 4); // みどりの日
  add(5, 5); // こどもの日
  add(7, getNthWeekday(year, 7, 1, 3)); // 海の日 (3rd Monday of Jul)
  add(8, 11); // 山の日
  add(9, getNthWeekday(year, 9, 1, 3)); // 敬老の日 (3rd Monday of Sep)
  add(9, getAutumnalEquinoxDay(year)); // 秋分の日
  add(10, getNthWeekday(year, 10, 1, 2)); // スポーツの日 (2nd Monday of Oct)
  add(11, 3); // 文化の日
  add(11, 23); // 勤労感謝の日

  const allHolidays = new Set<string>(baseHolidays);

  // 振替休日 (Substitute holidays): if a national holiday is Sunday, next non-holiday day becomes holiday
  for (const h of Array.from(baseHolidays).sort()) {
    if (getDayOfWeek(h) === 0) {
      let next = addDays(h, 1);
      while (allHolidays.has(next)) {
        next = addDays(next, 1);
      }
      allHolidays.add(next);
    }
  }

  // 国民の休日 (Citizens' Holiday): a day sandwiched between two national holidays (not Sunday)
  for (const h of Array.from(baseHolidays)) {
    const plus2 = addDays(h, 2);
    if (baseHolidays.has(plus2)) {
      const between = addDays(h, 1);
      if (getDayOfWeek(between) !== 0 && !allHolidays.has(between)) {
        allHolidays.add(between);
      }
    }
  }

  // 銀行休業日 (Bank Act: Dec 31, Jan 2, Jan 3)
  allHolidays.add(formatDateParts(year, 1, 2));
  allHolidays.add(formatDateParts(year, 1, 3));
  allHolidays.add(formatDateParts(year, 12, 31));

  holidayCache.set(year, allHolidays);
  return allHolidays;
}

/**
 * Returns true if dateStr (YYYY-MM-DD) is a weekend or Japanese bank holiday.
 */
export function isJapaneseBankHoliday(dateStr: string): boolean {
  const dow = getDayOfWeek(dateStr);
  if (dow === 0 || dow === 6) return true;
  const { year } = parseDateParts(dateStr);
  return getJapaneseBankHolidays(year).has(dateStr);
}

/**
 * If dateStr falls on a weekend or Japanese bank holiday, roll forward to the next business day.
 */
export function adjustToNextBusinessDay(dateStr: string): string {
  let current = dateStr;
  while (isJapaneseBankHoliday(current)) {
    current = addDays(current, 1);
  }
  return current;
}

/**
 * Get the actual bank withdrawal date for a card in a given billing year/month (1-12).
 */
export function getCardPaymentDateForMonth(
  card: CardSource,
  year: number,
  month: number,
  schedules?: Partial<CardSchedules>
): string {
  const { paymentDay } = resolveCardSchedule(card, schedules);
  const days = getDaysInMonth(year, month);
  const clampedDay = Math.min(paymentDay, days);
  const nominal = formatDateParts(year, month, clampedDay);
  return adjustToNextBusinessDay(nominal);
}

/**
 * Compute the scheduled withdrawal date (due_date) for an expense charged on `expenseDate`
 * using the card's standard closing day and payment day (rolled to next business day).
 *
 * - SMBC (月末締め / 翌月26日払い): always next month's 26th (adjusted)
 * - JCB (15日締め / 翌月10日払い): day <= 15 -> next month 10th; day > 15 -> +2 months 10th
 * - View (5日締め / 翌月4日払い): day <= 5 -> next month 4th; day > 5 -> +2 months 4th
 */
export function calculateCardDueDate(
  card: CardSource,
  expenseDate: string,
  schedules?: Partial<CardSchedules>
): string {
  const schedule = resolveCardSchedule(card, schedules);
  const { year, month, day } = parseDateParts(expenseDate);
  const closingDay = Math.min(schedule.closingDay, getDaysInMonth(year, month));
  const monthsToAdd = day <= closingDay ? 1 : 2;

  const totalMonths = year * 12 + (month - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  return getCardPaymentDateForMonth(card, targetYear, targetMonth, schedules);
}

/**
 * Get the next month's bank withdrawal date for a card given a billing year-month (YYYY-MM).
 * Used for subscriptions: "カードの場合は登録月の次の支払日で精算".
 */
export function getSubscriptionCardDueDate(
  card: CardSource,
  billingYearMonth: string,
  schedules?: Partial<CardSchedules>
): string {
  const [year, month] = billingYearMonth.split('-').map(Number);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return getCardPaymentDateForMonth(card, nextYear, nextMonth, schedules);
}

/**
 * Get the scheduled cash withdrawal date for a subscription in a given year-month (YYYY-MM).
 * Clamps billingDay (1-31) to the last day of the month (e.g., 31 in Feb -> Feb 28/29).
 */
export function getSubscriptionCashDebitDate(
  billingDay: number | null | undefined,
  billingYearMonth: string
): string {
  const [year, month] = billingYearMonth.split('-').map(Number);
  const days = getDaysInMonth(year, month);
  const clampedDay = Math.min(Math.max(1, billingDay ?? 1), days);
  return formatDateParts(year, month, clampedDay);
}

/**
 * Get the next upcoming payment date (>= fromDate) for a card.
 */
export function getNextCardPaymentDate(
  card: CardSource,
  fromDate: string,
  schedules?: Partial<CardSchedules>
): string {
  const { year, month } = parseDateParts(fromDate);
  const thisMonthDue = getCardPaymentDateForMonth(card, year, month, schedules);
  if (thisMonthDue >= fromDate) {
    return thisMonthDue;
  }
  const nextMonthYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return getCardPaymentDateForMonth(card, nextMonthYear, nextMonth, schedules);
}

/**
 * Sunday-start week boundaries for a given YYYY-MM-DD date.
 */
export function getSundayWeekRange(dateStr: string): { start: string; end: string } {
  const dow = getDayOfWeek(dateStr); // 0=Sun..6=Sat
  const start = addDays(dateStr, -dow);
  const end = addDays(start, 6);
  return { start, end };
}

/**
 * Month boundaries (1st to last day of month) for YYYY-MM.
 */
export function getMonthRange(yearMonth: string): { start: string; end: string; days: number } {
  const [year, month] = yearMonth.split('-').map(Number);
  const days = getDaysInMonth(year, month);
  return {
    start: formatDateParts(year, month, 1),
    end: formatDateParts(year, month, days),
    days,
  };
}

/**
 * Shift a YYYY-MM string by deltaMonths (positive or negative).
 */
export function shiftYearMonth(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split('-').map(Number);
  const total = y * 12 + (m - 1) + deltaMonths;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}`;
}

/**
 * Inclusive number of calendar days between startDateStr and endDateStr (YYYY-MM-DD).
 */
export function diffDaysInclusive(startDateStr: string, endDateStr: string): number {
  const s = parseDateParts(startDateStr);
  const e = parseDateParts(endDateStr);
  const msPerDay = 24 * 60 * 60 * 1000;
  const diff = Math.round(
    (toUtcDate(e.year, e.month, e.day).getTime() - toUtcDate(s.year, s.month, s.day).getTime()) /
      msPerDay
  );
  return Math.max(1, diff + 1);
}
