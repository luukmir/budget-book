import type { PoolClient } from 'pg';
import { pool } from './db.js';
import {
  CARD_DEFINITIONS,
  CARD_SOURCES,
  DEFAULT_CARD_SCHEDULES,
  isCardSource,
  type AnnualIncomeSummary,
  type AppSettings,
  type AssetHistoryPoint,
  type AssetHolding,
  type AssetHoldingType,
  type AssetOverview,
  type BalanceAdjustment,
  type CardHoldSummary,
  type CardSchedules,
  type CardSettlement,
  type CardSource,
  type CashDebitScheduleItem,
  type DashboardSummary,
  type Expense,
  type ExpenseSource,
  type Income,
  type MonthlyScheduleBucket,
  type NextPaydayCashCheck,
  type PlannedSalary,
  type Subscription,
  type SubscriptionCycle,
  type TransferFundingSource,
  type TransferTargetWallet,
  type WalletSource,
  type WalletTransfer,
} from '../shared/types.js';
import {
  diffDaysInclusive,
  getMonthRange,
  getNextCardPaymentDate,
  getSubscriptionCardDueDate,
  getSubscriptionCashDebitDate,
  getSundayWeekRange,
  getTodayJST,
  parseDateParts,
  shiftYearMonth,
} from '../shared/holidays.js';

interface RawExpenseRow {
  id: number;
  name: string;
  amount: number;
  source: ExpenseSource;
  date: string;
  due_date: string | null;
  memo: string | null;
  created_at: Date;
}

interface RawIncomeRow {
  id: number;
  category: 'salary' | 'extra';
  name: string;
  amount: number;
  date: string;
  planned_salary_id: number | null;
  memo: string | null;
  created_at: Date;
}

interface RawPlannedSalaryRow {
  id: number;
  year_month: string;
  label: string;
  hourly_rate: number;
  hours: number;
  extra_allowance: number;
  status: 'planned' | 'confirmed';
  confirmed_income_id: number | null;
  confirmed_amount?: number | null;
  confirmed_date?: string | null;
  created_at: Date;
}

interface RawSettlementRow {
  id: number;
  card_source: CardSource;
  amount: number;
  settlement_date: string;
  mode: 'auto' | 'manual_full' | 'manual_partial';
  note: string | null;
  created_at: Date;
}

interface RawAdjustmentRow {
  id: number;
  wallet: WalletSource;
  date: string;
  expected_balance: number;
  actual_balance: number;
  delta: number;
  note: string | null;
  created_at: Date;
}

export interface RawWalletTransferRow {
  id: number;
  target_wallet: TransferTargetWallet;
  funding_source: TransferFundingSource;
  amount: number;
  date: string;
  due_date: string | null;
  memo: string | null;
  created_at: Date;
}

export interface WalletBalances {
  cashPool: number;
  paypayBalance: number;
  suicaBalance: number;
  totalLiquidBalance: number;
}

interface RawSubscriptionRow {
  id: number;
  name: string;
  amount: number;
  cycle: SubscriptionCycle;
  billing_month: number | null;
  billing_day: number | null;
  source: ExpenseSource;
  active: boolean;
  start_year_month: string;
  memo: string | null;
  created_at: Date;
}

interface RawAssetSnapshotRow {
  date: string;
  cash_pool: number;
  brokerage_cash: number;
  mutual_fund: number;
  jp_stock: number;
  us_stock: number;
  investment_total: number;
  total_assets: number;
  day_pnl: number | null;
  day_pnl_pct: number | null;
  unrealized_pnl: number | null;
  unrealized_pnl_pct: number | null;
  holdings_json?: unknown;
  source_generated_at: Date | null;
  updated_at: Date;
}

export interface UpsertAssetSnapshotInput {
  date: string; // YYYY-MM-DD
  cashPool?: number;
  brokerageCash: number;
  mutualFund: number;
  jpStock: number;
  usStock: number;
  dayPnl?: number | null;
  dayPnlPct?: number | null;
  unrealizedPnl?: number | null;
  unrealizedPnlPct?: number | null;
  holdings?: AssetHolding[];
  sourceGeneratedAt?: string | null;
}

function toFiniteNumberOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function normalizeAssetHoldings(raw: unknown): AssetHolding[] {
  if (!Array.isArray(raw)) return [];
  const validTypes = new Set<AssetHoldingType>(['mutual_fund', 'jp_stock', 'us_stock']);
  const result: AssetHolding[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const type = obj.type as AssetHoldingType;
    if (!validTypes.has(type)) continue;

    const valueJpy = Math.round(Number(obj.valueJpy ?? obj.value_jpy ?? 0));
    const dayPnlJpy = Math.round(Number(obj.dayPnlJpy ?? obj.day_pnl_jpy ?? 0));
    const costRaw = toFiniteNumberOrNull(obj.costJpy ?? obj.cost_jpy);
    const unrealizedPnlRaw = toFiniteNumberOrNull(obj.unrealizedPnlJpy ?? obj.unrealized_pnl_jpy);
    const unrealizedPnlPct = toFiniteNumberOrNull(obj.unrealizedPnlPct ?? obj.unrealized_pnl_pct);
    const weightPct = toFiniteNumberOrNull(obj.weightPct ?? obj.weight_pct);

    result.push({
      type,
      name: String(obj.name ?? '').trim() || '不明な銘柄',
      code: String(obj.code ?? '').trim(),
      account: String(obj.account ?? '').trim(),
      valueJpy: Number.isFinite(valueJpy) ? valueJpy : 0,
      dayPnlJpy: Number.isFinite(dayPnlJpy) ? dayPnlJpy : 0,
      costJpy: costRaw !== null ? Math.round(costRaw) : null,
      unrealizedPnlJpy: unrealizedPnlRaw !== null ? Math.round(unrealizedPnlRaw) : null,
      unrealizedPnlPct,
      weightPct,
    });
  }

  return result;
}

export async function upsertDailyAssetSnapshot(
  input: UpsertAssetSnapshotInput
): Promise<AssetHistoryPoint & { holdingsCount: number }> {
  await runAutoSubscriptions(input.date);
  await runAutoSettlements(input.date);

  const cashPool =
    input.cashPool !== undefined && Number.isFinite(input.cashPool)
      ? Math.round(input.cashPool)
      : (await computeCurrentWalletBalances()).totalLiquidBalance;

  const brokerageCash = Math.max(0, Math.round(input.brokerageCash));
  const mutualFund = Math.max(0, Math.round(input.mutualFund));
  const jpStock = Math.max(0, Math.round(input.jpStock));
  const usStock = Math.max(0, Math.round(input.usStock));
  const investmentTotal = mutualFund + jpStock + usStock;
  const totalAssets = cashPool + investmentTotal + brokerageCash;

  const dayPnl = input.dayPnl !== undefined && input.dayPnl !== null ? Math.round(input.dayPnl) : null;
  const dayPnlPct = toFiniteNumberOrNull(input.dayPnlPct);
  const unrealizedPnl =
    input.unrealizedPnl !== undefined && input.unrealizedPnl !== null
      ? Math.round(input.unrealizedPnl)
      : null;
  const unrealizedPnlPct = toFiniteNumberOrNull(input.unrealizedPnlPct);
  const holdings = normalizeAssetHoldings(input.holdings ?? []);
  const sourceGeneratedAt =
    input.sourceGeneratedAt && !Number.isNaN(Date.parse(input.sourceGeneratedAt))
      ? new Date(input.sourceGeneratedAt).toISOString()
      : null;

  await pool.query(
    `INSERT INTO daily_asset_snapshots (
       date, cash_pool, brokerage_cash, mutual_fund, jp_stock, us_stock,
       investment_total, total_assets, day_pnl, day_pnl_pct,
       unrealized_pnl, unrealized_pnl_pct, holdings_json, source_generated_at, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6,
       $7, $8, $9, $10,
       $11, $12, $13::jsonb, $14, NOW()
     )
     ON CONFLICT (date) DO UPDATE SET
       cash_pool = EXCLUDED.cash_pool,
       brokerage_cash = EXCLUDED.brokerage_cash,
       mutual_fund = EXCLUDED.mutual_fund,
       jp_stock = EXCLUDED.jp_stock,
       us_stock = EXCLUDED.us_stock,
       investment_total = EXCLUDED.investment_total,
       total_assets = EXCLUDED.total_assets,
       day_pnl = EXCLUDED.day_pnl,
       day_pnl_pct = EXCLUDED.day_pnl_pct,
       unrealized_pnl = EXCLUDED.unrealized_pnl,
       unrealized_pnl_pct = EXCLUDED.unrealized_pnl_pct,
       holdings_json = EXCLUDED.holdings_json,
       source_generated_at = EXCLUDED.source_generated_at,
       updated_at = NOW()`,
    [
      input.date,
      cashPool,
      brokerageCash,
      mutualFund,
      jpStock,
      usStock,
      investmentTotal,
      totalAssets,
      dayPnl,
      dayPnlPct,
      unrealizedPnl,
      unrealizedPnlPct,
      JSON.stringify(holdings),
      sourceGeneratedAt,
    ]
  );

  return {
    date: input.date,
    cashPool,
    brokerageCash,
    mutualFund,
    jpStock,
    usStock,
    investmentTotal,
    totalAssets,
    dayPnl,
    holdingsCount: holdings.length,
  };
}

