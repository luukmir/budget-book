import { describe, expect, it } from 'vitest';
import {
  adjustToNextBusinessDay,
  calculateCardDueDate,
  diffDaysInclusive,
  getCardPaymentDateForMonth,
  getJapaneseBankHolidays,
  getMonthRange,
  getNextCardPaymentDate,
  getSubscriptionCardDueDate,
  getSubscriptionCashDebitDate,
  getSundayWeekRange,
  shiftYearMonth,
} from './holidays.js';
import {
  allocateCardSettlements,
  checkCardDebitShortfall,
  computeDebitHoldBreakdown,
  computeNextPaydayCashCheck,
  computePlannedSalaryBreakdown,
  computeUpcomingCashDebits,
  getOverdueUnconfirmedSalaries,
  getSubscriptionPostingDateIfDue,
  summarizeCardHolds,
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

  it('counts all unsettled card balances in totalCardHold while preserving next/later split', () => {
    const now = new Date();
    const today = '2026-12-08';
    // Next payment dates as of 2026-12-08:
    // - SMBC: 2026-12-28 (Dec 26 is Sat -> Mon 12/28)
    // - JCB:  2026-12-10
    // - View: 2027-01-04 (Dec 4 already passed)
    const allocated = allocateCardSettlements(
      [
        {
          id: 1,
          name: 'SMBC Nov',
          amount: 30000,
          source: 'smbc',
          date: '2026-11-20',
          due_date: '2026-12-28',
          memo: null,
          created_at: now,
        },
        {
          id: 2,
          name: 'SMBC Dec (next-month debit)',
          amount: 20000,
          source: 'smbc',
          date: '2026-12-05',
          due_date: '2027-01-26',
          memo: null,
          created_at: now,
        },
        {
          id: 3,
          name: 'JCB Nov',
          amount: 10000,
          source: 'jcb',
          date: '2026-11-10',
          due_date: '2026-12-10',
          memo: null,
          created_at: now,
        },
        {
          id: 4,
          name: 'JCB Late Nov (next-month debit)',
          amount: 15000,
          source: 'jcb',
          date: '2026-11-20',
          due_date: '2027-01-12',
          memo: null,
          created_at: now,
        },
        {
          id: 5,
          name: 'View Nov',
          amount: 5000,
          source: 'view',
          date: '2026-11-25',
          due_date: '2027-01-04',
          memo: null,
          created_at: now,
        },
        {
          id: 6,
          name: 'View Dec 7 (later debit)',
          amount: 8000,
          source: 'view',
          date: '2026-12-07',
          due_date: '2027-02-04',
          memo: null,
          created_at: now,
        },
      ],
      { smbc: 0, jcb: 0, view: 0 }
    );

    const { cardSummaries, totalCardHold, allCardDebits, nextPaymentDebits } = summarizeCardHolds(
      allocated.unsettledByCard,
      allocated.totalUnsettledByCard,
      today
    );

    // All unsettled card balances: 50,000 + 25,000 + 13,000 = 88,000
    expect(totalCardHold).toBe(88000);
    expect(allCardDebits).toHaveLength(6);

    const smbc = cardSummaries.find((c) => c.card.id === 'smbc')!;
    const jcb = cardSummaries.find((c) => c.card.id === 'jcb')!;
    const view = cardSummaries.find((c) => c.card.id === 'view')!;

    expect(smbc.nextPaymentDate).toBe('2026-12-28');
    expect(smbc.nextPaymentAmount).toBe(30000);
    expect(smbc.laterPaymentAmount).toBe(20000);
    expect(smbc.unsettledTotal).toBe(50000);

    expect(jcb.nextPaymentDate).toBe('2026-12-10');
    expect(jcb.nextPaymentAmount).toBe(10000);
    expect(jcb.laterPaymentAmount).toBe(15000);
    expect(jcb.unsettledTotal).toBe(25000);

    expect(view.nextPaymentDate).toBe('2027-01-04');
    expect(view.nextPaymentAmount).toBe(5000);
    expect(view.laterPaymentAmount).toBe(8000);
    expect(view.unsettledTotal).toBe(13000);

    expect(nextPaymentDebits).toEqual([
      { dueDate: '2026-12-28', amount: 30000 },
      { dueDate: '2026-12-10', amount: 10000 },
      { dueDate: '2027-01-04', amount: 5000 },
    ]);

    // Later-month debits are covered when next-month salary is also registered
    expect(
      checkCardDebitShortfall(20000, allCardDebits, [
        { yearMonth: '2026-12', estimatedAmount: 40000, status: 'planned' },
        { yearMonth: '2027-01', estimatedAmount: 40000, status: 'planned' },
      ])
    ).toBeNull();
  });

  it('keeps remaining later payments in totalCardHold after settling the next payment', () => {
    const now = new Date();
    const allocated = allocateCardSettlements(
      [
        {
          id: 1,
          name: 'SMBC Nov',
          amount: 30000,
          source: 'smbc',
          date: '2026-11-20',
          due_date: '2026-12-28',
          memo: null,
          created_at: now,
        },
        {
          id: 2,
          name: 'SMBC Dec',
          amount: 20000,
          source: 'smbc',
          date: '2026-12-05',
          due_date: '2027-01-26',
          memo: null,
          created_at: now,
        },
      ],
      { smbc: 30000, jcb: 0, view: 0 }
    );

    const { cardSummaries, totalCardHold } = summarizeCardHolds(
      allocated.unsettledByCard,
      allocated.totalUnsettledByCard,
      '2026-12-08'
    );

    const smbc = cardSummaries.find((c) => c.card.id === 'smbc')!;
    expect(totalCardHold).toBe(20000);
    expect(smbc.nextPaymentAmount).toBe(0);
    expect(smbc.laterPaymentAmount).toBe(20000);
    expect(smbc.unsettledTotal).toBe(20000);
  });

  it('computes cash subscription debit dates with month-end clamping', () => {
    expect(getSubscriptionCashDebitDate(27, '2026-12')).toBe('2026-12-27');
    expect(getSubscriptionCashDebitDate(null, '2026-12')).toBe('2026-12-01');
    expect(getSubscriptionCashDebitDate(31, '2026-04')).toBe('2026-04-30');
    expect(getSubscriptionCashDebitDate(31, '2027-02')).toBe('2027-02-28');
    expect(getSubscriptionCashDebitDate(31, '2028-02')).toBe('2028-02-29'); // leap year
  });

  it('posts cash subscriptions only on/after the specified billing day and catches up across month-end', () => {
    const monthlyCashSub = {
      cycle: 'monthly' as const,
      billingMonth: null,
      billingDay: 27,
      source: 'cash' as const,
      startYearMonth: '2026-12',
    };

    // Before the 27th: not due yet (must not deduct from cashPool early)
    expect(getSubscriptionPostingDateIfDue(monthlyCashSub, '2026-12', '2026-12-08')).toBeNull();
    expect(getSubscriptionPostingDateIfDue(monthlyCashSub, '2026-12', '2026-12-26')).toBeNull();

    // On the 27th: due and posted with date = 2026-12-27
    expect(getSubscriptionPostingDateIfDue(monthlyCashSub, '2026-12', '2026-12-27')).toEqual({
      expenseDate: '2026-12-27',
      dueDate: null,
    });

    // If app wasn't opened between Dec 27 and Jan 2: Dec is caught up, Jan still waits for Jan 27
    expect(getSubscriptionPostingDateIfDue(monthlyCashSub, '2026-12', '2027-01-02')).toEqual({
      expenseDate: '2026-12-27',
      dueDate: null,
    });
    expect(getSubscriptionPostingDateIfDue(monthlyCashSub, '2027-01', '2027-01-02')).toBeNull();

    // Respects startYearMonth (e.g., applyCurrentMonth = false)
    expect(
      getSubscriptionPostingDateIfDue(
        { ...monthlyCashSub, billingDay: 5, startYearMonth: '2027-01' },
        '2026-12',
        '2026-12-08'
      )
    ).toBeNull();

    // Yearly cash subscription respects both billingMonth and billingDay
    const yearlyCashSub = {
      cycle: 'yearly' as const,
      billingMonth: 12,
      billingDay: 25,
      source: 'cash' as const,
      startYearMonth: '2026-01',
    };
    expect(getSubscriptionPostingDateIfDue(yearlyCashSub, '2026-11', '2026-11-28')).toBeNull();
    expect(getSubscriptionPostingDateIfDue(yearlyCashSub, '2026-12', '2026-12-24')).toBeNull();
    expect(getSubscriptionPostingDateIfDue(yearlyCashSub, '2026-12', '2026-12-25')).toEqual({
      expenseDate: '2026-12-25',
      dueDate: null,
    });

    // Card subscription still posts on 1st of month with next-month card payment date
    expect(
      getSubscriptionPostingDateIfDue(
        {
          cycle: 'monthly',
          billingMonth: null,
          billingDay: null,
          source: 'smbc',
          startYearMonth: '2026-12',
        },
        '2026-12',
        '2026-12-01'
      )
    ).toEqual({
      expenseDate: '2026-12-01',
      dueDate: '2027-01-26',
    });
  });

  it('computes upcoming cash debits for the current month to include in buying power hold', () => {
    const subs = [
      {
        id: 1,
        name: '家賃',
        amount: 60000,
        cycle: 'monthly' as const,
        billingMonth: null,
        billingDay: 27,
        source: 'cash' as const,
        active: true,
        startYearMonth: '2026-12',
      },
      {
        id: 2,
        name: 'ジム',
        amount: 7700,
        cycle: 'monthly' as const,
        billingMonth: null,
        billingDay: 15,
        source: 'cash' as const,
        active: true,
        startYearMonth: '2026-10',
      },
      {
        id: 3,
        name: 'すでに引落済',
        amount: 5000,
        cycle: 'monthly' as const,
        billingMonth: null,
        billingDay: 5,
        source: 'cash' as const,
        active: true,
        startYearMonth: '2026-10',
      },
      {
        id: 4,
        name: '来月開始',
        amount: 3000,
        cycle: 'monthly' as const,
        billingMonth: null,
        billingDay: 20,
        source: 'cash' as const,
        active: true,
        startYearMonth: '2027-01',
      },
      {
        id: 5,
        name: '年額12月現金',
        amount: 12000,
        cycle: 'yearly' as const,
        billingMonth: 12,
        billingDay: 25,
        source: 'cash' as const,
        active: true,
        startYearMonth: '2026-01',
      },
      {
        id: 6,
        name: '年額3月現金',
        amount: 10000,
        cycle: 'yearly' as const,
        billingMonth: 3,
        billingDay: 20,
        source: 'cash' as const,
        active: true,
        startYearMonth: '2026-01',
      },
      {
        id: 7,
        name: '停止中',
        amount: 4000,
        cycle: 'monthly' as const,
        billingMonth: null,
        billingDay: 28,
        source: 'cash' as const,
        active: false,
        startYearMonth: '2026-10',
      },
      {
        id: 8,
        name: 'カードサブスク',
        amount: 980,
        cycle: 'monthly' as const,
        billingMonth: null,
        billingDay: null,
        source: 'smbc' as const,
        active: true,
        startYearMonth: '2026-10',
      },
    ];

    const upcoming = computeUpcomingCashDebits(subs, new Set([3]), '2026-12-08');
    expect(upcoming).toEqual([
      {
        subscriptionId: 2,
        name: 'ジム',
        amount: 7700,
        source: 'cash',
        debitDate: '2026-12-15',
        billingDay: 15,
        cycle: 'monthly',
      },
      {
        subscriptionId: 5,
        name: '年額12月現金',
        amount: 12000,
        source: 'cash',
        debitDate: '2026-12-25',
        billingDay: 25,
        cycle: 'yearly',
      },
      {
        subscriptionId: 1,
        name: '家賃',
        amount: 60000,
        source: 'cash',
        debitDate: '2026-12-27',
        billingDay: 27,
        cycle: 'monthly',
      },
    ]);

    // On Dec 15, ジム is posted (deducted from cashPool) and removed from upcoming hold
    const upcomingOn15 = computeUpcomingCashDebits(subs, new Set([2, 3]), '2026-12-15');
    expect(upcomingOn15.map((u) => u.subscriptionId)).toEqual([5, 1]);

    // Cash debit before Dec 23 payday triggers shortfall warning if cashPool is insufficient
    expect(
      checkCardDebitShortfall(
        5000,
        upcoming.map((u) => ({ dueDate: u.debitDate, amount: u.amount })),
        [{ yearMonth: '2026-12', estimatedAmount: 100000, status: 'planned' }]
      )
    ).toEqual({ dueDate: '2026-12-15', shortfall: 2700 });
  });

  it('allocates FIFO settlements across both regular card expenses and View->Suica charges, while treating PayPay/Suica expenses as immediate', () => {
    const now = new Date();
    const res = allocateCardSettlements(
      [
        {
          id: 1,
          name: 'PayPayランチ',
          amount: 1200,
          source: 'paypay',
          date: '2026-12-03',
          due_date: null,
          memo: null,
          created_at: now,
        },
        {
          id: 2,
          name: 'Suica電車',
          amount: 420,
          source: 'suica',
          date: '2026-12-04',
          due_date: null,
          memo: null,
          created_at: now,
        },
        {
          id: 3,
          name: 'View通常利用',
          amount: 2000,
          source: 'view',
          date: '2026-12-02',
          due_date: '2027-01-04',
          memo: null,
          created_at: now,
        },
      ],
      { smbc: 0, jcb: 0, view: 3500 },
      [
        {
          id: 10,
          target_wallet: 'suica',
          funding_source: 'view',
          amount: 3000,
          date: '2026-12-04',
          due_date: '2027-01-04',
          memo: 'オートチャージ',
          created_at: now,
        },
        {
          id: 11,
          target_wallet: 'suica',
          funding_source: 'view',
          amount: 5000,
          date: '2026-12-08',
          due_date: '2027-02-04',
          memo: null,
          created_at: now,
        },
        {
          id: 12,
          target_wallet: 'paypay',
          funding_source: 'cash',
          amount: 10000,
          date: '2026-12-05',
          due_date: null,
          memo: null,
          created_at: now,
        },
        {
          id: 13,
          target_wallet: 'paypay',
          funding_source: 'direct',
          amount: 1500,
          date: '2026-12-06',
          due_date: null,
          memo: 'ポイント',
          created_at: now,
        },
      ]
    );

    // PayPay & Suica expenses are immediately settled and do not add to card holds
    expect(res.expenses.find((e) => e.id === 1)!.isSettled).toBe(true);
    expect(res.expenses.find((e) => e.id === 2)!.isSettled).toBe(true);

    // View card had 2000 (12/02 due 1/4) + 3000 (12/04 Suica charge due 1/4) + 5000 (12/08 Suica charge due 2/4)
    // Settled 3500 FIFO -> expense #3 fully settled (2000), transfer #10 partially settled (1500/3000), transfer #11 unsettled (0/5000)
    expect(res.expenses.find((e) => e.id === 3)!.isSettled).toBe(true);
    const tr10 = res.transfers.find((t) => t.id === 10)!;
    const tr11 = res.transfers.find((t) => t.id === 11)!;
    const tr12 = res.transfers.find((t) => t.id === 12)!;
    const tr13 = res.transfers.find((t) => t.id === 13)!;

    expect(tr10.settledAmount).toBe(1500);
    expect(tr10.isSettled).toBe(false);
    expect(tr11.settledAmount).toBe(0);
    expect(tr11.isSettled).toBe(false);
    expect(tr12.isSettled).toBe(true);
    expect(tr13.isSettled).toBe(true);

    // Remaining unsettled on View card: 1500 due 2027-01-04 + 5000 due 2027-02-04 = 6500
    expect(res.totalUnsettledByCard.view).toBe(6500);

    const { cardSummaries, totalCardHold } = summarizeCardHolds(
      res.unsettledByCard,
      res.totalUnsettledByCard,
      '2026-12-09'
    );
    const viewSummary = cardSummaries.find((c) => c.card.id === 'view')!;
    expect(viewSummary.nextPaymentDate).toBe('2027-01-04');
    expect(viewSummary.nextPaymentAmount).toBe(1500);
    expect(viewSummary.laterPaymentAmount).toBe(5000);
    expect(totalCardHold).toBe(6500);
  });

  it('treats paypay and suica subscriptions as immediate wallet debits on billingDay', () => {
    const paypaySub = {
      cycle: 'monthly' as const,
      billingMonth: null,
      billingDay: 20,
      source: 'paypay' as const,
      startYearMonth: '2026-12',
    };
    expect(getSubscriptionPostingDateIfDue(paypaySub, '2026-12', '2026-12-19')).toBeNull();
    expect(getSubscriptionPostingDateIfDue(paypaySub, '2026-12', '2026-12-20')).toEqual({
      expenseDate: '2026-12-20',
      dueDate: null,
    });

    const upcoming = computeUpcomingCashDebits(
      [
        { id: 1, name: 'PayPay定額', amount: 980, ...paypaySub, active: true },
        {
          id: 2,
          name: 'Suica定期',
          amount: 5000,
          cycle: 'monthly',
          billingMonth: null,
          billingDay: 25,
          source: 'suica',
          active: true,
          startYearMonth: '2026-12',
        },
      ],
      new Set(),
      '2026-12-09'
    );
    expect(upcoming).toEqual([
      {
        subscriptionId: 1,
        name: 'PayPay定額',
        amount: 980,
        source: 'paypay',
        debitDate: '2026-12-20',
        billingDay: 20,
        cycle: 'monthly',
      },
      {
        subscriptionId: 2,
        name: 'Suica定期',
        amount: 5000,
        source: 'suica',
        debitDate: '2026-12-25',
        billingDay: 25,
        cycle: 'monthly',
      },
    ]);
  });

  it('computes 2-month planned salary breakdown and advances months when current month is fully confirmed', () => {
    // Unconfirmed salary in current month -> stays [2026-12, 2027-01]
    const beforeConfirm = computePlannedSalaryBreakdown(
      [
        { yearMonth: '2026-12', estimatedAmount: 80000, status: 'planned' },
        { yearMonth: '2026-12', estimatedAmount: 20000, status: 'confirmed' },
        { yearMonth: '2027-01', estimatedAmount: 90000, status: 'planned' },
        { yearMonth: '2027-02', estimatedAmount: 70000, status: 'planned' },
      ],
      '2026-12'
    );
    expect(beforeConfirm.advanced).toBe(false);
    expect(beforeConfirm.breakdown).toEqual([
      { yearMonth: '2026-12', amount: 80000 },
      { yearMonth: '2027-01', amount: 90000 },
    ]);
    expect(beforeConfirm.includedTotal).toBe(170000);
    expect(beforeConfirm.thisMonthTotal).toBe(80000);
    expect(beforeConfirm.allPlannedTotal).toBe(240000);

    // All current-month planned salaries confirmed -> advances to [2027-01, 2027-02]
    const afterConfirm = computePlannedSalaryBreakdown(
      [
        { yearMonth: '2026-12', estimatedAmount: 80000, status: 'confirmed' },
        { yearMonth: '2026-12', estimatedAmount: 20000, status: 'confirmed' },
        { yearMonth: '2027-01', estimatedAmount: 90000, status: 'planned' },
        { yearMonth: '2027-02', estimatedAmount: 70000, status: 'planned' },
      ],
      '2026-12'
    );
    expect(afterConfirm.advanced).toBe(true);
    expect(afterConfirm.breakdown).toEqual([
      { yearMonth: '2027-01', amount: 90000 },
      { yearMonth: '2027-02', amount: 70000 },
    ]);
    expect(afterConfirm.includedTotal).toBe(160000);

    // No salaries registered at all in current month -> stays [2026-12, 2027-01]
    const emptyCurrent = computePlannedSalaryBreakdown(
      [{ yearMonth: '2027-01', estimatedAmount: 90000, status: 'planned' }],
      '2026-12',
      false
    );
    expect(emptyCurrent.advanced).toBe(false);
    expect(emptyCurrent.breakdown).toEqual([
      { yearMonth: '2026-12', amount: 0 },
      { yearMonth: '2027-01', amount: 90000 },
    ]);

    // Direct salary income in current month with no planned rows -> advances to [2027-01, 2027-02]
    const directIncomeCurrent = computePlannedSalaryBreakdown(
      [
        { yearMonth: '2027-01', estimatedAmount: 90000, status: 'planned' },
        { yearMonth: '2027-02', estimatedAmount: 85000, status: 'planned' },
      ],
      '2026-12',
      true
    );
    expect(directIncomeCurrent.advanced).toBe(true);
    expect(directIncomeCurrent.breakdown).toEqual([
      { yearMonth: '2027-01', amount: 90000 },
      { yearMonth: '2027-02', amount: 85000 },
    ]);
  });

  it('computes 2-month debit hold breakdown including later-month card debits and 2-month cash subscriptions, and advances when current month finishes', () => {
    const subs = [
      {
        id: 1,
        name: '家賃',
        amount: 60000,
        cycle: 'monthly' as const,
        billingMonth: null,
        billingDay: 27,
        source: 'cash' as const,
        active: true,
        startYearMonth: '2026-10',
      },
      {
        id: 2,
        name: 'ジム',
        amount: 7700,
        cycle: 'monthly' as const,
        billingMonth: null,
        billingDay: 10,
        source: 'cash' as const,
        active: true,
        startYearMonth: '2026-10',
      },
    ];

    // On 2026-12-14:
    // - Dec remaining: SMBC 12/28 (30,000) + 家賃 12/27 (60,000) = 90,000 (ジム 12/10 already posted)
    // - Jan+ remaining: SMBC 1/26 (20,000) + View 2/4 (8,000) + ジム 1/10 (7,700) + 家賃 1/27 (60,000) = 95,700
    const midDec = computeDebitHoldBreakdown(
      [
        { dueDate: '2026-12-28', amount: 30000 },
        { dueDate: '2027-01-26', amount: 20000 },
        { dueDate: '2027-02-04', amount: 8000 },
      ],
      subs,
      new Set(['2:2026-12']),
      '2026-12-14',
      true
    );
    expect(midDec.advanced).toBe(false);
    expect(midDec.breakdown).toEqual([
      { yearMonth: '2026-12', amount: 90000 },
      { yearMonth: '2027-01', amount: 95700, includesLater: true },
    ]);
    expect(midDec.totalCardHold).toBe(58000);
    expect(midDec.totalCashDebitHold).toBe(127700);
    expect(midDec.totalDebitHold).toBe(185700);
    expect(midDec.breakdown[0].amount + midDec.breakdown[1].amount).toBe(midDec.totalDebitHold);

    // On 2026-12-29 (after Dec 27 rent posted and Dec 28 SMBC settled):
    // - Dec remaining = 0 -> advances to [2027-01, 2027-02]
    // - Jan: SMBC 1/26 (20,000) + ジム 1/10 (7,700) + 家賃 1/27 (60,000) = 87,700
    // - Feb: View 2/4 (8,000) + ジム 2/10 (7,700) + 家賃 2/27 (60,000) = 75,700 (includesLater: false)
    const lateDec = computeDebitHoldBreakdown(
      [
        { dueDate: '2027-01-26', amount: 20000 },
        { dueDate: '2027-02-04', amount: 8000 },
      ],
      subs,
      new Set(['1:2026-12', '2:2026-12']),
      '2026-12-29',
      true
    );
    expect(lateDec.advanced).toBe(true);
    expect(lateDec.breakdown).toEqual([
      { yearMonth: '2027-01', amount: 87700 },
      { yearMonth: '2027-02', amount: 75700, includesLater: false },
    ]);
    expect(lateDec.totalCardHold).toBe(28000);
    expect(lateDec.totalCashDebitHold).toBe(135400);
    expect(lateDec.totalDebitHold).toBe(163400);
    expect(lateDec.breakdown[0].amount + lateDec.breakdown[1].amount).toBe(lateDec.totalDebitHold);

    // Completely empty (no debits at all) -> stays [2026-12, 2027-01]
    const empty = computeDebitHoldBreakdown([], [], new Set(), '2026-12-14', false);
    expect(empty.advanced).toBe(false);
    expect(empty.breakdown).toEqual([
      { yearMonth: '2026-12', amount: 0 },
      { yearMonth: '2027-01', amount: 0, includesLater: false },
    ]);
  });

  it('computes year-month shifts and inclusive remaining days across month and year boundaries', () => {
    expect(shiftYearMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftYearMonth('2026-12', 2)).toBe('2027-02');
    expect(shiftYearMonth('2027-01', -1)).toBe('2026-12');

    // Dec 14..Dec 31 (18 days) + Jan 1..Jan 31 (31 days) = 49 days
    expect(diffDaysInclusive('2026-12-14', '2027-01-31')).toBe(49);
    // Dec 25..Dec 31 (7 days) + Jan (31) + Feb 2027 (28) = 66 days
    expect(diffDaysInclusive('2026-12-25', '2027-02-28')).toBe(66);
  });

  it('checks cash sufficiency up to the next 23rd payday including card and cash-source debits only', () => {
    const subs = [
      {
        id: 1,
        name: '家賃',
        amount: 50000,
        cycle: 'monthly' as const,
        billingMonth: null,
        billingDay: 27,
        source: 'cash' as const,
        active: true,
        startYearMonth: '2026-01',
      },
      {
        id: 2,
        name: 'スマホ',
        amount: 3000,
        cycle: 'monthly' as const,
        billingMonth: null,
        billingDay: 15,
        source: 'cash' as const,
        active: true,
        startYearMonth: '2026-01',
      },
      {
        id: 3,
        name: 'PayPay定額',
        amount: 2000,
        cycle: 'monthly' as const,
        billingMonth: null,
        billingDay: 10,
        source: 'paypay' as const,
        active: true,
        startYearMonth: '2026-01',
      },
      {
        id: 4,
        name: 'Suica定額',
        amount: 1000,
        cycle: 'monthly' as const,
        billingMonth: null,
        billingDay: 12,
        source: 'suica' as const,
        active: true,
        startYearMonth: '2026-01',
      },
    ];
    const cardDebits = [
      { dueDate: '2026-12-28', amount: 30000 }, // SMBC Dec
      { dueDate: '2027-01-04', amount: 5000 }, // View Jan
      { dueDate: '2027-01-12', amount: 10000 }, // JCB Jan
      { dueDate: '2027-01-26', amount: 20000 }, // SMBC Jan (>= 2027-01-23, excluded)
    ];

    // After the 23rd (2026-12-25) -> nextPaydayDate = 2027-01-23
    // Included: 2026-12-28 (30000) + 2027-01-04 (5000) + 2027-01-12 (10000) + 家賃 12/27 (50000) + スマホ 1/15 (3000) = 98000
    // Excluded: 2027-01-26 (20000), PayPay (2000), Suica (1000)
    const shortCheck = computeNextPaydayCashCheck(
      80000,
      cardDebits,
      subs,
      new Set(),
      '2026-12-25',
      false
    );
    expect(shortCheck).toEqual({
      nextPaydayDate: '2027-01-23',
      scheduledDebitTotal: 98000,
      cashBalance: 80000,
      isSufficient: false,
      shortfall: 18000,
    });

    const okCheck = computeNextPaydayCashCheck(
      98000,
      cardDebits,
      subs,
      new Set(),
      '2026-12-25',
      false
    );
    expect(okCheck).toEqual({
      nextPaydayDate: '2027-01-23',
      scheduledDebitTotal: 98000,
      cashBalance: 98000,
      isSufficient: true,
      shortfall: 0,
    });

    // Before the 23rd (2026-12-10), salary not completed -> nextPaydayDate = 2026-12-23
    // Only debits < 2026-12-23 count: スマホ 12/15 (3000)
    const beforePayday = computeNextPaydayCashCheck(
      10000,
      cardDebits,
      subs,
      new Set(),
      '2026-12-10',
      false
    );
    expect(beforePayday).toEqual({
      nextPaydayDate: '2026-12-23',
      scheduledDebitTotal: 3000,
      cashBalance: 10000,
      isSufficient: true,
      shortfall: 0,
    });

    // Before the 23rd (2026-12-20), early-confirmed salary -> nextPaydayDate = 2027-01-23
    // Included: 2026-12-28 (30000) + 2027-01-04 (5000) + 2027-01-12 (10000) + 家賃 12/27 (50000) + スマホ 1/15 (3000) = 98000
    // (12/15 スマホ already posted -> in postedSubRuns)
    const earlySalary = computeNextPaydayCashCheck(
      100000,
      cardDebits,
      subs,
      new Set(['2:2026-12']),
      '2026-12-20',
      true
    );
    expect(earlySalary).toEqual({
      nextPaydayDate: '2027-01-23',
      scheduledDebitTotal: 98000,
      cashBalance: 100000,
      isSufficient: true,
      shortfall: 0,
    });
  });

  it('respects custom cardSchedules for closing day, payment day, and month-end clamping', () => {
    const custom = {
      smbc: { closingDay: 15, paymentDay: 27 },
      jcb: { closingDay: 31, paymentDay: 31 },
    };

    // SMBC custom: 15日締め・翌月27日払い (2027-02-27 is Sat -> 2027-03-01 Mon)
    expect(calculateCardDueDate('smbc', '2027-01-15', custom)).toBe('2027-03-01');
    expect(calculateCardDueDate('smbc', '2027-01-16', custom)).toBe('2027-03-29'); // 3/27 Sat -> 3/29 Mon
    expect(getSubscriptionCardDueDate('smbc', '2027-01', custom)).toBe('2027-03-01');
    expect(getNextCardPaymentDate('smbc', '2027-01-28', custom)).toBe('2027-03-01');

    // JCB custom: 月末締め・翌月末払い (clamped to Feb 28; 2027-02-28 is Sun -> 2027-03-01 Mon)
    expect(calculateCardDueDate('jcb', '2027-01-31', custom)).toBe('2027-03-01');
    expect(getSubscriptionCardDueDate('jcb', '2027-01', custom)).toBe('2027-03-01');
    expect(getNextCardPaymentDate('jcb', '2027-02-01', custom)).toBe('2027-03-01');

    // Unspecified card falls back to default (View: 5日締め・翌月4日払い)
    expect(calculateCardDueDate('view', '2026-12-05', custom)).toBe('2027-01-04');
  });
});
