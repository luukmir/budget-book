import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { initDb, pool } from './db.js';
import {
  buildDashboardSummary,
  computeCurrentWalletBalances,
  getAllAllocatedExpenses,
  getAssetOverview,
  getSettings,
  listSubscriptions,
  mapAdjustment,
  mapIncome,
  mapPlannedSalary,
  mapSettlement,
  normalizeAssetHoldings,
  runAutoSettlements,
  runAutoSubscriptions,
  upsertDailyAssetSnapshot,
} from './accounting.js';
import {
  calculateCardDueDate,
  getMonthRange,
  getSubscriptionCardDueDate,
  getSubscriptionCashDebitDate,
  getSundayWeekRange,
  getTodayJST,
} from '../shared/holidays.js';
import {
  CARD_SOURCES,
  EXPENSE_SOURCES,
  FUNDING_SOURCE_LABELS,
  isCardSource,
  isWalletSource,
  TRANSFER_FUNDING_SOURCES,
  TRANSFER_TARGET_WALLETS,
  WALLET_LABELS,
  type CardSchedules,
  type CardSource,
  type ExpenseSource,
  type IncomeCategory,
  type TransferFundingSource,
  type TransferTargetWallet,
  type WalletSource,
} from '../shared/types.js';

dotenv.config();

const app = new Hono();
app.use('*', compress());

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const YM_RE = /^\d{4}-\d{2}$/;

function isValidExpenseSource(v: unknown): v is ExpenseSource {
  return typeof v === 'string' && EXPENSE_SOURCES.includes(v as ExpenseSource);
}

function isValidCardSource(v: unknown): v is CardSource {
  return typeof v === 'string' && CARD_SOURCES.includes(v as CardSource);
}

function isValidTargetWallet(v: unknown): v is TransferTargetWallet {
  return typeof v === 'string' && TRANSFER_TARGET_WALLETS.includes(v as TransferTargetWallet);
}

function isValidFundingSource(v: unknown): v is TransferFundingSource {
  return typeof v === 'string' && TRANSFER_FUNDING_SOURCES.includes(v as TransferFundingSource);
}

function isValidIncomeCategory(v: unknown): v is IncomeCategory {
  return v === 'salary' || v === 'extra';
}

// Health check
app.get('/api/health', async (c) => {
  await pool.query('SELECT 1');
  return c.json({ ok: true, today: getTodayJST() });
});

// Dashboard summary (runs auto-settlements first)
app.get('/api/dashboard', async (c) => {
  const yearParam = c.req.query('year');
  const year = yearParam && /^\d{4}$/.test(yearParam) ? Number(yearParam) : undefined;
  const summary = await buildDashboardSummary({ year });
  return c.json(summary);
});

// Period transactions (daily / weekly Sunday-start / monthly 1st-to-end)
app.get('/api/transactions', async (c) => {
  await runAutoSubscriptions();
  await runAutoSettlements();
  const view = c.req.query('view') ?? 'monthly';
  const today = getTodayJST();
  const dateParam = c.req.query('date') ?? today;
  const anchorDate = DATE_RE.test(dateParam) ? dateParam : today;

  let start = anchorDate;
  let end = anchorDate;
  if (view === 'weekly') {
    const range = getSundayWeekRange(anchorDate);
    start = range.start;
    end = range.end;
  } else if (view === 'monthly') {
    const ym = anchorDate.slice(0, 7);
    const range = getMonthRange(ym);
    start = range.start;
    end = range.end;
  }

  const [allocated, incRes, adjRes] = await Promise.all([
    getAllAllocatedExpenses(),
    pool.query(
      `SELECT id, category, name, amount, date, planned_salary_id, memo, created_at
       FROM incomes
       WHERE date >= $1 AND date <= $2
       ORDER BY date DESC, id DESC`,
      [start, end]
    ),
    pool.query(
      `SELECT id, wallet, date, expected_balance, actual_balance, delta, note, created_at
       FROM balance_adjustments
       WHERE date >= $1 AND date <= $2
       ORDER BY date DESC, id DESC`,
      [start, end]
    ),
  ]);

  const expenses = allocated.expenses.filter((e) => e.date >= start && e.date <= end);
  const transfers = allocated.transfers.filter((t) => t.date >= start && t.date <= end);
  const settlements = allocated.settlements.filter(
    (s) => s.settlementDate >= start && s.settlementDate <= end
  );
  const incomes = incRes.rows.map(mapIncome);
  const adjustments = adjRes.rows.map(mapAdjustment);

  const bySource: Record<ExpenseSource, number> = {
    cash: 0,
    paypay: 0,
    suica: 0,
    smbc: 0,
    jcb: 0,
    view: 0,
  };
  let totalExpense = 0;
  for (const e of expenses) {
    bySource[e.source] += e.amount;
    totalExpense += e.amount;
  }

  let transferMoveTotal = 0;
  let transferDirectTotal = 0;
  for (const t of transfers) {
    if (t.fundingSource === 'direct') {
      transferDirectTotal += t.amount;
    } else {
      transferMoveTotal += t.amount;
    }
  }

  let salaryIncome = 0;
  let extraIncome = 0;
  for (const inc of incomes) {
    if (inc.category === 'salary') salaryIncome += inc.amount;
    else extraIncome += inc.amount;
  }

  // Daily chart buckets inside [start, end]
  const dailyMap = new Map<string, { date: string; expense: number; income: number }>();
  for (const e of expenses) {
    const entry = dailyMap.get(e.date) ?? { date: e.date, expense: 0, income: 0 };
    entry.expense += e.amount;
    dailyMap.set(e.date, entry);
  }
  for (const inc of incomes) {
    const entry = dailyMap.get(inc.date) ?? { date: inc.date, expense: 0, income: 0 };
    entry.income += inc.amount;
    dailyMap.set(inc.date, entry);
  }

  return c.json({
    view,
    start,
    end,
    summary: {
      totalExpense,
      bySource,
      salaryIncome,
      extraIncome,
      totalIncome: salaryIncome + extraIncome,
      net: salaryIncome + extraIncome - totalExpense,
      transferMoveTotal,
      transferDirectTotal,
    },
    dailyTotals: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    expenses,
    incomes,
    transfers,
    settlements,
    adjustments,
  });
});