export async function getAssetOverview(balances: WalletBalances): Promise<AssetOverview> {
  const [historyRes, latestRes] = await Promise.all([
    pool.query<RawAssetSnapshotRow>(
      `SELECT date, cash_pool, brokerage_cash, mutual_fund, jp_stock, us_stock,
              investment_total, total_assets, day_pnl, day_pnl_pct,
              unrealized_pnl, unrealized_pnl_pct, source_generated_at, updated_at
       FROM daily_asset_snapshots
       ORDER BY date ASC`
    ),
    pool.query<RawAssetSnapshotRow>(
      `SELECT date, cash_pool, brokerage_cash, mutual_fund, jp_stock, us_stock,
              investment_total, total_assets, day_pnl, day_pnl_pct,
              unrealized_pnl, unrealized_pnl_pct, holdings_json, source_generated_at, updated_at
       FROM daily_asset_snapshots
       ORDER BY date DESC
       LIMIT 1`
    ),
  ]);

  const history: AssetHistoryPoint[] = historyRes.rows.map((r) => ({
    date: r.date,
    cashPool: Number(r.cash_pool),
    brokerageCash: Number(r.brokerage_cash),
    mutualFund: Number(r.mutual_fund),
    jpStock: Number(r.jp_stock),
    usStock: Number(r.us_stock),
    investmentTotal: Number(r.investment_total),
    totalAssets: Number(r.total_assets),
    dayPnl: r.day_pnl !== null ? Number(r.day_pnl) : null,
  }));

  const latest = latestRes.rows[0];
  if (!latest) {
    return {
      hasData: false,
      latestDate: null,
      sourceGeneratedAt: null,
      cashPool: balances.cashPool,
      paypayBalance: balances.paypayBalance,
      suicaBalance: balances.suicaBalance,
      liquidTotal: balances.totalLiquidBalance,
      brokerageCash: 0,
      mutualFund: 0,
      jpStock: 0,
      usStock: 0,
      investmentTotal: 0,
      nisaTotal: 0,
      totalAssets: balances.totalLiquidBalance,
      dayPnl: null,
      dayPnlPct: null,
      unrealizedPnl: null,
      unrealizedPnlPct: null,
      holdings: [],
      history: [],
    };
  }

  const brokerageCash = Number(latest.brokerage_cash);
  const mutualFund = Number(latest.mutual_fund);
  const jpStock = Number(latest.jp_stock);
  const usStock = Number(latest.us_stock);
  const investmentTotal = mutualFund + jpStock + usStock;
  const nisaTotal = investmentTotal + brokerageCash;
  const totalAssets = balances.totalLiquidBalance + nisaTotal;

  return {
    hasData: true,
    latestDate: latest.date,
    sourceGeneratedAt: latest.source_generated_at
      ? latest.source_generated_at.toISOString()
      : latest.updated_at.toISOString(),
    cashPool: balances.cashPool,
    paypayBalance: balances.paypayBalance,
    suicaBalance: balances.suicaBalance,
    liquidTotal: balances.totalLiquidBalance,
    brokerageCash,
    mutualFund,
    jpStock,
    usStock,
    investmentTotal,
    nisaTotal,
    totalAssets,
    dayPnl: latest.day_pnl !== null ? Number(latest.day_pnl) : null,
    dayPnlPct: latest.day_pnl_pct !== null ? Number(latest.day_pnl_pct) : null,
    unrealizedPnl: latest.unrealized_pnl !== null ? Number(latest.unrealized_pnl) : null,
    unrealizedPnlPct: latest.unrealized_pnl_pct !== null ? Number(latest.unrealized_pnl_pct) : null,
    holdings: normalizeAssetHoldings(latest.holdings_json),
    history,
  };
}

