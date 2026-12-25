import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

// Return DATE (OID 1082) as raw YYYY-MM-DD string (no timezone drift)
pg.types.setTypeParser(1082, (val: string) => val);
// Return BIGINT / INT8 (OID 20) as JS number
pg.types.setTypeParser(20, (val: string) => Number(val));
// Return NUMERIC (OID 1700) as JS number
pg.types.setTypeParser(1700, (val: string) => Number(val));

const connectionString =
  process.env.DATABASE_URL ??
  'postgres://budget:budget_book_local@127.0.0.1:5433/budget_book';

export const pool = new pg.Pool({
  connectionString,
  max: 10,
});

export async function initDb(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS app_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        initial_cash_pool BIGINT NOT NULL DEFAULT 0,
        initial_paypay_balance BIGINT NOT NULL DEFAULT 0,
        initial_suica_balance BIGINT NOT NULL DEFAULT 0,
        safety_buffer BIGINT NOT NULL DEFAULT 0,
        auto_settle_cards BOOLEAN NOT NULL DEFAULT TRUE,
        default_expense_source TEXT NOT NULL DEFAULT 'smbc'
          CHECK (default_expense_source IN ('cash', 'paypay', 'suica', 'smbc', 'jcb', 'view')),
        card_schedules JSONB,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE app_settings
        ADD COLUMN IF NOT EXISTS initial_paypay_balance BIGINT NOT NULL DEFAULT 0;
      ALTER TABLE app_settings
        ADD COLUMN IF NOT EXISTS initial_suica_balance BIGINT NOT NULL DEFAULT 0;
      ALTER TABLE app_settings
        ADD COLUMN IF NOT EXISTS card_schedules JSONB;
      ALTER TABLE app_settings
        DROP CONSTRAINT IF EXISTS app_settings_default_expense_source_check;
      ALTER TABLE app_settings
        ADD CONSTRAINT app_settings_default_expense_source_check
        CHECK (default_expense_source IN ('cash', 'paypay', 'suica', 'smbc', 'jcb', 'view'));

      INSERT INTO app_settings (id) VALUES (1)
      ON CONFLICT (id) DO NOTHING;

      CREATE TABLE IF NOT EXISTS card_settlements (
        id SERIAL PRIMARY KEY,
        card_source TEXT NOT NULL CHECK (card_source IN ('smbc', 'jcb', 'view')),
        amount BIGINT NOT NULL CHECK (amount > 0),
        settlement_date DATE NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('auto', 'manual_full', 'manual_partial')),
        note TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_card_settlements_source_date
        ON card_settlements (card_source, settlement_date);

      CREATE TABLE IF NOT EXISTS expenses (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        amount BIGINT NOT NULL CHECK (amount > 0),
        source TEXT NOT NULL CHECK (source IN ('cash', 'paypay', 'suica', 'smbc', 'jcb', 'view')),
        date DATE NOT NULL,
        due_date DATE,
        memo TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE expenses
        DROP CONSTRAINT IF EXISTS expenses_source_check;
      ALTER TABLE expenses
        ADD CONSTRAINT expenses_source_check
        CHECK (source IN ('cash', 'paypay', 'suica', 'smbc', 'jcb', 'view'));

      CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses (date DESC);
      CREATE INDEX IF NOT EXISTS idx_expenses_source_due ON expenses (source, due_date);

      CREATE TABLE IF NOT EXISTS planned_salaries (
        id SERIAL PRIMARY KEY,
        year_month TEXT NOT NULL CHECK (year_month ~ '^\\d{4}-\\d{2}$'),
        label TEXT NOT NULL,
        hourly_rate INTEGER NOT NULL CHECK (hourly_rate >= 0),
        hours NUMERIC(6, 2) NOT NULL CHECK (hours >= 0),
        extra_allowance BIGINT NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'confirmed')),
        confirmed_income_id INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_planned_salaries_ym ON planned_salaries (year_month);

      CREATE TABLE IF NOT EXISTS incomes (
        id SERIAL PRIMARY KEY,
        category TEXT NOT NULL CHECK (category IN ('salary', 'extra')),
        name TEXT NOT NULL,
        amount BIGINT NOT NULL CHECK (amount > 0),
        date DATE NOT NULL,
        planned_salary_id INTEGER REFERENCES planned_salaries(id) ON DELETE SET NULL,
        memo TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_incomes_date ON incomes (date DESC);
      CREATE INDEX IF NOT EXISTS idx_incomes_category_date ON incomes (category, date);

      CREATE TABLE IF NOT EXISTS balance_adjustments (
        id SERIAL PRIMARY KEY,
        wallet TEXT NOT NULL DEFAULT 'cash' CHECK (wallet IN ('cash', 'paypay', 'suica')),
        date DATE NOT NULL,
        expected_balance BIGINT NOT NULL,
        actual_balance BIGINT NOT NULL,
        delta BIGINT NOT NULL,
        note TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE balance_adjustments
        ADD COLUMN IF NOT EXISTS wallet TEXT NOT NULL DEFAULT 'cash';
      ALTER TABLE balance_adjustments
        DROP CONSTRAINT IF EXISTS balance_adjustments_wallet_check;
      ALTER TABLE balance_adjustments
        ADD CONSTRAINT balance_adjustments_wallet_check
        CHECK (wallet IN ('cash', 'paypay', 'suica'));

      CREATE INDEX IF NOT EXISTS idx_balance_adjustments_date ON balance_adjustments (date DESC);

      CREATE TABLE IF NOT EXISTS wallet_transfers (
        id SERIAL PRIMARY KEY,
        target_wallet TEXT NOT NULL CHECK (target_wallet IN ('paypay', 'suica')),
        funding_source TEXT NOT NULL CHECK (funding_source IN ('cash', 'view', 'smbc', 'jcb', 'direct')),
        amount BIGINT NOT NULL CHECK (amount > 0),
        date DATE NOT NULL,
        due_date DATE,
        memo TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_wallet_transfers_date ON wallet_transfers (date DESC);
      CREATE INDEX IF NOT EXISTS idx_wallet_transfers_funding_due ON wallet_transfers (funding_source, due_date);

      CREATE TABLE IF NOT EXISTS quick_presets (
        id SERIAL PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
        name TEXT NOT NULL,
        amount BIGINT,
        source TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS subscriptions (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        amount BIGINT NOT NULL CHECK (amount > 0),
        cycle TEXT NOT NULL CHECK (cycle IN ('monthly', 'yearly')),
        billing_month INTEGER CHECK (billing_month IS NULL OR (billing_month >= 1 AND billing_month <= 12)),
        billing_day INTEGER CHECK (billing_day IS NULL OR (billing_day >= 1 AND billing_day <= 31)),
        source TEXT NOT NULL CHECK (source IN ('cash', 'paypay', 'suica', 'smbc', 'jcb', 'view')),
        active BOOLEAN NOT NULL DEFAULT TRUE,
        start_year_month TEXT NOT NULL CHECK (start_year_month ~ '^\\d{4}-\\d{2}$'),
        memo TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE subscriptions
        ADD COLUMN IF NOT EXISTS billing_day INTEGER
        CHECK (billing_day IS NULL OR (billing_day >= 1 AND billing_day <= 31));
      ALTER TABLE subscriptions
        DROP CONSTRAINT IF EXISTS subscriptions_source_check;
      ALTER TABLE subscriptions
        ADD CONSTRAINT subscriptions_source_check
        CHECK (source IN ('cash', 'paypay', 'suica', 'smbc', 'jcb', 'view'));

      CREATE TABLE IF NOT EXISTS subscription_runs (
        subscription_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
        billing_year_month TEXT NOT NULL CHECK (billing_year_month ~ '^\\d{4}-\\d{2}$'),
        expense_id INTEGER REFERENCES expenses(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (subscription_id, billing_year_month)
      );

      CREATE TABLE IF NOT EXISTS daily_asset_snapshots (
        date DATE PRIMARY KEY,
        cash_pool BIGINT NOT NULL DEFAULT 0,
        brokerage_cash BIGINT NOT NULL DEFAULT 0,
        mutual_fund BIGINT NOT NULL DEFAULT 0,
        jp_stock BIGINT NOT NULL DEFAULT 0,
        us_stock BIGINT NOT NULL DEFAULT 0,
        investment_total BIGINT NOT NULL DEFAULT 0,
        total_assets BIGINT NOT NULL DEFAULT 0,
        day_pnl BIGINT,
        day_pnl_pct NUMERIC(8, 2),
        unrealized_pnl BIGINT,
        unrealized_pnl_pct NUMERIC(8, 2),
        holdings_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        source_generated_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // Seed useful quick presets once if table is empty
    const { rows } = await client.query<{ cnt: number }>(
      'SELECT COUNT(*)::int AS cnt FROM quick_presets'
    );
    if (rows[0].cnt === 0) {
      await client.query(`
        INSERT INTO quick_presets (kind, name, amount, source, sort_order) VALUES
          ('expense', 'コンビニ', NULL, 'smbc', 1),
          ('expense', '昼食', NULL, 'smbc', 2),
          ('expense', 'スーパー', NULL, 'smbc', 3),
          ('expense', 'カフェ', NULL, 'smbc', 4),
          ('expense', '交通費・Suica', NULL, 'view', 5),
          ('expense', '外食・飲み会', NULL, 'jcb', 6),
          ('income', 'バイト給料', NULL, 'salary', 10),
          ('income', '臨時収入', NULL, 'extra', 11);
      `);
    }
  } finally {
    client.release();
  }
}