// Expenses CRUD
app.post('/api/expenses', async (c) => {
  const body = await c.req.json();
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const amount = Math.round(Number(body.amount));
  const source = body.source;
  const date = typeof body.date === 'string' && DATE_RE.test(body.date) ? body.date : getTodayJST();
  const memo = typeof body.memo === 'string' && body.memo.trim() ? body.memo.trim() : null;

  if (!name) return c.json({ error: '項目名を入力してください' }, 400);
  if (!Number.isFinite(amount) || amount <= 0) {
    return c.json({ error: '金額は1円以上で入力してください' }, 400);
  }
  if (!isValidExpenseSource(source)) {
    return c.json({ error: '財源が不正です' }, 400);
  }

  let dueDate: string | null = null;
  if (isCardSource(source)) {
    if (typeof body.dueDate === 'string' && DATE_RE.test(body.dueDate)) {
      dueDate = body.dueDate;
    } else {
      const settings = await getSettings();
      dueDate = calculateCardDueDate(source, date, settings.cardSchedules);
    }
  }

  const { rows } = await pool.query(
    `INSERT INTO expenses (name, amount, source, date, due_date, memo)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, name, amount, source, date, due_date, memo, created_at`,
    [name, amount, source, date, dueDate, memo]
  );

  // Remember last used expense source for fast next input
  await pool.query(
    `UPDATE app_settings SET default_expense_source = $1, updated_at = NOW() WHERE id = 1`,
    [source]
  );

  await runAutoSettlements();

  return c.json({ expense: rows[0] }, 201);
});

app.patch('/api/expenses/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);

  const body = await c.req.json();
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const amount = Math.round(Number(body.amount));
  const source = body.source;
  const date = typeof body.date === 'string' && DATE_RE.test(body.date) ? body.date : getTodayJST();
  const memo = typeof body.memo === 'string' && body.memo.trim() ? body.memo.trim() : null;

  if (!name) return c.json({ error: '項目名を入力してください' }, 400);
  if (!Number.isFinite(amount) || amount <= 0) {
    return c.json({ error: '金額は1円以上で入力してください' }, 400);
  }
  if (!isValidExpenseSource(source)) {
    return c.json({ error: '財源が不正です' }, 400);
  }

  let dueDate: string | null = null;
  if (isCardSource(source)) {
    if (typeof body.dueDate === 'string' && DATE_RE.test(body.dueDate)) {
      dueDate = body.dueDate;
    } else {
      const settings = await getSettings();
      dueDate = calculateCardDueDate(source, date, settings.cardSchedules);
    }
  }

  const { rows } = await pool.query(
    `UPDATE expenses
     SET name = $1, amount = $2, source = $3, date = $4, due_date = $5, memo = $6
     WHERE id = $7
     RETURNING id, name, amount, source, date, due_date, memo, created_at`,
    [name, amount, source, date, dueDate, memo, id]
  );
  if (rows.length === 0) return c.json({ error: 'Not found' }, 404);

  await runAutoSettlements();
  return c.json({ expense: rows[0] });
});

app.delete('/api/expenses/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);
  const { rowCount } = await pool.query('DELETE FROM expenses WHERE id = $1', [id]);
  if (!rowCount) return c.json({ error: 'Not found' }, 404);
  return c.json({ deleted: true });
});

// Incomes CRUD (salary / extra -> both add to unified cash pool)
app.post('/api/incomes', async (c) => {
  const body = await c.req.json();
  const category = body.category;
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const amount = Math.round(Number(body.amount));
  const date = typeof body.date === 'string' && DATE_RE.test(body.date) ? body.date : getTodayJST();
  const memo = typeof body.memo === 'string' && body.memo.trim() ? body.memo.trim() : null;

  if (!isValidIncomeCategory(category)) {
    return c.json({ error: '収入枠は給料または臨時収入を選択してください' }, 400);
  }
  if (!name) return c.json({ error: '名前を入力してください' }, 400);
  if (!Number.isFinite(amount) || amount <= 0) {
    return c.json({ error: '金額は1円以上で入力してください' }, 400);
  }

  const { rows } = await pool.query(
    `INSERT INTO incomes (category, name, amount, date, memo)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, category, name, amount, date, planned_salary_id, memo, created_at`,
    [category, name, amount, date, memo]
  );

  return c.json({ income: mapIncome(rows[0]) }, 201);
});

app.patch('/api/incomes/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);

  const body = await c.req.json();
  const category = body.category;
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const amount = Math.round(Number(body.amount));
  const date = typeof body.date === 'string' && DATE_RE.test(body.date) ? body.date : getTodayJST();
  const memo = typeof body.memo === 'string' && body.memo.trim() ? body.memo.trim() : null;

  if (!isValidIncomeCategory(category)) return c.json({ error: '収入枠が不正です' }, 400);
  if (!name) return c.json({ error: '名前を入力してください' }, 400);
  if (!Number.isFinite(amount) || amount <= 0) {
    return c.json({ error: '金額は1円以上で入力してください' }, 400);
  }

  const { rows } = await pool.query(
    `UPDATE incomes
     SET category = $1, name = $2, amount = $3, date = $4, memo = $5
     WHERE id = $6
     RETURNING id, category, name, amount, date, planned_salary_id, memo, created_at`,
    [category, name, amount, date, memo, id]
  );
  if (rows.length === 0) return c.json({ error: 'Not found' }, 404);
  return c.json({ income: mapIncome(rows[0]) });
});