export function computeSubscriptionNextBillingYm(
  sub: { cycle: SubscriptionCycle; billingMonth: number | null; startYearMonth: string },
  currentYearMonth: string,
  postedThisMonth: boolean
): string {
  const [cy, cm] = currentYearMonth.split('-').map(Number);
  const nextMonthY = cm === 12 ? cy + 1 : cy;
  const nextMonthM = cm === 12 ? 1 : cm + 1;
  const nextYm = `${String(nextMonthY).padStart(4, '0')}-${String(nextMonthM).padStart(2, '0')}`;

  const baseYm = sub.startYearMonth > currentYearMonth
    ? sub.startYearMonth
    : postedThisMonth
      ? nextYm
      : currentYearMonth;

  if (sub.cycle === 'monthly') {
    return baseYm;
  }

  const targetMonth = sub.billingMonth ?? 1;
  const [by, bm] = baseYm.split('-').map(Number);
  const targetYear = targetMonth >= bm ? by : by + 1;
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}`;
}

export function getSubscriptionPostingDateIfDue(
  sub: {
    cycle: SubscriptionCycle;
    billingMonth: number | null;
    billingDay: number | null;
    source: ExpenseSource;
    startYearMonth: string;
  },
  targetYearMonth: string,
  todayStr: string,
  cardSchedules?: CardSchedules
): { expenseDate: string; dueDate: string | null } | null {
  if (sub.startYearMonth > targetYearMonth) return null;
  const targetMonth = Number(targetYearMonth.slice(5, 7));
  if (sub.cycle === 'yearly' && Number(sub.billingMonth) !== targetMonth) {
    return null;
  }

  if (!isCardSource(sub.source)) {
    const debitDate = getSubscriptionCashDebitDate(sub.billingDay, targetYearMonth);
    if (debitDate > todayStr) {
      return null;
    }
    return { expenseDate: debitDate, dueDate: null };
  }

  return {
    expenseDate: `${targetYearMonth}-01`,
    dueDate: getSubscriptionCardDueDate(sub.source, targetYearMonth, cardSchedules),
  };
}

export async function listSubscriptions(todayStr: string = getTodayJST()): Promise<Subscription[]> {
  const currentYearMonth = todayStr.slice(0, 7);
  const [subRes, runRes, settings] = await Promise.all([
    pool.query<RawSubscriptionRow>(
      `SELECT id, name, amount, cycle, billing_month, billing_day, source, active, start_year_month, memo, created_at
       FROM subscriptions
       ORDER BY active DESC, cycle ASC, billing_month ASC NULLS FIRST, billing_day ASC NULLS FIRST, id ASC`
    ),
    pool.query<{ subscription_id: number }>(
      `SELECT subscription_id FROM subscription_runs WHERE billing_year_month = $1`,
      [currentYearMonth]
    ),
    getSettings(),
  ]);

  const postedSet = new Set(runRes.rows.map((r) => r.subscription_id));

  return subRes.rows.map((row) => {
    const postedThisMonth = postedSet.has(row.id);
    const billingDay = row.billing_day !== null ? Number(row.billing_day) : null;
    const nextBillingYm = computeSubscriptionNextBillingYm(
      {
        cycle: row.cycle,
        billingMonth: row.billing_month,
        startYearMonth: row.start_year_month,
      },
      currentYearMonth,
      postedThisMonth
    );
    const nextDueDate = !isCardSource(row.source)
      ? getSubscriptionCashDebitDate(billingDay, nextBillingYm)
      : getSubscriptionCardDueDate(row.source, nextBillingYm, settings.cardSchedules);

    return {
      id: row.id,
      name: row.name,
      amount: Number(row.amount),
      cycle: row.cycle,
      billingMonth: row.billing_month !== null ? Number(row.billing_month) : null,
      billingDay,
      source: row.source,
      active: Boolean(row.active),
      startYearMonth: row.start_year_month,
      memo: row.memo,
      createdAt: row.created_at.toISOString(),
      postedThisMonth,
      nextDueDate,
    };
  });
}

/**
 * Automatically materialize active subscriptions due up to today into expenses.
 * - Card subscriptions are posted on the 1st of the month and scheduled for the card's next-month payment date (土日祝→翌平日).
 * - Cash subscriptions are posted once their specified billing_day (clamped to month-end) arrives, deducting from cashPool on that date.
 */
export async function runAutoSubscriptions(todayStr: string = getTodayJST()): Promise<number> {
  const currentYearMonth = todayStr.slice(0, 7);
  const [cy, cm] = currentYearMonth.split('-').map(Number);
  const prevY = cm === 1 ? cy - 1 : cy;
  const prevM = cm === 1 ? 12 : cm - 1;
  const prevYearMonth = `${String(prevY).padStart(4, '0')}-${String(prevM).padStart(2, '0')}`;

  const client = await pool.connect();
  let createdCount = 0;
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(94827166)');
    const settings = await getSettings(client);

    const { rows: subs } = await client.query<RawSubscriptionRow>(
      `SELECT id, name, amount, cycle, billing_month, billing_day, source, active, start_year_month, memo, created_at
       FROM subscriptions
       WHERE active = TRUE AND start_year_month <= $1
       ORDER BY id ASC`,
      [currentYearMonth]
    );

    for (const sub of subs) {
      // Cash subscriptions can have late-month debit dates (e.g. 27th/31st), so also catch up prevYearMonth
      // if the app wasn't opened between that debit date and the start of the new month.
      const targetMonths = !isCardSource(sub.source)
        ? [prevYearMonth, currentYearMonth]
        : [currentYearMonth];

      for (const targetYm of targetMonths) {
        const posting = getSubscriptionPostingDateIfDue(
          {
            cycle: sub.cycle,
            billingMonth: sub.billing_month !== null ? Number(sub.billing_month) : null,
            billingDay: sub.billing_day !== null ? Number(sub.billing_day) : null,
            source: sub.source,
            startYearMonth: sub.start_year_month,
          },
          targetYm,
          todayStr,
          settings.cardSchedules
        );
        if (!posting) continue;

        const { rows: existing } = await client.query(
          `SELECT 1 FROM subscription_runs
           WHERE subscription_id = $1 AND billing_year_month = $2`,
          [sub.id, targetYm]
        );
        if (existing.length > 0) continue;

        const memoText = sub.memo
          ? `サブスク (${sub.cycle === 'yearly' ? '年額' : '月額'}) / ${sub.memo}`
          : `サブスク (${sub.cycle === 'yearly' ? '年額' : '月額'})`;

        const expRes = await client.query<{ id: number }>(
          `INSERT INTO expenses (name, amount, source, date, due_date, memo)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id`,
          [sub.name, Number(sub.amount), sub.source, posting.expenseDate, posting.dueDate, memoText]
        );

        await client.query(
          `INSERT INTO subscription_runs (subscription_id, billing_year_month, expense_id)
           VALUES ($1, $2, $3)`,
          [sub.id, targetYm, expRes.rows[0].id]
        );
        createdCount += 1;
      }
    }

    await client.query('COMMIT');
    return createdCount;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export function mapPlannedSalary(row: RawPlannedSalaryRow): PlannedSalary {
  const hours = Number(row.hours);
  const hourlyRate = Number(row.hourly_rate);
  const extraAllowance = Number(row.extra_allowance);
  return {
    id: row.id,
    yearMonth: row.year_month,
    label: row.label,
    hourlyRate,
    hours,
    extraAllowance,
    estimatedAmount: Math.round(hourlyRate * hours) + extraAllowance,
    status: row.status,
    confirmedIncomeId: row.confirmed_income_id,
    confirmedAmount:
      row.confirmed_amount !== undefined && row.confirmed_amount !== null
        ? Number(row.confirmed_amount)
        : null,
    confirmedDate: row.confirmed_date ?? null,
    createdAt: row.created_at.toISOString(),
  };
}

export function mapIncome(row: RawIncomeRow): Income {
  return {
    id: row.id,
    category: row.category,
    name: row.name,
    amount: Number(row.amount),
    date: row.date,
    plannedSalaryId: row.planned_salary_id,
    memo: row.memo,
    createdAt: row.created_at.toISOString(),
  };
}

export function mapSettlement(row: RawSettlementRow): CardSettlement {
  return {
    id: row.id,
    cardSource: row.card_source,
    amount: Number(row.amount),
    settlementDate: row.settlement_date,
    mode: row.mode,
    note: row.note,
    createdAt: row.created_at.toISOString(),
  };
}

export function mapAdjustment(row: RawAdjustmentRow): BalanceAdjustment {
  return {
    id: row.id,
    wallet: row.wallet ?? 'cash',
    date: row.date,
    expectedBalance: Number(row.expected_balance),
    actualBalance: Number(row.actual_balance),
    delta: Number(row.delta),
    note: row.note,
    createdAt: row.created_at.toISOString(),
  };
}

export function normalizeCardSchedules(raw: unknown): CardSchedules {
  const result: CardSchedules = {
    smbc: { ...DEFAULT_CARD_SCHEDULES.smbc },
    jcb: { ...DEFAULT_CARD_SCHEDULES.jcb },
    view: { ...DEFAULT_CARD_SCHEDULES.view },
  };
  if (!raw || typeof raw !== 'object') return result;
  const obj = raw as Record<string, unknown>;
  for (const card of CARD_SOURCES) {
    const entry = obj[card];
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const closingDay = Number(e.closingDay);
    const paymentDay = Number(e.paymentDay);
    if (Number.isInteger(closingDay) && closingDay >= 1 && closingDay <= 31) {
      result[card].closingDay = closingDay;
    }
    if (Number.isInteger(paymentDay) && paymentDay >= 1 && paymentDay <= 31) {
      result[card].paymentDay = paymentDay;
    }
  }
  return result;
}

export async function getSettings(client?: PoolClient): Promise<AppSettings> {
  const db = client ?? pool;
  const { rows } = await db.query<{
    initial_cash_pool: number;
    initial_paypay_balance: number;
    initial_suica_balance: number;
    safety_buffer: number;
    auto_settle_cards: boolean;
    default_expense_source: ExpenseSource;
    card_schedules: unknown;
  }>(
    `SELECT initial_cash_pool, initial_paypay_balance, initial_suica_balance,
            safety_buffer, auto_settle_cards, default_expense_source, card_schedules
     FROM app_settings
     WHERE id = 1`
  );

  const row = rows[0];
  return {
    initialCashPool: Number(row?.initial_cash_pool ?? 0),
    initialPaypayBalance: Number(row?.initial_paypay_balance ?? 0),
    initialSuicaBalance: Number(row?.initial_suica_balance ?? 0),
    safetyBuffer: Number(row?.safety_buffer ?? 0),
    autoSettleCards: Boolean(row?.auto_settle_cards ?? true),
    defaultExpenseSource: row?.default_expense_source ?? 'smbc',
    cardSchedules: normalizeCardSchedules(row?.card_schedules),
  };
}

/**
 * Automatically settle any card charges whose business-day-adjusted due_date <= today.
 * Uses an advisory lock so concurrent requests never double-settle.
 */
export async function runAutoSettlements(todayStr: string = getTodayJST()): Promise<number> {
  const client = await pool.connect();
  let createdCount = 0;
  try {
    await client.query('BEGIN');
    // Transaction-scoped advisory lock
    await client.query('SELECT pg_advisory_xact_lock(94827165)');

    const settings = await getSettings(client);
    if (!settings.autoSettleCards) {
      await client.query('COMMIT');
      return 0;
    }

    for (const card of CARD_SOURCES) {
      // Total card obligations (regular expenses + card-funded wallet transfers like View->Suica)
      // whose due_date has arrived (<= todayStr), grouped by due_date
      const { rows: dueBuckets } = await client.query<{ due_date: string; total: number }>(
        `SELECT due_date, SUM(amount)::bigint AS total
         FROM (
           SELECT due_date, amount
           FROM expenses
           WHERE source = $1 AND due_date IS NOT NULL AND due_date <= $2
           UNION ALL
           SELECT due_date, amount
           FROM wallet_transfers
           WHERE funding_source = $1 AND due_date IS NOT NULL AND due_date <= $2
         ) combined
         GROUP BY due_date
         ORDER BY due_date ASC`,
        [card, todayStr]
      );

      if (dueBuckets.length === 0) continue;

      const { rows: settledRows } = await client.query<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0)::bigint AS total
         FROM card_settlements
         WHERE card_source = $1`,
        [card]
      );

      let alreadySettled = Number(settledRows[0]?.total ?? 0);

      for (const bucket of dueBuckets) {
        const bucketTotal = Number(bucket.total);
        if (alreadySettled >= bucketTotal) {
          alreadySettled -= bucketTotal;
          continue;
        }
        const remainingToSettle = bucketTotal - alreadySettled;
        alreadySettled = 0;

        if (remainingToSettle > 0) {
          await client.query(
            `INSERT INTO card_settlements (card_source, amount, settlement_date, mode, note)
             VALUES ($1, $2, $3, 'auto', $4)`,
            [
              card,
              remainingToSettle,
              bucket.due_date,
              `${CARD_DEFINITIONS[card].label} 自動引き落とし (${bucket.due_date})`,
            ]
          );
          createdCount += 1;
        }
      }
    }

    await client.query('COMMIT');
    return createdCount;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Allocate settled amounts FIFO across each card's obligations (both regular expenses
 * and card-funded wallet transfers such as View->Suica) sorted by (due_date ASC, date ASC, kind, id ASC).
 * Returns enriched Expense & WalletTransfer objects with settledAmount & isSettled,
 * plus per-card remaining breakdown.
 */
