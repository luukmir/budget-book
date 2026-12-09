import { describe, expect, it } from 'vitest';
import {
  adjustToNextBusinessDay,
  calculateCardDueDate,
  getCardPaymentDateForMonth,
  getJapaneseBankHolidays,
  getMonthRange,
  getSubscriptionCardDueDate,
  getSubscriptionCashDebitDate,
  getSundayWeekRange,
} from './holidays.js';
import {
  allocateCardSettlements,
  checkCardDebitShortfall,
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

  it('counts only each card next payment amount in totalCardHold and excludes later-month payments', () => {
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

    const { cardSummaries, totalCardHold, nextPaymentDebits } = summarizeCardHolds(
      allocated.unsettledByCard,
      allocated.totalUnsettledByCard,
      today
    );

    // Only next payment per card: 30,000 + 10,000 + 5,000 = 45,000 (not 88,000)
    expect(totalCardHold).toBe(45000);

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

    // Later-month debits should not trigger shortfall when only current month salary is registered
    expect(
      checkCardDebitShortfall(20000, nextPaymentDebits, [
        { yearMonth: '2026-12', estimatedAmount: 40000, status: 'planned' },
      ])
    ).toBeNull();
  });

  it('does not pull later payments into totalCardHold after early full settlement of next payment', () => {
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
    expect(totalCardHold).toBe(0);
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
    expect(totalCardHold).toBe(1500);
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
});