app.delete('/api/incomes/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // If linked to a confirmed planned salary, revert planned salary back to 'planned'
    await client.query(
      `UPDATE planned_salaries
       SET status = 'planned', confirmed_income_id = NULL
       WHERE confirmed_income_id = $1`,
      [id]
    );
    const { rowCount } = await client.query('DELETE FROM incomes WHERE id = $1', [id]);
    await client.query('COMMIT');
    if (!rowCount) return c.json({ error: 'Not found' }, 404);
    return c.json({ deleted: true });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

// Planned salaries (monthly, multiple, label + hourlyRate * hours + extraAllowance)
app.get('/api/planned-salaries', async (c) => {
  const ym = c.req.query('yearMonth');
  if (ym && YM_RE.test(ym)) {
    const { rows } = await pool.query(
      `SELECT ps.id, ps.year_month, ps.label, ps.hourly_rate, ps.hours, ps.extra_allowance,
              ps.status, ps.confirmed_income_id, ps.created_at,
              i.amount AS confirmed_amount, i.date AS confirmed_date
       FROM planned_salaries ps
       LEFT JOIN incomes i ON i.id = ps.confirmed_income_id
       WHERE ps.year_month = $1
       ORDER BY ps.status ASC, ps.id ASC`,
      [ym]
    );
    return c.json({ plannedSalaries: rows.map(mapPlannedSalary) });
  }
  const { rows } = await pool.query(
    `SELECT ps.id, ps.year_month, ps.label, ps.hourly_rate, ps.hours, ps.extra_allowance,
            ps.status, ps.confirmed_income_id, ps.created_at,
            i.amount AS confirmed_amount, i.date AS confirmed_date
     FROM planned_salaries ps
     LEFT JOIN incomes i ON i.id = ps.confirmed_income_id
     ORDER BY ps.year_month DESC, ps.status ASC, ps.id ASC`
  );
  return c.json({ plannedSalaries: rows.map(mapPlannedSalary) });
});

app.post('/api/planned-salaries', async (c) => {
  const body = await c.req.json();
  const yearMonth =
    typeof body.yearMonth === 'string' && YM_RE.test(body.yearMonth)
      ? body.yearMonth
      : getTodayJST().slice(0, 7);
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  const hourlyRate = Math.round(Number(body.hourlyRate));
  const hours = Number(body.hours);
  const extraAllowance = Math.round(Number(body.extraAllowance ?? 0));

  if (!label) return c.json({ error: 'ラベルを入力してください' }, 400);
  if (!Number.isFinite(hourlyRate) || hourlyRate < 0) {
    return c.json({ error: '時給は0円以上で入力してください' }, 400);
  }
  if (!Number.isFinite(hours) || hours < 0) {
    return c.json({ error: '時間は0以上で入力してください' }, 400);
  }

  const { rows } = await pool.query(
    `INSERT INTO planned_salaries (year_month, label, hourly_rate, hours, extra_allowance)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, year_month, label, hourly_rate, hours, extra_allowance, status, confirmed_income_id, created_at`,
    [yearMonth, label, hourlyRate, hours, Number.isFinite(extraAllowance) ? extraAllowance : 0]
  );

  return c.json({ plannedSalary: mapPlannedSalary(rows[0]) }, 201);
});

app.patch('/api/planned-salaries/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);

  const body = await c.req.json();
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  const hourlyRate = Math.round(Number(body.hourlyRate));
  const hours = Number(body.hours);
  const extraAllowance = Math.round(Number(body.extraAllowance ?? 0));
  const yearMonth = typeof body.yearMonth === 'string' && YM_RE.test(body.yearMonth) ? body.yearMonth : null;

  if (!label) return c.json({ error: 'ラベルを入力してください' }, 400);
  if (!Number.isFinite(hourlyRate) || hourlyRate < 0) return c.json({ error: '時給が不正です' }, 400);
  if (!Number.isFinite(hours) || hours < 0) return c.json({ error: '時間が不正です' }, 400);

  const { rows } = await pool.query(
    `UPDATE planned_salaries
     SET label = $1,
         hourly_rate = $2,
         hours = $3,
         extra_allowance = $4,
         year_month = COALESCE($5, year_month)
     WHERE id = $6
     RETURNING id, year_month, label, hourly_rate, hours, extra_allowance, status, confirmed_income_id, created_at`,
    [label, hourlyRate, hours, Number.isFinite(extraAllowance) ? extraAllowance : 0, yearMonth, id]
  );
  if (rows.length === 0) return c.json({ error: 'Not found' }, 404);
  return c.json({ plannedSalary: mapPlannedSalary(rows[0]) });
});

app.delete('/api/planned-salaries/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);
  const { rowCount } = await pool.query('DELETE FROM planned_salaries WHERE id = $1', [id]);
  if (!rowCount) return c.json({ error: 'Not found' }, 404);
  return c.json({ deleted: true });
});

// Confirm a planned salary -> creates an actual 'salary' income into the unified cash pool
app.post('/api/planned-salaries/:id/confirm', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);

  const body = await c.req.json().catch(() => ({}));
  const date =
    typeof body.date === 'string' && DATE_RE.test(body.date) ? body.date : getTodayJST();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT id, year_month, label, hourly_rate, hours, extra_allowance, status, confirmed_income_id, created_at
       FROM planned_salaries
       WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return c.json({ error: 'Not found' }, 404);
    }

    const ps = mapPlannedSalary(rows[0]);
    if (ps.status === 'confirmed') {
      await client.query('ROLLBACK');
      return c.json({ error: 'すでに確定済みです' }, 400);
    }

    const actualAmount =
      body.actualAmount !== undefined
        ? Math.round(Number(body.actualAmount))
        : ps.estimatedAmount;
    if (!Number.isFinite(actualAmount) || actualAmount <= 0) {
      await client.query('ROLLBACK');
      return c.json({ error: '確定金額は1円以上で入力してください' }, 400);
    }

    const incomeName =
      typeof body.name === 'string' && body.name.trim() ? body.name.trim() : ps.label;
    const [ymY, ymM] = ps.yearMonth.split('-').map(Number);
    const incomeMemo =
      typeof body.memo === 'string' && body.memo.trim()
        ? body.memo.trim()
        : `${ymY}年${ymM}月（¥${ps.hourlyRate.toLocaleString()}×${ps.hours}h）`;

    const incRes = await client.query(
      `INSERT INTO incomes (category, name, amount, date, planned_salary_id, memo)
       VALUES ('salary', $1, $2, $3, $4, $5)
       RETURNING id, category, name, amount, date, planned_salary_id, memo, created_at`,
      [incomeName, actualAmount, date, ps.id, incomeMemo]
    );

    const income = mapIncome(incRes.rows[0]);

    await client.query(
      `UPDATE planned_salaries SET status = 'confirmed', confirmed_income_id = $1 WHERE id = $2`,
      [income.id, ps.id]
    );

    await client.query('COMMIT');
    return c.json({ income, confirmed: true }, 201);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