export function allocateCardSettlements(
  rawExpenses: RawExpenseRow[],
  settlementTotalsByCard: Record<CardSource, number>,
  rawTransfers: RawWalletTransferRow[] = []
): {
  expenses: Expense[];
  transfers: WalletTransfer[];
  unsettledByCard: Record<CardSource, Map<string, number>>;
  totalUnsettledByCard: Record<CardSource, number>;
} {
  const remainingSettled: Record<CardSource, number> = {
    smbc: settlementTotalsByCard.smbc ?? 0,
    jcb: settlementTotalsByCard.jcb ?? 0,
    view: settlementTotalsByCard.view ?? 0,
  };

  type FifoItem =
    | { kind: 'expense'; id: number; amount: number; card: CardSource; date: string; dueDate: string }
    | { kind: 'transfer'; id: number; amount: number; card: CardSource; date: string; dueDate: string };

  const expenseSettledMap = new Map<number, number>();
  const transferSettledMap = new Map<number, number>();
  const cardFifoItems: FifoItem[] = [];

  for (const row of rawExpenses) {
    const amt = Number(row.amount);
    if (!isCardSource(row.source)) {
      expenseSettledMap.set(row.id, amt);
    } else {
      cardFifoItems.push({
        kind: 'expense',
        id: row.id,
        amount: amt,
        card: row.source,
        date: row.date,
        dueDate: row.due_date ?? row.date,
      });
    }
  }

  for (const row of rawTransfers) {
    const amt = Number(row.amount);
    if (!isCardSource(row.funding_source)) {
      transferSettledMap.set(row.id, amt);
    } else {
      cardFifoItems.push({
        kind: 'transfer',
        id: row.id,
        amount: amt,
        card: row.funding_source,
        date: row.date,
        dueDate: row.due_date ?? row.date,
      });
    }
  }

  // Sort FIFO for deterministic allocation
  cardFifoItems.sort((a, b) => {
    if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.kind !== b.kind) return a.kind === 'expense' ? -1 : 1;
    return a.id - b.id;
  });

  const unsettledByCard: Record<CardSource, Map<string, number>> = {
    smbc: new Map(),
    jcb: new Map(),
    view: new Map(),
  };
  const totalUnsettledByCard: Record<CardSource, number> = {
    smbc: 0,
    jcb: 0,
    view: 0,
  };

  for (const item of cardFifoItems) {
    const alloc = Math.min(item.amount, remainingSettled[item.card]);
    remainingSettled[item.card] -= alloc;
    if (item.kind === 'expense') {
      expenseSettledMap.set(item.id, alloc);
    } else {
      transferSettledMap.set(item.id, alloc);
    }

    const unsettled = item.amount - alloc;
    if (unsettled > 0) {
      totalUnsettledByCard[item.card] += unsettled;
      unsettledByCard[item.card].set(
        item.dueDate,
        (unsettledByCard[item.card].get(item.dueDate) ?? 0) + unsettled
      );
    }
  }

  const expenses: Expense[] = rawExpenses.map((row) => {
    const amt = Number(row.amount);
    const settledAmount = expenseSettledMap.get(row.id) ?? 0;
    return {
      id: row.id,
      name: row.name,
      amount: amt,
      source: row.source,
      date: row.date,
      dueDate: row.due_date,
      memo: row.memo,
      createdAt: row.created_at.toISOString(),
      settledAmount,
      isSettled: settledAmount >= amt,
    };
  });

  const transfers: WalletTransfer[] = rawTransfers.map((row) => {
    const amt = Number(row.amount);
    const settledAmount = transferSettledMap.get(row.id) ?? 0;
    return {
      id: row.id,
      targetWallet: row.target_wallet,
      fundingSource: row.funding_source,
      amount: amt,
      date: row.date,
      dueDate: row.due_date,
      memo: row.memo,
      createdAt: row.created_at.toISOString(),
      settledAmount,
      isSettled: settledAmount >= amt,
    };
  });

  return { expenses, transfers, unsettledByCard, totalUnsettledByCard };
}

