import { describe, expect, it } from 'vitest';
import {
  adjustToNextBusinessDay,
  calculateCardDueDate,
  getCardPaymentDateForMonth,
  getJapaneseBankHolidays,
  getMonthRange,
  getSubscriptionCardDueDate,
  getSundayWeekRange,
} from './holidays.js';
import {
  allocateCardSettlements,
  checkCardDebitShortfall,
  getOverdueUnconfirmedSalaries,
} from '../server/accounting.js';

describe('Japanese bank holidays & card due dates', () => {
  it('computes 2026 national holidays including Citizens Holiday (Sept 22)', () => {
    const h2026 = getJapaneseBankHolidays(2026);
    expect(h2026.has('2026-01-01')).toBe(true); // 元日
    expect(h2026.has('2026-01-02')).toBe(true); // 銀行休業日
    expect(h2026.has('2026-01-03')).toBe(true); // 銀行休業日
    expect(h2026.has('2026-01-12')).toBe(true); // 成人の日 (2nd Mon)
    expect(h2026.has('2026-05-06')).toBe(true); // 振替休日 (May 3 is Sun -> May 6)
    expect(h2026.has('2026-09-21')).toBe(true); // 敬老の日
    expect(h2026.has('2026-09-22')).toBe(true); // 国民の休日
    expect(h2026.has('2026-09-23')).toBe(true); // 秋分の日
    expect(h2026.has('2026-12-31')).toBe(true); // 銀行休業日
  });

  it('rolls SMBC (26th), JCB (10th), and View (4th) forward across weekends and holidays', () => {
    // 2026-12-26 is Saturday -> Monday 2026-12-28
    expect(getCardPaymentDateForMonth('smbc', 2026, 12)).toBe('2026-12-28');

    // 2027-01-10 is Sunday, 2027-01-11 is 成人の日 (2nd Mon of Jan) -> Tuesday 2027-01-12
    expect(getCardPaymentDateForMonth('jcb', 2027, 1)).toBe('2027-01-12');

    // 2027-01-04 is Monday (first business day of 2027)
    expect(getCardPaymentDateForMonth('view', 2027, 1)).toBe('2027-01-04');

    // 2026-05-04 is みどりの日, 5/5 こどもの日, 5/6 振替休日 -> Thursday 2026-05-07
    expect(getCardPaymentDateForMonth('view', 2026, 5)).toBe('2026-05-07');

    // 2027-01-01..03 are New Year bank holidays -> Monday 2027-01-04
    expect(adjustToNextBusinessDay('2027-01-01')).toBe('2027-01-04');
  });

  it('calculates card due dates using closing dates', () => {
    // SMBC (month-end close -> next month 26th)
    expect(calculateCardDueDate('smbc', '2026-11-30')).toBe('2026-12-28');
    expect(calculateCardDueDate('smbc', '2026-12-06')).toBe('2027-01-26');

    // JCB (15th close -> next month 10th)
    expect(calculateCardDueDate('jcb', '2026-12-15')).toBe('2027-01-12');
    expect(calculateCardDueDate('jcb', '2026-12-16')).toBe('2027-02-10');

    // View (5th close -> next month 4th)
    expect(calculateCardDueDate('view', '2026-12-05')).toBe('2027-01-04');
    expect(calculateCardDueDate('view', '2026-12-06')).toBe('2027-02-04');
  });

  it('computes subscription card due date as next month payment date (business-day adjusted)', () => {
    // 登録月 2026-12 -> 翌月 2027-01 の支払日
    expect(getSubscriptionCardDueDate('smbc', '2026-12')).toBe('2027-01-26');
    expect(getSubscriptionCardDueDate('jcb', '2026-12')).toBe('2027-01-12'); // 1/10 Sun, 1/11 成人の日 -> 1/12
    expect(getSubscriptionCardDueDate('view', '2026-12')).toBe('2027-01-04'); // Mon
    // 登録月 2026-04 -> 翌月 2026-05 の支払日 (GW祝日で5/4..6休み -> 5/7)
    expect(getSubscriptionCardDueDate('view', '2026-04')).toBe('2026-05-07');
  });

  it('computes Sunday-start weekly range and 1st-to-end monthly range', () => {
    // 2026-12-06 is Sunday
    expect(getSundayWeekRange('2026-12-06')).toEqual({
      start: '2026-12-06',
      end: '2026-12-12',
    });
    // 2026-12-09 is Wednesday -> still Sun 12/06 .. Sat 12/12
    expect(getSundayWeekRange('2026-12-09')).toEqual({
      start: '2026-12-06',
      end: '2026-12-12',
    });
    expect(getMonthRange('2026-12')).toEqual({
      start: '2026-12-01',
      end: '2026-12-31',
      days: 31,
    });
  });

  it('allocates FIFO partial and full card settlements accurately', () => {
    const now = new Date();
    const res = allocateCardSettlements(
      [
        {
          id: 1,
          name: 'A',
          amount: 10000,
          source: 'smbc',
          date: '2026-11-10',
          due_date: '2026-12-28',
          memo: null,
          created_at: now,
        },
        {
          id: 2,
          name: 'B',
          amount: 5000,
          source: 'smbc',
          date: '2026-12-05',
          due_date: '2027-01-26',
          memo: null,
          created_at: now,
        },
        {
          id: 3,
          name: 'CashLunch',
          amount: 800,
          source: 'cash',
          date: '2026-12-06',
          due_date: null,
          memo: null,
          created_at: now,
        },
      ],
      { smbc: 12000, jcb: 0, view: 0 }
    );

    expect(res.totalUnsettledByCard.smbc).toBe(3000);
    const exp1 = res.expenses.find((e) => e.id === 1)!;
    const exp2 = res.expenses.find((e) => e.id === 2)!;
    const exp3 = res.expenses.find((e) => e.id === 3)!;
    expect(exp1.isSettled).toBe(true);
    expect(exp1.settledAmount).toBe(10000);
    expect(exp2.isSettled).toBe(false);
    expect(exp2.settledAmount).toBe(2000);
    expect(exp3.isSettled).toBe(true);
  });

  it('simulates card debit shortfall assuming planned salaries arrive on the 23rd', () => {
    // Cash 20,000 + Dec 23 planned salary 80,000 covers Dec 28 debit 50,000 & Jan 12 debit 30,000
    expect(
      checkCardDebitShortfall(
        20000,
        [
          { dueDate: '2026-12-28', amount: 50000 },
          { dueDate: '2027-01-12', amount: 30000 },
        ],
        [{ yearMonth: '2026-12', estimatedAmount: 80000, status: 'planned' }]
      )
    ).toBeNull();

    // Debit on Dec 10 (before Dec 23 payday!) exceeds current cash 20,000 -> shortfall 5,000
    expect(
      checkCardDebitShortfall(
        20000,
        [
          { dueDate: '2026-12-10', amount: 25000 },
          { dueDate: '2026-12-28', amount: 50000 },
        ],
        [{ yearMonth: '2026-12', estimatedAmount: 80000, status: 'planned' }]
      )
    ).toEqual({ dueDate: '2026-12-10', shortfall: 5000 });

    // Confirmed salary is already in cashPool and must not be double-counted
    expect(
      checkCardDebitShortfall(
        20000,
        [{ dueDate: '2026-12-28', amount: 50000 }],
        [{ yearMonth: '2026-12', estimatedAmount: 80000, status: 'confirmed' }]
      )
    ).toEqual({ dueDate: '2026-12-28', shortfall: 30000 });
  });

  it('detects overdue unconfirmed planned salaries on/after the 23rd and ignores early-confirmed ones', () => {
    const sample = [
      {
        id: 1,
        yearMonth: '2026-12',
        label: '塾講師',
        hourlyRate: 1500,
        hours: 40,
        extraAllowance: 0,
        estimatedAmount: 60000,
        status: 'planned' as const,
        confirmedIncomeId: null,
        createdAt: '',
      },
      {
        id: 2,
        yearMonth: '2026-12',
        label: 'カフェ（早期確定済）',
        hourlyRate: 1200,
        hours: 20,
        extraAllowance: 0,
        estimatedAmount: 24000,
        status: 'confirmed' as const,
        confirmedIncomeId: 10,
        createdAt: '',
      },
    ];

    // Before 23rd -> no overdue notification
    expect(getOverdueUnconfirmedSalaries(sample, '2026-12-22')).toHaveLength(0);

    // On 23rd -> only unconfirmed 'planned' item triggers notification; confirmed one does not
    const on23 = getOverdueUnconfirmedSalaries(sample, '2026-12-23');
    expect(on23.map((x) => x.id)).toEqual([1]);

    // Next month -> still notifies if forgotten
    const nextMonth = getOverdueUnconfirmedSalaries(sample, '2027-01-05');
    expect(nextMonth.map((x) => x.id)).toEqual([1]);
  });
});