// Copy planned salary templates (labels & hourly rates) from previous month
app.post('/api/planned-salaries/copy-prev', async (c) => {
  const body = await c.req.json();
  const targetYm = typeof body.yearMonth === 'string' && YM_RE.test(body.yearMonth) ? body.yearMonth : '';
  if (!targetYm) return c.json({ error: '年月が不正です' }, 400);

  const [y, m] = targetYm.split('-').map(Number);
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  const prevYm = `${String(prevY).padStart(4, '0')}-${String(prevM).padStart(2, '0')}`;
  const keepHours = Boolean(body.keepHours);

  const { rows: prevRows } = await pool.query(
    `SELECT label, hourly_rate, hours, extra_allowance
     FROM planned_salaries
     WHERE year_month = $1
     ORDER BY id ASC`,
    [prevYm]
  );

  if (prevRows.length === 0) {
    return c.json({ error: `${prevYm} にコピー元の給料見込がありません` }, 404);
  }

  const created = [];
  for (const r of prevRows) {
    const ins = await pool.query(
      `INSERT INTO planned_salaries (year_month, label, hourly_rate, hours, extra_allowance)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, year_month, label, hourly_rate, hours, extra_allowance, status, confirmed_income_id, created_at`,
      [targetYm, r.label, r.hourly_rate, keepHours ? r.hours : 0, keepHours ? r.extra_allowance : 0]
    );
    created.push(mapPlannedSalary(ins.rows[0]));
  }

  return c.json({ copied: created }, 201);
});

// Card Settlements (manual full / manual partial / list / undo)
app.get('/api/settlements', async (c) => {
  const { rows } = await pool.query(
    `SELECT id, card_source, amount, settlement_date, mode, note, created_at
     FROM card_settlements
     ORDER BY settlement_date DESC, id DESC
     LIMIT 100`
  );
  return c.json({ settlements: rows.map(mapSettlement) });
});

app.post('/api/settlements', async (c) => {
  const body = await c.req.json();
  const cardSource = body.cardSource;
  if (!isValidCardSource(cardSource)) {
    return c.json({ error: 'カード種別が不正です' }, 400);
  }

  const allocated = await getAllAllocatedExpenses();
  const currentHold = allocated.totalUnsettledByCard[cardSource];

  if (currentHold <= 0) {
    return c.json({ error: 'このカードの未引落残高はありません' }, 400);
  }

  const requestedAmount =
    body.amount !== undefined && body.amount !== null && body.amount !== ''
      ? Math.round(Number(body.amount))
      : currentHold;

  if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
    return c.json({ error: '精算金額は1円以上で入力してください' }, 400);
  }
  if (requestedAmount > currentHold) {
    return c.json(
      { error: `未引落残高（¥${currentHold.toLocaleString()}）を超える金額は精算できません` },
      400
    );
  }

  const settlementDate =
    typeof body.settlementDate === 'string' && DATE_RE.test(body.settlementDate)
      ? body.settlementDate
      : getTodayJST();
  const mode = requestedAmount === currentHold ? 'manual_full' : 'manual_partial';
  const note =
    typeof body.note === 'string' && body.note.trim()
      ? body.note.trim()
      : mode === 'manual_full'
        ? '手動全額精算'
        : '手動金額指定精算';

  const { rows } = await pool.query(
    `INSERT INTO card_settlements (card_source, amount, settlement_date, mode, note)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, card_source, amount, settlement_date, mode, note, created_at`,
    [cardSource, requestedAmount, settlementDate, mode, note]
  );

  return c.json({ settlement: mapSettlement(rows[0]) }, 201);
});

app.delete('/api/settlements/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);
  const { rowCount } = await pool.query('DELETE FROM card_settlements WHERE id = $1', [id]);
  if (!rowCount) return c.json({ error: 'Not found' }, 404);
  return c.json({ deleted: true });
});

// Wallet Transfers / Top-ups (PayPay・Suica 入金・チャージ)
app.get('/api/transfers', async (c) => {
  await runAutoSettlements();
  const allocated = await getAllAllocatedExpenses();
  return c.json({ transfers: allocated.transfers.slice(0, 100) });
});