export async function getAllAllocatedExpenses(): Promise<{
  expenses: Expense[];
  transfers: WalletTransfer[];
  settlements: CardSettlement[];
  unsettledByCard: Record<CardSource, Map<string, number>>;
  totalUnsettledByCard: Record<CardSource, number>;
  settlementTotalsByCard: Record<CardSource, number>;
}> {
  const [expRes, trRes, setRes] = await Promise.all([
    pool.query<RawExpenseRow>(
      `SELECT id, name, amount, source, date, due_date, memo, created_at
       FROM expenses
       ORDER BY date DESC, id DESC`
    ),
    pool.query<RawWalletTransferRow>(
      `SELECT id, target_wallet, funding_source, amount, date, due_date, memo, created_at
       FROM wallet_transfers
       ORDER BY date DESC, id DESC`
    ),
    pool.query<RawSettlementRow>(
      `SELECT id, card_source, amount, settlement_date, mode, note, created_at
       FROM card_settlements
       ORDER BY settlement_date DESC, id DESC`
    ),
  ]);

  const settlements = setRes.rows.map(mapSettlement);
  const settlementTotalsByCard: Record<CardSource, number> = { smbc: 0, jcb: 0, view: 0 };
  for (const s of settlements) {
    settlementTotalsByCard[s.cardSource] += s.amount;
  }

  const { expenses, transfers, unsettledByCard, totalUnsettledByCard } = allocateCardSettlements(
    expRes.rows,
    settlementTotalsByCard,
    trRes.rows
  );

  return {
    expenses,
    transfers,
    settlements,
    unsettledByCard,
    totalUnsettledByCard,
    settlementTotalsByCard,
  };
}

export async function computeCurrentWalletBalances(): Promise<WalletBalances> {
  const [settings, incRes, adjRes, expRes, setRes, trTargetRes, trCashFundRes] = await Promise.all([
    getSettings(),
    pool.query<{ total: number }>('SELECT COALESCE(SUM(amount), 0)::bigint AS total FROM incomes'),
    pool.query<{ wallet: WalletSource; total: number }>(
      'SELECT wallet, COALESCE(SUM(delta), 0)::bigint AS total FROM balance_adjustments GROUP BY wallet'
    ),
    pool.query<{ source: WalletSource; total: number }>(
      `SELECT source, COALESCE(SUM(amount), 0)::bigint AS total
       FROM expenses
       WHERE source IN ('cash', 'paypay', 'suica')
       GROUP BY source`
    ),
    pool.query<{ total: number }>(
      'SELECT COALESCE(SUM(amount), 0)::bigint AS total FROM card_settlements'
    ),
    pool.query<{ target_wallet: TransferTargetWallet; total: number }>(
      'SELECT target_wallet, COALESCE(SUM(amount), 0)::bigint AS total FROM wallet_transfers GROUP BY target_wallet'
    ),
    pool.query<{ total: number }>(
      `SELECT COALESCE(SUM(amount), 0)::bigint AS total FROM wallet_transfers WHERE funding_source = 'cash'`
    ),
  ]);

  const adjByWallet: Record<WalletSource, number> = { cash: 0, paypay: 0, suica: 0 };
  for (const r of adjRes.rows) {
    adjByWallet[r.wallet] = Number(r.total);
  }

  const expByWallet: Record<WalletSource, number> = { cash: 0, paypay: 0, suica: 0 };
  for (const r of expRes.rows) {
    expByWallet[r.source] = Number(r.total);
  }

  const transferInByWallet: Record<TransferTargetWallet, number> = { paypay: 0, suica: 0 };
  for (const r of trTargetRes.rows) {
    transferInByWallet[r.target_wallet] = Number(r.total);
  }

  const incomesTotal = Number(incRes.rows[0]?.total ?? 0);
  const cardSettlementsTotal = Number(setRes.rows[0]?.total ?? 0);
  const cashFundedTransfersTotal = Number(trCashFundRes.rows[0]?.total ?? 0);

  const cashPool =
    settings.initialCashPool +
    incomesTotal +
    adjByWallet.cash -
    expByWallet.cash -
    cardSettlementsTotal -
    cashFundedTransfersTotal;

  const paypayBalance =
    settings.initialPaypayBalance +
    transferInByWallet.paypay +
    adjByWallet.paypay -
    expByWallet.paypay;

  const suicaBalance =
    settings.initialSuicaBalance +
    transferInByWallet.suica +
    adjByWallet.suica -
    expByWallet.suica;

  return {
    cashPool,
    paypayBalance,
    suicaBalance,
    totalLiquidBalance: cashPool + paypayBalance + suicaBalance,
  };
}

export async function computeCurrentCashPool(): Promise<number> {
  const balances = await computeCurrentWalletBalances();
  return balances.cashPool;
}

export interface DebitShortfall {
  dueDate: string;
  shortfall: number;
}

/**
 * Chronologically simulate upcoming card debits against current cashPool,
 * assuming each unconfirmed planned salary is deposited on the 23rd of its yearMonth.
 * Returns the earliest shortfall if any debit date drops projected cash below 0, else null.
 */
export function checkCardDebitShortfall(
  cashPool: number,
  cardSchedules: Array<{ dueDate: string; amount: number }>,
  plannedSalaries: Array<{
    yearMonth: string;
    estimatedAmount: number;
    status: 'planned' | 'confirmed';
  }>
): DebitShortfall | null {
  type CashEvent = { date: string; kind: 'salary' | 'debit'; amount: number };
  const events: CashEvent[] = [];

  for (const s of cardSchedules) {
    if (s.amount > 0) {
      events.push({ date: s.dueDate, kind: 'debit', amount: s.amount });
    }
  }
  if (events.length === 0) return null;

  for (const ps of plannedSalaries) {
    if (ps.status === 'planned' && ps.estimatedAmount > 0) {
      events.push({
        date: `${ps.yearMonth}-23`,
        kind: 'salary',
        amount: ps.estimatedAmount,
      });
    }
  }

  // Sort chronologically; on the same date, salary deposits before card debits
  events.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.kind === b.kind) return 0;
    return a.kind === 'salary' ? -1 : 1;
  });

  let runningCash = cashPool;
  let i = 0;
  while (i < events.length) {
    const currentDate = events[i].date;
    let hadDebit = false;
    while (i < events.length && events[i].date === currentDate) {
      if (events[i].kind === 'salary') {
        runningCash += events[i].amount;
      } else {
        runningCash -= events[i].amount;
        hadDebit = true;
      }
      i++;
    }
    if (hadDebit && runningCash < 0) {
      return { dueDate: currentDate, shortfall: -runningCash };
    }
  }

  return null;
}

export function getOverdueUnconfirmedSalaries(
  plannedSalaries: PlannedSalary[],
  todayStr: string
): PlannedSalary[] {
  return plannedSalaries
    .filter(
      (ps) =>
        ps.status === 'planned' &&
        ps.estimatedAmount > 0 &&
        `${ps.yearMonth}-23` <= todayStr
    )
    .sort((a, b) => a.yearMonth.localeCompare(b.yearMonth) || a.id - b.id);
}

/**
 * Build per-card hold summaries and compute totalCardHold using ALL unsettled card balances
 * so credit card spending immediately reduces buying power regardless of closing/due dates.
 */
export function summarizeCardHolds(
  unsettledByCard: Record<CardSource, Map<string, number>>,
  totalUnsettledByCard: Record<CardSource, number>,
  today: string,
  cardSchedules?: CardSchedules
): {
  cardSummaries: CardHoldSummary[];
  totalCardHold: number;
  allCardDebits: Array<{ dueDate: string; amount: number }>;
  nextPaymentDebits: Array<{ dueDate: string; amount: number }>;
} {
  const cardSummaries: CardHoldSummary[] = CARD_SOURCES.map((card) => {
    const nextPaymentDate = getNextCardPaymentDate(card, today, cardSchedules);
    const map = unsettledByCard[card];
    const upcomingSchedule = Array.from(map.entries())
      .map(([dueDate, amount]) => ({ dueDate, amount }))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    let nextPaymentAmount = 0;
    let laterPaymentAmount = 0;
    for (const item of upcomingSchedule) {
      if (item.dueDate <= nextPaymentDate) {
        nextPaymentAmount += item.amount;
      } else {
        laterPaymentAmount += item.amount;
      }
    }

    return {
      card: {
        ...CARD_DEFINITIONS[card],
        closingDay: cardSchedules?.[card]?.closingDay ?? CARD_DEFINITIONS[card].closingDay,
        paymentDay: cardSchedules?.[card]?.paymentDay ?? CARD_DEFINITIONS[card].paymentDay,
      },
      unsettledTotal: totalUnsettledByCard[card],
      nextPaymentDate,
      nextPaymentAmount,
      laterPaymentAmount,
      upcomingSchedule,
    };
  });

  const totalCardHold = cardSummaries.reduce((sum, cs) => sum + cs.unsettledTotal, 0);
  const allCardDebits = cardSummaries.flatMap((cs) => cs.upcomingSchedule);
  const nextPaymentDebits = cardSummaries.flatMap((cs) =>
    cs.upcomingSchedule.filter((item) => item.dueDate <= cs.nextPaymentDate)
  );

  return { cardSummaries, totalCardHold, allCardDebits, nextPaymentDebits };
}