app.post('/api/transfers', async (c) => {
  const body = await c.req.json();
  const targetWallet = body.targetWallet;
  const fundingSource = body.fundingSource;
  const amount = Math.round(Number(body.amount));
  const date = typeof body.date === 'string' && DATE_RE.test(body.date) ? body.date : getTodayJST();
  const memo = typeof body.memo === 'string' && body.memo.trim() ? body.memo.trim() : null;

  if (!isValidTargetWallet(targetWallet)) {
    return c.json({ error: '入金先は PayPay または Suica を選択してください' }, 400);
  }
  if (!isValidFundingSource(fundingSource)) {
    return c.json({ error: '入金元が不正です' }, 400);
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return c.json({ error: '金額は1円以上で入力してください' }, 400);
  }

  let dueDate: string | null = null;
  if (isCardSource(fundingSource)) {
    if (typeof body.dueDate === 'string' && DATE_RE.test(body.dueDate)) {
      dueDate = body.dueDate;
    } else {
      const settings = await getSettings();
      dueDate = calculateCardDueDate(fundingSource, date, settings.cardSchedules);
    }
  }

  const { rows } = await pool.query(
    `INSERT INTO wallet_transfers (target_wallet, funding_source, amount, date, due_date, memo)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [targetWallet, fundingSource, amount, date, dueDate, memo]
  );

  await runAutoSettlements();
  const allocated = await getAllAllocatedExpenses();
  const transfer = allocated.transfers.find((t) => t.id === rows[0].id);

  return c.json({ transfer }, 201);
});

app.patch('/api/transfers/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);

  const body = await c.req.json();
  const targetWallet = body.targetWallet;
  const fundingSource = body.fundingSource;
  const amount = Math.round(Number(body.amount));
  const date = typeof body.date === 'string' && DATE_RE.test(body.date) ? body.date : getTodayJST();
  const memo = typeof body.memo === 'string' && body.memo.trim() ? body.memo.trim() : null;

  if (!isValidTargetWallet(targetWallet)) {
    return c.json({ error: '入金先は PayPay または Suica を選択してください' }, 400);
  }
  if (!isValidFundingSource(fundingSource)) {
    return c.json({ error: '入金元が不正です' }, 400);
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return c.json({ error: '金額は1円以上で入力してください' }, 400);
  }

  let dueDate: string | null = null;
  if (isCardSource(fundingSource)) {
    if (typeof body.dueDate === 'string' && DATE_RE.test(body.dueDate)) {
      dueDate = body.dueDate;
    } else {
      const settings = await getSettings();
      dueDate = calculateCardDueDate(fundingSource, date, settings.cardSchedules);
    }
  }

  const { rows } = await pool.query(
    `UPDATE wallet_transfers
     SET target_wallet = $1, funding_source = $2, amount = $3, date = $4, due_date = $5, memo = $6
     WHERE id = $7
     RETURNING id`,
    [targetWallet, fundingSource, amount, date, dueDate, memo, id]
  );
  if (rows.length === 0) return c.json({ error: 'Not found' }, 404);

  await runAutoSettlements();
  const allocated = await getAllAllocatedExpenses();
  const transfer = allocated.transfers.find((t) => t.id === id);

  return c.json({ transfer });
});

app.delete('/api/transfers/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);
  const { rowCount } = await pool.query('DELETE FROM wallet_transfers WHERE id = $1', [id]);
  if (!rowCount) return c.json({ error: 'Not found' }, 404);
  return c.json({ deleted: true });
});

// Balance reconciliation (棚卸し・残高合わせ)
app.post('/api/reconcile', async (c) => {
  const body = await c.req.json();
  const wallet: WalletSource = isWalletSource(body.wallet) ? body.wallet : 'cash';
  const actualBalance = Math.round(Number(body.actualBalance));
  if (!Number.isFinite(actualBalance)) {
    return c.json({ error: '実際の残高を数値で入力してください' }, 400);
  }
  const date =
    typeof body.date === 'string' && DATE_RE.test(body.date) ? body.date : getTodayJST();
  const note =
    typeof body.note === 'string' && body.note.trim()
      ? body.note.trim()
      : `${WALLET_LABELS[wallet]} 残高合わせ`;

  await runAutoSettlements();
  const balances = await computeCurrentWalletBalances();
  const expectedBalance =
    wallet === 'cash'
      ? balances.cashPool
      : wallet === 'paypay'
        ? balances.paypayBalance
        : balances.suicaBalance;
  const delta = actualBalance - expectedBalance;

  if (delta === 0) {
    return c.json({ message: '残高はすでに一致しています', delta: 0, adjustment: null });
  }

  const { rows } = await pool.query(
    `INSERT INTO balance_adjustments (wallet, date, expected_balance, actual_balance, delta, note)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, wallet, date, expected_balance, actual_balance, delta, note, created_at`,
    [wallet, date, expectedBalance, actualBalance, delta, note]
  );

  return c.json({ adjustment: mapAdjustment(rows[0]), delta }, 201);
});

app.get('/api/adjustments', async (c) => {
  const { rows } = await pool.query(
    `SELECT id, wallet, date, expected_balance, actual_balance, delta, note, created_at
     FROM balance_adjustments
     ORDER BY date DESC, id DESC
     LIMIT 50`
  );
  return c.json({ adjustments: rows.map(mapAdjustment) });
});

app.delete('/api/adjustments/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);
  const { rowCount } = await pool.query('DELETE FROM balance_adjustments WHERE id = $1', [id]);
  if (!rowCount) return c.json({ error: 'Not found' }, 404);
  return c.json({ deleted: true });
});

// Settings
app.get('/api/settings', async (c) => {
  const settings = await getSettings();
  return c.json({ settings });
});

app.patch('/api/settings', async (c) => {
  const body = await c.req.json();
  const current = await getSettings();

  const initialCashPool =
    body.initialCashPool !== undefined ? Math.round(Number(body.initialCashPool)) : current.initialCashPool;
  const initialPaypayBalance =
    body.initialPaypayBalance !== undefined
      ? Math.round(Number(body.initialPaypayBalance))
      : current.initialPaypayBalance;
  const initialSuicaBalance =
    body.initialSuicaBalance !== undefined
      ? Math.round(Number(body.initialSuicaBalance))
      : current.initialSuicaBalance;
  const safetyBuffer =
    body.safetyBuffer !== undefined ? Math.max(0, Math.round(Number(body.safetyBuffer))) : current.safetyBuffer;
  const autoSettleCards =
    body.autoSettleCards !== undefined ? Boolean(body.autoSettleCards) : current.autoSettleCards;
  const defaultExpenseSource = isValidExpenseSource(body.defaultExpenseSource)
    ? body.defaultExpenseSource
    : current.defaultExpenseSource;

  const cardSchedules: CardSchedules = {
    smbc: { ...current.cardSchedules.smbc },
    jcb: { ...current.cardSchedules.jcb },
    view: { ...current.cardSchedules.view },
  };
  if (body.cardSchedules && typeof body.cardSchedules === 'object') {
    const rawSchedules = body.cardSchedules as Record<string, unknown>;
    for (const card of CARD_SOURCES) {
      const entry = rawSchedules[card];
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      if (e.closingDay !== undefined) {
        const closingDay = Number(e.closingDay);
        if (!Number.isInteger(closingDay) || closingDay < 1 || closingDay > 31) {
          return c.json({ error: 'カードの締め日・支払日は1〜31日で指定してください' }, 400);
        }
        cardSchedules[card].closingDay = closingDay;
      }
      if (e.paymentDay !== undefined) {
        const paymentDay = Number(e.paymentDay);
        if (!Number.isInteger(paymentDay) || paymentDay < 1 || paymentDay > 31) {
          return c.json({ error: 'カードの締め日・支払日は1〜31日で指定してください' }, 400);
        }
        cardSchedules[card].paymentDay = paymentDay;
      }
    }
  }

  if (
    !Number.isFinite(initialCashPool) ||
    !Number.isFinite(initialPaypayBalance) ||
    !Number.isFinite(initialSuicaBalance) ||
    !Number.isFinite(safetyBuffer)
  ) {
    return c.json({ error: '金額設定が不正です' }, 400);
  }

  await pool.query(
    `UPDATE app_settings
     SET initial_cash_pool = $1,
         initial_paypay_balance = $2,
         initial_suica_balance = $3,
         safety_buffer = $4,
         auto_settle_cards = $5,
         default_expense_source = $6,
         card_schedules = $7::jsonb,
         updated_at = NOW()
     WHERE id = 1`,
    [
      initialCashPool,
      initialPaypayBalance,
      initialSuicaBalance,
      safetyBuffer,
      autoSettleCards,
      defaultExpenseSource,
      JSON.stringify(cardSchedules),
    ]
  );

  const settings = await getSettings();
  return c.json({ settings });
});

// Quick presets
app.get('/api/presets', async (c) => {
  const { rows } = await pool.query(
    `SELECT id, kind, name, amount, source, sort_order
     FROM quick_presets
     ORDER BY sort_order ASC, id ASC`
  );
  return c.json({
    presets: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      amount: r.amount !== null ? Number(r.amount) : null,
      source: r.source,
      sortOrder: Number(r.sort_order),
    })),
  });
});

app.post('/api/presets', async (c) => {
  const body = await c.req.json();
  const kind = body.kind === 'income' ? 'income' : 'expense';
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const amount =
    body.amount !== undefined && body.amount !== null && body.amount !== ''
      ? Math.round(Number(body.amount))
      : null;
  const source = typeof body.source === 'string' ? body.source : kind === 'expense' ? 'smbc' : 'salary';

  if (!name) return c.json({ error: 'プリセット名を入力してください' }, 400);
  if (amount !== null && (!Number.isFinite(amount) || amount <= 0)) {
    return c.json({ error: '金額が不正です' }, 400);
  }

  const { rows } = await pool.query(
    `INSERT INTO quick_presets (kind, name, amount, source)
     VALUES ($1, $2, $3, $4)
     RETURNING id, kind, name, amount, source, sort_order`,
    [kind, name, amount, source]
  );

  const r = rows[0];
  return c.json(
    {
      preset: {
        id: r.id,
        kind: r.kind,
        name: r.name,
        amount: r.amount !== null ? Number(r.amount) : null,
        source: r.source,
        sortOrder: Number(r.sort_order),
      },
    },
    201
  );
});

app.delete('/api/presets/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);
  await pool.query('DELETE FROM quick_presets WHERE id = $1', [id]);
  return c.json({ deleted: true });
});

// Subscriptions (月額 / 年額 + 一括登録)
app.get('/api/subscriptions', async (c) => {
  const today = getTodayJST();
  await runAutoSubscriptions(today);
  await runAutoSettlements(today);
  const subscriptions = await listSubscriptions(today);
  return c.json({
    today,
    currentYearMonth: today.slice(0, 7),
    subscriptions,
  });
});

app.post('/api/subscriptions/bulk', async (c) => {
  const body = await c.req.json();
  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) {
    return c.json({ error: '1件以上のサブスクを入力してください' }, 400);
  }

  const today = getTodayJST();
  const currentYearMonth = today.slice(0, 7);
  const [cy, cm] = currentYearMonth.split('-').map(Number);
  const nextYearMonth = `${String(cm === 12 ? cy + 1 : cy).padStart(4, '0')}-${String(
    cm === 12 ? 1 : cm + 1
  ).padStart(2, '0')}`;
  const applyCurrentMonth = body.applyCurrentMonth !== false;
  const startYearMonth = applyCurrentMonth ? currentYearMonth : nextYearMonth;

  const validated: Array<{
    name: string;
    amount: number;
    cycle: 'monthly' | 'yearly';
    billingMonth: number | null;
    billingDay: number | null;
    source: ExpenseSource;
    memo: string | null;
  }> = [];

  for (let idx = 0; idx < rawItems.length; idx++) {
    const item = rawItems[idx];
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const amount = Math.round(Number(item.amount));
    const cycle = item.cycle === 'yearly' ? 'yearly' : 'monthly';
    const source = item.source;
    const memo = typeof item.memo === 'string' && item.memo.trim() ? item.memo.trim() : null;

    if (!name) {
      return c.json({ error: `${idx + 1}行目: サービス名を入力してください` }, 400);
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return c.json({ error: `${idx + 1}行目（${name}）: 金額は1円以上で入力してください` }, 400);
    }
    if (!isValidExpenseSource(source)) {
      return c.json({ error: `${idx + 1}行目（${name}）: 財源が不正です` }, 400);
    }

    let billingMonth: number | null = null;
    if (cycle === 'yearly') {
      const bm = Math.round(Number(item.billingMonth));
      if (!Number.isInteger(bm) || bm < 1 || bm > 12) {
        return c.json(
          { error: `${idx + 1}行目（${name}）: 年ごとの場合は請求月（1〜12月）を指定してください` },
          400
        );
      }
      billingMonth = bm;
    }

    let billingDay: number | null = null;
    if (!isCardSource(source)) {
      const bd =
        item.billingDay !== undefined && item.billingDay !== null && item.billingDay !== ''
          ? Math.round(Number(item.billingDay))
          : 1;
      if (!Number.isInteger(bd) || bd < 1 || bd > 31) {
        return c.json(
          { error: `${idx + 1}行目（${name}）: 引き落とし日は1〜31日で指定してください` },
          400
        );
      }
      billingDay = bd;
    }

    validated.push({ name, amount, cycle, billingMonth, billingDay, source, memo });
  }

  const client = await pool.connect();
  const insertedIds: number[] = [];
  try {
    await client.query('BEGIN');
    for (const item of validated) {
      const { rows } = await client.query<{ id: number }>(
        `INSERT INTO subscriptions (name, amount, cycle, billing_month, billing_day, source, active, start_year_month, memo)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8)
         RETURNING id`,
        [
          item.name,
          item.amount,
          item.cycle,
          item.billingMonth,
          item.billingDay,
          item.source,
          startYearMonth,
          item.memo,
        ]
      );
      insertedIds.push(rows[0].id);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const postedCount = await runAutoSubscriptions(today);
  await runAutoSettlements(today);
  const subscriptions = await listSubscriptions(today);

  return c.json(
    {
      createdCount: insertedIds.length,
      postedCount,
      subscriptions,
    },
    201
  );
});

app.patch('/api/subscriptions/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);

  const body = await c.req.json();
  const existingRes = await pool.query(
    `SELECT id, name, amount, cycle, billing_month, billing_day, source, active, start_year_month, memo
     FROM subscriptions WHERE id = $1`,
    [id]
  );
  if (existingRes.rows.length === 0) return c.json({ error: 'Not found' }, 404);
  const cur = existingRes.rows[0];

  const name = typeof body.name === 'string' ? body.name.trim() : cur.name;
  const amount = body.amount !== undefined ? Math.round(Number(body.amount)) : Number(cur.amount);
  const cycle: 'monthly' | 'yearly' =
    body.cycle === 'yearly' ? 'yearly' : body.cycle === 'monthly' ? 'monthly' : cur.cycle;
  const source: ExpenseSource = isValidExpenseSource(body.source) ? body.source : cur.source;
  const active = body.active !== undefined ? Boolean(body.active) : Boolean(cur.active);
  const memo =
    body.memo !== undefined
      ? typeof body.memo === 'string' && body.memo.trim()
        ? body.memo.trim()
        : null
      : cur.memo;

  let billingMonth: number | null = null;
  if (cycle === 'yearly') {
    const bm =
      body.billingMonth !== undefined ? Math.round(Number(body.billingMonth)) : Number(cur.billing_month);
    if (!Number.isInteger(bm) || bm < 1 || bm > 12) {
      return c.json({ error: '年ごとの場合は請求月（1〜12月）を指定してください' }, 400);
    }
    billingMonth = bm;
  }

  let billingDay: number | null = null;
  if (!isCardSource(source)) {
    const rawBd =
      body.billingDay !== undefined && body.billingDay !== null && body.billingDay !== ''
        ? Math.round(Number(body.billingDay))
        : cur.billing_day !== null
          ? Number(cur.billing_day)
          : 1;
    if (!Number.isInteger(rawBd) || rawBd < 1 || rawBd > 31) {
      return c.json({ error: '引き落とし日は1〜31日で指定してください' }, 400);
    }
    billingDay = rawBd;
  }

  if (!name) return c.json({ error: 'サービス名を入力してください' }, 400);
  if (!Number.isFinite(amount) || amount <= 0) {
    return c.json({ error: '金額は1円以上で入力してください' }, 400);
  }

  const today = getTodayJST();
  const currentYearMonth = today.slice(0, 7);
  // When resuming a paused subscription, advance start_year_month so paused months are not backfilled
  const startYearMonth =
    !cur.active && active && cur.start_year_month < currentYearMonth
      ? currentYearMonth
      : cur.start_year_month;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE subscriptions
       SET name = $1, amount = $2, cycle = $3, billing_month = $4, billing_day = $5,
           source = $6, active = $7, start_year_month = $8, memo = $9
       WHERE id = $10`,
      [name, amount, cycle, billingMonth, billingDay, source, active, startYearMonth, memo, id]
    );

    // Only update current month's already-posted expense when explicitly requested
    // Default (false) preserves all existing history and applies changes from the next billing cycle
    if (body.syncCurrentMonth === true) {
      const runRes = await client.query<{ expense_id: number | null }>(
        `SELECT expense_id FROM subscription_runs
         WHERE subscription_id = $1 AND billing_year_month = $2`,
        [id, currentYearMonth]
      );
      const expenseId = runRes.rows[0]?.expense_id;
      if (expenseId) {
        const memoText = memo
          ? `サブスク (${cycle === 'yearly' ? '年額' : '月額'}) / ${memo}`
          : `サブスク (${cycle === 'yearly' ? '年額' : '月額'})`;

        if (!isCardSource(source)) {
          const debitDate = getSubscriptionCashDebitDate(billingDay, currentYearMonth);
          if (debitDate > today) {
            // New cash debit date is still in the future: remove already-posted expense so it auto-deducts on debitDate
            await client.query('DELETE FROM expenses WHERE id = $1', [expenseId]);
            await client.query(
              `DELETE FROM subscription_runs WHERE subscription_id = $1 AND billing_year_month = $2`,
              [id, currentYearMonth]
            );
          } else {
            await client.query(
              `UPDATE expenses
               SET name = $1, amount = $2, source = $3, date = $4, due_date = NULL, memo = $5
               WHERE id = $6`,
              [name, amount, source, debitDate, memoText, expenseId]
            );
          }
        } else {
          const settings = await getSettings(client);
          const dueDate = getSubscriptionCardDueDate(
            source,
            currentYearMonth,
            settings.cardSchedules
          );
          await client.query(
            `UPDATE expenses
             SET name = $1, amount = $2, source = $3, date = $4, due_date = $5, memo = $6
             WHERE id = $7`,
            [name, amount, source, `${currentYearMonth}-01`, dueDate, memoText, expenseId]
          );
        }
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  if (active) {
    await runAutoSubscriptions(today);
  }
  await runAutoSettlements(today);
  const subscriptions = await listSubscriptions(today);
  return c.json({ subscriptions });
});

app.delete('/api/subscriptions/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid ID' }, 400);
  const deleteThisMonthExpense = c.req.query('deleteCurrentMonthExpense') === 'true';
  const currentYearMonth = getTodayJST().slice(0, 7);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (deleteThisMonthExpense) {
      const runRes = await client.query<{ expense_id: number | null }>(
        `SELECT expense_id FROM subscription_runs
         WHERE subscription_id = $1 AND billing_year_month = $2`,
        [id, currentYearMonth]
      );
      const expenseId = runRes.rows[0]?.expense_id;
      if (expenseId) {
        await client.query('DELETE FROM expenses WHERE id = $1', [expenseId]);
      }
    }
    const { rowCount } = await client.query('DELETE FROM subscriptions WHERE id = $1', [id]);
    await client.query('COMMIT');
    if (!rowCount) return c.json({ error: 'Not found' }, 404);
    return c.json({ deleted: true });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

// Asset portfolio overview & daily snapshot history
app.get('/api/assets', async (c) => {
  await runAutoSubscriptions();
  await runAutoSettlements();
  const balances = await computeCurrentWalletBalances();
  const assets = await getAssetOverview(balances);
  return c.json(assets);
});

// Upsert daily asset snapshot (accepts nisa-daily-report JSON directly or normalized fields)
app.post('/api/assets/snapshot', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON payload' }, 400);
  }

  const dateRaw = String(body.date ?? body.report_date ?? getTodayJST()).trim();
  if (!DATE_RE.test(dateRaw)) {
    return c.json({ error: 'date must be YYYY-MM-DD' }, 400);
  }

  const allocation = (body.allocation && typeof body.allocation === 'object'
    ? body.allocation
    : {}) as Record<string, unknown>;
  const summary = (body.summary && typeof body.summary === 'object'
    ? body.summary
    : {}) as Record<string, unknown>;

  const mutualFund = Number(body.mutualFund ?? allocation.mutual_fund_jpy ?? 0);
  const jpStock = Number(body.jpStock ?? allocation.jp_stock_jpy ?? 0);
  const usStock = Number(body.usStock ?? allocation.us_stock_jpy ?? 0);
  const brokerageCash = Number(
    body.brokerageCash ?? allocation.cash_jpy ?? summary.cash_jpy ?? 0
  );

  if (
    !Number.isFinite(mutualFund) ||
    !Number.isFinite(jpStock) ||
    !Number.isFinite(usStock) ||
    !Number.isFinite(brokerageCash)
  ) {
    return c.json({ error: 'Invalid numeric asset values' }, 400);
  }

  const explicitCashPool =
    body.cashPool !== undefined && body.cashPool !== null ? Number(body.cashPool) : undefined;
  const dayPnlRaw = body.dayPnl ?? summary.day_pnl_jpy ?? null;
  const dayPnlPctRaw = body.dayPnlPct ?? summary.day_pnl_pct ?? null;
  const unrealizedPnlRaw = body.unrealizedPnl ?? summary.unrealized_pnl_jpy ?? null;
  const unrealizedPnlPctRaw = body.unrealizedPnlPct ?? summary.unrealized_pnl_pct ?? null;
  const sourceGeneratedAtRaw = body.sourceGeneratedAt ?? body.generated_at ?? null;

  const snapshot = await upsertDailyAssetSnapshot({
    date: dateRaw,
    cashPool:
      explicitCashPool !== undefined && Number.isFinite(explicitCashPool)
        ? explicitCashPool
        : undefined,
    brokerageCash,
    mutualFund,
    jpStock,
    usStock,
    dayPnl: dayPnlRaw !== null && Number.isFinite(Number(dayPnlRaw)) ? Number(dayPnlRaw) : null,
    dayPnlPct:
      dayPnlPctRaw !== null && Number.isFinite(Number(dayPnlPctRaw))
        ? Number(dayPnlPctRaw)
        : null,
    unrealizedPnl:
      unrealizedPnlRaw !== null && Number.isFinite(Number(unrealizedPnlRaw))
        ? Number(unrealizedPnlRaw)
        : null,
    unrealizedPnlPct:
      unrealizedPnlPctRaw !== null && Number.isFinite(Number(unrealizedPnlPctRaw))
        ? Number(unrealizedPnlPctRaw)
        : null,
    holdings: normalizeAssetHoldings(body.holdings ?? []),
    sourceGeneratedAt: sourceGeneratedAtRaw ? String(sourceGeneratedAtRaw) : null,
  });

  return c.json({ ok: true, snapshot });
});