export interface SubscriptionScheduleInput {
  id: number;
  name: string;
  amount: number;
  cycle: SubscriptionCycle;
  billingMonth: number | null;
  billingDay: number | null;
  source: ExpenseSource;
  active: boolean;
  startYearMonth: string;
}

/**
 * Compute upcoming (unposted) cash/e-money subscription debits scheduled in targetYearMonths
 * (defaults to the current month of todayStr).
 * Once the debit date arrives, runAutoSubscriptions posts the expense to the wallet so it is
 * no longer in upcomingCashDebits, keeping buyingPower continuous.
 */
export function computeUpcomingCashDebits(
  subscriptions: SubscriptionScheduleInput[],
  postedRuns: ReadonlySet<string | number>,
  todayStr: string,
  targetYearMonths?: string[]
): CashDebitScheduleItem[] {
  const currentYearMonth = todayStr.slice(0, 7);
  const months = targetYearMonths && targetYearMonths.length > 0 ? targetYearMonths : [currentYearMonth];
  const items: CashDebitScheduleItem[] = [];

  for (const ym of months) {
    const targetMonth = Number(ym.slice(5, 7));

    for (const sub of subscriptions) {
      if (!sub.active || isCardSource(sub.source)) continue;
      if (sub.startYearMonth > ym) continue;
      if (sub.cycle === 'yearly' && Number(sub.billingMonth) !== targetMonth) continue;

      const isPosted =
        postedRuns.has(`${sub.id}:${ym}`) ||
        (ym === currentYearMonth && postedRuns.has(sub.id));
      if (isPosted) continue;

      const billingDay = sub.billingDay ?? 1;
      const debitDate = getSubscriptionCashDebitDate(billingDay, ym);
      if (debitDate <= todayStr) continue;

      items.push({
        subscriptionId: sub.id,
        name: sub.name,
        amount: Number(sub.amount),
        source: sub.source,
        debitDate,
        billingDay,
        cycle: sub.cycle,
      });
    }
  }

  return items.sort(
    (a, b) => a.debitDate.localeCompare(b.debitDate) || a.subscriptionId - b.subscriptionId
  );
}

/**
 * Compute the 2-month planned salary breakdown shown in the dashboard and included in buyingPower.
 * Defaults to [currentYearMonth, nextYearMonth], and advances to [nextYearMonth, nextNextYearMonth]
 * once currentYearMonth has no remaining unconfirmed planned salaries and at least one confirmed
 * salary (or recorded salary income) in currentYearMonth.
 */
export function computePlannedSalaryBreakdown(
  plannedSalaries: Array<{
    yearMonth: string;
    estimatedAmount: number;
    status: 'planned' | 'confirmed';
  }>,
  currentYearMonth: string,
  hasSalaryIncomeInCurrentMonth: boolean = false
): {
  breakdown: [MonthlyScheduleBucket, MonthlyScheduleBucket];
  includedTotal: number;
  thisMonthTotal: number;
  allPlannedTotal: number;
  advanced: boolean;
} {
  const nextYearMonth = shiftYearMonth(currentYearMonth, 1);
  const nextNextYearMonth = shiftYearMonth(currentYearMonth, 2);

  let hasPlannedInCurrent = false;
  let hasConfirmedInCurrent = false;
  let thisMonthTotal = 0;
  let allPlannedTotal = 0;

  for (const ps of plannedSalaries) {
    if (ps.status === 'planned') {
      allPlannedTotal += ps.estimatedAmount;
      if (ps.yearMonth === currentYearMonth) {
        hasPlannedInCurrent = true;
        thisMonthTotal += ps.estimatedAmount;
      }
    } else if (ps.yearMonth === currentYearMonth) {
      hasConfirmedInCurrent = true;
    }
  }

  const advanced = !hasPlannedInCurrent && (hasConfirmedInCurrent || hasSalaryIncomeInCurrentMonth);
  const month1 = advanced ? nextYearMonth : currentYearMonth;
  const month2 = advanced ? nextNextYearMonth : nextYearMonth;

  let amount1 = 0;
  let amount2 = 0;
  for (const ps of plannedSalaries) {
    if (ps.status !== 'planned') continue;
    if (ps.yearMonth === month1) amount1 += ps.estimatedAmount;
    else if (ps.yearMonth === month2) amount2 += ps.estimatedAmount;
  }

  return {
    breakdown: [
      { yearMonth: month1, amount: amount1 },
      { yearMonth: month2, amount: amount2 },
    ],
    includedTotal: amount1 + amount2,
    thisMonthTotal,
    allPlannedTotal,
    advanced,
  };
}

/**
 * Compute the 2-month debit hold breakdown (cards + cash/e-money subscriptions).
 * - Includes ALL unsettled card obligations; anything beyond month2 is aggregated into bucket 2
 *   (with includesLater = true) so buyingPower always reflects credit card payments immediately.
 * - Includes upcoming cash/e-money subscriptions for both displayed months.
 * - Advances from [currentYM, nextYM] to [nextYM, nextNextYM] when currentYM has no remaining
 *   debits and either future debits exist or debits were already completed in currentYM.
 */
export function computeDebitHoldBreakdown(
  allCardDebits: Array<{ dueDate: string; amount: number }>,
  subscriptions: SubscriptionScheduleInput[],
  postedSubRuns: Set<string>,
  today: string,
  hasCompletedDebitInCurrentMonth: boolean = false
): {
  breakdown: [MonthlyScheduleBucket, MonthlyScheduleBucket];
  upcomingCashDebits: CashDebitScheduleItem[];
  totalCardHold: number;
  totalCashDebitHold: number;
  totalDebitHold: number;
  advanced: boolean;
} {
  const currentYM = today.slice(0, 7);
  const nextYM = shiftYearMonth(currentYM, 1);
  const nextNextYM = shiftYearMonth(currentYM, 2);

  let currentCardRemaining = 0;
  let futureCardRemaining = 0;
  for (const d of allCardDebits) {
    if (d.amount <= 0) continue;
    const ym = d.dueDate.slice(0, 7);
    if (ym <= currentYM) {
      currentCardRemaining += d.amount;
    } else {
      futureCardRemaining += d.amount;
    }
  }

  const currentCashDebits = computeUpcomingCashDebits(subscriptions, postedSubRuns, today, [currentYM]);
  const currentCashRemaining = currentCashDebits.reduce((sum, item) => sum + item.amount, 0);
  const currentTotalRemaining = currentCardRemaining + currentCashRemaining;

  let advanced = false;
  if (currentTotalRemaining === 0) {
    const futureCashDebits = computeUpcomingCashDebits(subscriptions, postedSubRuns, today, [
      nextYM,
      nextNextYM,
    ]);
    if (futureCardRemaining > 0 || futureCashDebits.length > 0 || hasCompletedDebitInCurrentMonth) {
      advanced = true;
    }
  }

  const month1 = advanced ? nextYM : currentYM;
  const month2 = advanced ? nextNextYM : nextYM;
  const upcomingCashDebits = computeUpcomingCashDebits(subscriptions, postedSubRuns, today, [
    month1,
    month2,
  ]);

  let amount1 = 0;
  let amount2 = 0;
  let includesLater = false;
  let totalCardHold = 0;

  for (const d of allCardDebits) {
    if (d.amount <= 0) continue;
    totalCardHold += d.amount;
    const ym = d.dueDate.slice(0, 7);
    if (ym <= month1) {
      amount1 += d.amount;
    } else {
      amount2 += d.amount;
      if (ym > month2) {
        includesLater = true;
      }
    }
  }

  let totalCashDebitHold = 0;
  for (const c of upcomingCashDebits) {
    totalCashDebitHold += c.amount;
    const ym = c.debitDate.slice(0, 7);
    if (ym <= month1) {
      amount1 += c.amount;
    } else {
      amount2 += c.amount;
    }
  }

  return {
    breakdown: [
      { yearMonth: month1, amount: amount1 },
      { yearMonth: month2, amount: amount2, includesLater },
    ],
    upcomingCashDebits,
    totalCardHold,
    totalCashDebitHold,
    totalDebitHold: totalCardHold + totalCashDebitHold,
    advanced,
  };
}