// Data export (JSON / CSV)
app.get('/api/export', async (c) => {
  const format = c.req.query('format') ?? 'json';
  const [settings, allocated, incRes, psRes, adjRes, subscriptions, assetSnapRes] = await Promise.all([
    getSettings(),
    getAllAllocatedExpenses(),
    pool.query('SELECT id, category, name, amount, date, planned_salary_id, memo, created_at FROM incomes ORDER BY date DESC, id DESC'),
    pool.query('SELECT id, year_month, label, hourly_rate, hours, extra_allowance, status, confirmed_income_id, created_at FROM planned_salaries ORDER BY year_month DESC, id ASC'),
    pool.query('SELECT id, wallet, date, expected_balance, actual_balance, delta, note, created_at FROM balance_adjustments ORDER BY date DESC, id DESC'),
    listSubscriptions(),
    pool.query('SELECT * FROM daily_asset_snapshots ORDER BY date DESC'),
  ]);

  const incomes = incRes.rows.map(mapIncome);
  const plannedSalaries = psRes.rows.map(mapPlannedSalary);
  const adjustments = adjRes.rows.map(mapAdjustment);

  if (format === 'csv') {
    const lines = [
      ['type', 'date', 'name', 'amount', 'source_or_category', 'due_date', 'memo'].join(','),
    ];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    for (const e of allocated.expenses) {
      lines.push([esc('expense'), esc(e.date), esc(e.name), e.amount, esc(e.source), esc(e.dueDate ?? ''), esc(e.memo ?? '')].join(','));
    }
    for (const i of incomes) {
      lines.push([esc('income'), esc(i.date), esc(i.name), i.amount, esc(i.category), esc(''), esc(i.memo ?? '')].join(','));
    }
    for (const t of allocated.transfers) {
      const label =
        t.fundingSource === 'direct'
          ? `${WALLET_LABELS[t.targetWallet]} 直接加算`
          : `${FUNDING_SOURCE_LABELS[t.fundingSource]} → ${WALLET_LABELS[t.targetWallet]}`;
      lines.push([esc('transfer'), esc(t.date), esc(label), t.amount, esc(`${t.fundingSource}->${t.targetWallet}`), esc(t.dueDate ?? ''), esc(t.memo ?? '')].join(','));
    }
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="budget-book-${getTodayJST()}.csv"`);
    return c.body('\uFEFF' + lines.join('\n'));
  }

  c.header('Content-Type', 'application/json; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename="budget-book-${getTodayJST()}.json"`);
  return c.json({
    exportedAt: new Date().toISOString(),
    settings,
    expenses: allocated.expenses,
    incomes,
    transfers: allocated.transfers,
    plannedSalaries,
    settlements: allocated.settlements,
    adjustments,
    subscriptions,
    assetSnapshots: assetSnapRes.rows,
  });
});

// Unknown API routes return JSON 404
app.all('/api/*', (c) => c.json({ error: 'API endpoint not found' }, 404));

app.onError((err, c) => {
  console.error('[budget-book] Request error:', err);
  return c.json({ error: err.message || 'Internal Server Error' }, 500);
});

// Serve static SPA in production when dist/client exists
const clientDistDir = path.resolve(process.cwd(), 'dist/client');
if (fs.existsSync(clientDistDir)) {
  const indexHtmlPath = path.join(clientDistDir, 'index.html');
  const cachedIndexHtml = fs.existsSync(indexHtmlPath)
    ? fs.readFileSync(indexHtmlPath, 'utf-8')
    : null;

  app.use('/assets/*', async (c, next) => {
    await next();
    if (c.res.status === 200) {
      c.header('Cache-Control', 'public, max-age=31536000, immutable');
    }
  });
  app.use('/*', serveStatic({ root: './dist/client' }));
  app.get('*', (c) => {
    const html = cachedIndexHtml ?? fs.readFileSync(indexHtmlPath, 'utf-8');
    c.header('Cache-Control', 'no-cache');
    return c.html(html);
  });
}

const port = Number(process.env.PORT ?? 3003);
const hostname = process.env.HOST ?? '0.0.0.0';

async function main() {
  await initDb();
  console.log(`[budget-book] Database initialized`);
  serve(
    {
      fetch: app.fetch,
      port,
      hostname,
    },
    (info) => {
      console.log(`[budget-book] Listening on http://${info.address}:${info.port}`);
    }
  );
}

main().catch((err) => {
  console.error('[budget-book] Fatal startup error:', err);
  process.exit(1);
});