export function computeNextPaydayCashCheck(
  cashPool: number,
  allCardDebits: Array<{ dueDate: string; amount: number }>,
  subscriptions: SubscriptionScheduleInput[],
  postedSubRuns: ReadonlySet<string | number>,
  today: string,
  salaryCompletedInCurrentMonth: boolean
): NextPaydayCashCheck {
  const currentYM = today.slice(0, 7);
  const currentPayday = `${currentYM}-23`;
  const nextYM = shiftYearMonth(currentYM, 1);
  const nextPayday = `${nextYM}-23`;

  const nextPaydayDate =
    today <= currentPayday && !salaryCompletedInCurrentMonth ? currentPayday : nextPayday;

  const targetMonths = nextPaydayDate === currentPayday ? [currentYM] : [currentYM, nextYM];
  const upcomingCashDebits = computeUpcomingCashDebits(
    subscriptions,
    postedSubRuns,
    today,
    targetMonths
  );

  let scheduledDebitTotal = 0;
  for (const d of allCardDebits) {
    if (d.amount > 0 && d.dueDate < nextPaydayDate) {
      scheduledDebitTotal += d.amount;
    }
  }
  for (const c of upcomingCashDebits) {
    if (c.source === 'cash' && c.debitDate < nextPaydayDate) {
      scheduledDebitTotal += c.amount;
    }
  }

  const shortfall = Math.max(0, scheduledDebitTotal - cashPool);
  return {
    nextPaydayDate,
    scheduledDebitTotal,
    cashBalance: cashPool,
    isSufficient: cashPool >= scheduledDebitTotal,
    shortfall,
  };
}

export async function buildDashboardSummary(options?: {
  year?: number;
  today?: string;
}): Promise<DashboardSummary> {
  const today = options?.today ?? getTodayJST();
  await runAutoSubscriptions(today);
  await runAutoSettlements(today);

  const { year: todayYear, month: todayMonth } = parseDateParts(today);
  const currentYearMonth = `${String(todayYear).padStart(4, '0')}-${String(todayMonth).padStart(2, '0')}`;
  const targetYear = options?.year ?? todayYear;
  const monthRange = getMonthRange(currentYearMonth);
  const weekRange = getSundayWeekRange(today);

  const [
    settings,
    allocated,
    incomesRes,
    plannedRes,
    adjRes,
    activeSubsRes,
    subRunsRes,
  ] = await Promise.all([
    getSettings(),
    getAllAllocatedExpenses(),
    pool.query<RawIncomeRow>(
      'SELECT id, category, name, amount, date, planned_salary_id, memo, created_at FROM incomes ORDER BY date DESC, id DESC'
    ),
    pool.query<RawPlannedSalaryRow>(
      `SELECT ps.id, ps.year_month, ps.label, ps.hourly_rate, ps.hours, ps.extra_allowance,
              ps.status, ps.confirmed_income_id, ps.created_at,
              i.amount AS confirmed_amount, i.date AS confirmed_date
       FROM planned_salaries ps
       LEFT JOIN incomes i ON i.id = ps.confirmed_income_id
       ORDER BY ps.year_month DESC, ps.id ASC`
    ),
    pool.query<{ wallet: WalletSource; total: number }>(
      'SELECT wallet, COALESCE(SUM(delta), 0)::bigint AS total FROM balance_adjustments GROUP BY wallet'
    ),
    pool.query<RawSubscriptionRow>(
      `SELECT id, name, amount, cycle, billing_month, billing_day, source, active, start_year_month, memo, created_at
       FROM subscriptions
       WHERE active = TRUE`
    ),
    pool.query<{ subscription_id: number; billing_year_month: string }>(
      'SELECT subscription_id, billing_year_month FROM subscription_runs WHERE billing_year_month >= $1',
      [currentYearMonth]
    ),
  ]);

  const activeSubscriptionCount = activeSubsRes.rows.length;
  const subscriptionMonthlyEquivalent = Math.round(
    activeSubsRes.rows.reduce(
      (sum, s) => sum + (s.cycle === 'yearly' ? Number(s.amount) / 12 : Number(s.amount)),
      0
    )
  );

  const incomes = incomesRes.rows.map(mapIncome);
  const plannedSalaries = plannedRes.rows.map(mapPlannedSalary);
  const adjByWallet: Record<WalletSource, number> = { cash: 0, paypay: 0, suica: 0 };
  for (const r of adjRes.rows) {
    adjByWallet[r.wallet] = Number(r.total);
  }

  // Wallet balances calculation (cashPool, paypayBalance, suicaBalance)
  let totalIncomesAll = 0;
  let thisMonthIncomeTotal = 0;
  for (const inc of incomes) {
    totalIncomesAll += inc.amount;
    if (inc.date >= monthRange.start && inc.date <= monthRange.end) {
      thisMonthIncomeTotal += inc.amount;
    }
  }

  let cashExpensesAll = 0;
  let paypayExpensesAll = 0;
  let suicaExpensesAll = 0;
  let thisMonthExpenseTotal = 0;
  let todayExpenseTotal = 0;
  let thisWeekExpenseTotal = 0;
  for (const exp of allocated.expenses) {
    if (exp.source === 'cash') {
      cashExpensesAll += exp.amount;
    } else if (exp.source === 'paypay') {
      paypayExpensesAll += exp.amount;
    } else if (exp.source === 'suica') {
      suicaExpensesAll += exp.amount;
    }
    if (exp.date >= monthRange.start && exp.date <= monthRange.end) {
      thisMonthExpenseTotal += exp.amount;
    }
    if (exp.date === today) {
      todayExpenseTotal += exp.amount;
    }
    if (exp.date >= weekRange.start && exp.date <= weekRange.end) {
      thisWeekExpenseTotal += exp.amount;
    }
  }

  let paypayTransfersAll = 0;
  let suicaTransfersAll = 0;
  let cashFundedTransfersAll = 0;
  for (const tr of allocated.transfers) {
    if (tr.targetWallet === 'paypay') paypayTransfersAll += tr.amount;
    else if (tr.targetWallet === 'suica') suicaTransfersAll += tr.amount;
    if (tr.fundingSource === 'cash') cashFundedTransfersAll += tr.amount;
  }

  const totalCardSettlements =
    allocated.settlementTotalsByCard.smbc +
    allocated.settlementTotalsByCard.jcb +
    allocated.settlementTotalsByCard.view;

  const cashPool =
    settings.initialCashPool +
    totalIncomesAll +
    adjByWallet.cash -
    cashExpensesAll -
    totalCardSettlements -
    cashFundedTransfersAll;

  const paypayBalance =
    settings.initialPaypayBalance +
    paypayTransfersAll +
    adjByWallet.paypay -
    paypayExpensesAll;

  const suicaBalance =
    settings.initialSuicaBalance +
    suicaTransfersAll +
    adjByWallet.suica -
    suicaExpensesAll;

  const totalLiquidBalance = cashPool + paypayBalance + suicaBalance;

  const { cardSummaries, allCardDebits } = summarizeCardHolds(
    allocated.unsettledByCard,
    allocated.totalUnsettledByCard,
    today,
    settings.cardSchedules
  );

  const postedSubRuns = new Set(
    subRunsRes.rows.map((r) => `${r.subscription_id}:${r.billing_year_month}`)
  );
  const activeSubsNormalized: SubscriptionScheduleInput[] = activeSubsRes.rows.map((r) => ({
    id: r.id,
    name: r.name,
    amount: Number(r.amount),
    cycle: r.cycle,
    billingMonth: r.billing_month !== null ? Number(r.billing_month) : null,
    billingDay: r.billing_day !== null ? Number(r.billing_day) : null,
    source: r.source,
    active: Boolean(r.active),
    startYearMonth: r.start_year_month,
  }));

  const hasCompletedDebitInCurrentMonth =
    allocated.settlements.some((s) => s.settlementDate.slice(0, 7) === currentYearMonth) ||
    activeSubsNormalized.some(
      (s) => !isCardSource(s.source) && postedSubRuns.has(`${s.id}:${currentYearMonth}`)
    );

  const {
    breakdown: debitHoldBreakdown,
    upcomingCashDebits,
    totalCardHold,
    totalCashDebitHold,
    totalDebitHold,
  } = computeDebitHoldBreakdown(
    allCardDebits,
    activeSubsNormalized,
    postedSubRuns,
    today,
    hasCompletedDebitInCurrentMonth
  );

  const hasSalaryIncomeInCurrentMonth = incomes.some(
    (inc) => inc.category === 'salary' && inc.date >= monthRange.start && inc.date <= monthRange.end
  );
  const {
    breakdown: plannedSalaryBreakdown,
    includedTotal: plannedSalaryIncluded,
    thisMonthTotal: plannedSalaryThisMonth,
    allPlannedTotal: plannedSalaryAll,
    advanced: plannedSalaryAdvanced,
  } = computePlannedSalaryBreakdown(
    plannedSalaries,
    currentYearMonth,
    hasSalaryIncomeInCurrentMonth
  );

  const nextPaydayCashCheck = computeNextPaydayCashCheck(
    cashPool,
    allCardDebits,
    activeSubsNormalized,
    postedSubRuns,
    today,
    plannedSalaryAdvanced
  );

  const immediateBuyingPower = totalLiquidBalance - totalDebitHold;
  const buyingPowerRaw = totalLiquidBalance + plannedSalaryIncluded - totalDebitHold;
  const buyingPower = buyingPowerRaw - settings.safetyBuffer;

  const allowanceEndDate = getMonthRange(plannedSalaryBreakdown[1].yearMonth).end;
  const remainingDaysInMonth = diffDaysInclusive(today, allowanceEndDate);
  const dailyAllowance = Math.floor(buyingPower / remainingDaysInMonth);
  const weeklyAllowance = Math.floor(dailyAllowance * Math.min(7, remainingDaysInMonth));

  // Chronological check assuming planned salaries are deposited on the 23rd of their yearMonth.
  // Card debits & cash-source subscriptions are drawn from cashPool (bank account).
  const allScheduledBankDebits = [
    ...allCardDebits,
    ...upcomingCashDebits
      .filter((d) => d.source === 'cash')
      .map((d) => ({ dueDate: d.debitDate, amount: d.amount })),
  ];
  const debitShortfall = checkCardDebitShortfall(cashPool, allScheduledBankDebits, plannedSalaries);
  const nextTotalDebitWarning = debitShortfall !== null;

  let status: 'safe' | 'caution' | 'danger' = 'safe';
  let statusMessage = '買付余力は安全圏です';
  if (buyingPower < 0) {
    status = 'danger';
    statusMessage = '買付余力がマイナスです！追加支出を控えてください';
  } else if (debitShortfall) {
    status = 'danger';
    const [, sm, sd] = debitShortfall.dueDate.split('-').map(Number);
    statusMessage = `${sm}/${sd} の引き落としで現金残高が ¥${debitShortfall.shortfall.toLocaleString('ja-JP')} 不足する見込みです（毎月23日給料加算考慮）`;
  } else if (dailyAllowance < 1500) {
    status = 'caution';
    statusMessage = '1日あたりの使える目安が少なくなっています';
  }

  // Annual income breakdown (salary vs extra separated!)
  const yearPrefix = `${String(targetYear).padStart(4, '0')}-`;
  const monthlyBreakdown = Array.from({ length: 12 }, (_, idx) => ({
    month: idx + 1,
    salary: 0,
    extra: 0,
    expense: 0,
  }));

  let salaryTotal = 0;
  let extraTotal = 0;
  for (const inc of incomes) {
    if (inc.date.startsWith(yearPrefix)) {
      const m = Number(inc.date.slice(5, 7)) - 1;
      if (inc.category === 'salary') {
        salaryTotal += inc.amount;
        if (m >= 0 && m < 12) monthlyBreakdown[m].salary += inc.amount;
      } else {
        extraTotal += inc.amount;
        if (m >= 0 && m < 12) monthlyBreakdown[m].extra += inc.amount;
      }
    }
  }
  for (const exp of allocated.expenses) {
    if (exp.date.startsWith(yearPrefix)) {
      const m = Number(exp.date.slice(5, 7)) - 1;
      if (m >= 0 && m < 12) monthlyBreakdown[m].expense += exp.amount;
    }
  }

  const annualIncome: AnnualIncomeSummary = {
    year: targetYear,
    salaryTotal,
    extraTotal,
    combinedTotal: salaryTotal + extraTotal,
    monthlyBreakdown,
  };

  // Recent distinct names for fast 1-tap suggestions
  const recentExpenseNames: string[] = [];
  const seenExp = new Set<string>();
  for (const exp of allocated.expenses) {
    if (!seenExp.has(exp.name)) {
      seenExp.add(exp.name);
      recentExpenseNames.push(exp.name);
      if (recentExpenseNames.length >= 12) break;
    }
  }

  const recentIncomeNames: string[] = [];
  const seenInc = new Set<string>();
  for (const inc of incomes) {
    if (!seenInc.has(inc.name)) {
      seenInc.add(inc.name);
      recentIncomeNames.push(inc.name);
      if (recentIncomeNames.length >= 10) break;
    }
  }

  const unconfirmedOverdueSalaries = getOverdueUnconfirmedSalaries(plannedSalaries, today);
  const unconfirmedPlannedSalaries = plannedSalaries.filter((ps) => ps.status === 'planned');
  const assets = await getAssetOverview({
    cashPool,
    paypayBalance,
    suicaBalance,
    totalLiquidBalance,
  });

  return {
    today,
    currentYearMonth,
    settings,
    cashPool,
    paypayBalance,
    suicaBalance,
    totalLiquidBalance,
    totalCardHold,
    totalCashDebitHold,
    totalDebitHold,
    plannedSalaryThisMonth,
    plannedSalaryIncluded,
    plannedSalaryAll,
    plannedSalaryBreakdown,
    debitHoldBreakdown,
    immediateBuyingPower,
    buyingPower,
    buyingPowerRaw,
    remainingDaysInMonth,
    allowanceEndDate,
    dailyAllowance,
    weeklyAllowance,
    status,
    statusMessage,
    nextTotalDebitWarning,
    nextPaydayCashCheck,
    thisMonthExpenseTotal,
    thisMonthIncomeTotal,
    todayExpenseTotal,
    thisWeekExpenseTotal,
    activeSubscriptionCount,
    subscriptionMonthlyEquivalent,
    unconfirmedOverdueSalaries,
    unconfirmedPlannedSalaries,
    cardSummaries,
    upcomingCashDebits,
    assets,
    annualIncome,
    recentNames: {
      expense: recentExpenseNames,
      income: recentIncomeNames,
    },
  };
}
