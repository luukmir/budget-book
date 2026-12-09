export type ExpenseSource = 'cash' | 'smbc' | 'jcb' | 'view';
export type CardSource = 'smbc' | 'jcb' | 'view';
export type IncomeCategory = 'salary' | 'extra';
export type PlannedSalaryStatus = 'planned' | 'confirmed';
export type SettlementMode = 'auto' | 'manual_full' | 'manual_partial';
export type SubscriptionCycle = 'monthly' | 'yearly';

export interface Subscription {
  id: number;
  name: string;
  amount: number;
  cycle: SubscriptionCycle;
  billingMonth: number | null; // 1-12 for yearly, null for monthly
  billingDay: number | null; // 1-31 for cash subscriptions, null for cards
  source: ExpenseSource;
  active: boolean;
  startYearMonth: string; // YYYY-MM
  memo: string | null;
  createdAt: string;
  postedThisMonth: boolean;
  nextDueDate: string | null; // Preview of next debit/withdrawal date (cash or card)
}

export interface CardDefinition {
  id: CardSource;
  label: string;
  shortLabel: string;
  paymentDay: number;
  closingDay: number; // 31 means end of month
  color: string;
  badgeBg: string;
  badgeText: string;
}

export const CARD_DEFINITIONS: Record<CardSource, CardDefinition> = {
  smbc: {
    id: 'smbc',
    label: '三井住友カード',
    shortLabel: '三井住友カード',
    paymentDay: 26,
    closingDay: 31, // 月末締め・翌月26日払い
    color: '#10b981',
    badgeBg: 'rgba(16, 185, 129, 0.16)',
    badgeText: '#34d399',
  },
  jcb: {
    id: 'jcb',
    label: 'JCBカード',
    shortLabel: 'JCBカード',
    paymentDay: 10,
    closingDay: 15, // 15日締め・翌月10日払い
    color: '#3b82f6',
    badgeBg: 'rgba(59, 130, 246, 0.16)',
    badgeText: '#60a5fa',
  },
  view: {
    id: 'view',
    label: 'ビューカード',
    shortLabel: 'ビューカード',
    paymentDay: 4,
    closingDay: 5, // 5日締め・翌月4日払い
    color: '#a855f7',
    badgeBg: 'rgba(168, 85, 247, 0.16)',
    badgeText: '#c084fc',
  },
};

export const SOURCE_LABELS: Record<ExpenseSource, string> = {
  cash: '現金',
  smbc: '三井住友カード',
  jcb: 'JCBカード',
  view: 'ビューカード',
};

export const EXPENSE_SOURCES: ExpenseSource[] = ['cash', 'smbc', 'jcb', 'view'];
export const CARD_SOURCES: CardSource[] = ['smbc', 'jcb', 'view'];

export interface AppSettings {
  initialCashPool: number;
  safetyBuffer: number;
  autoSettleCards: boolean;
  defaultExpenseSource: ExpenseSource;
}

export interface Expense {
  id: number;
  name: string;
  amount: number;
  source: ExpenseSource;
  date: string; // YYYY-MM-DD
  dueDate: string | null; // YYYY-MM-DD for cards
  memo: string | null;
  createdAt: string;
  // Computed via FIFO settlement allocation
  settledAmount: number;
  isSettled: boolean;
}

export interface Income {
  id: number;
  category: IncomeCategory;
  name: string;
  amount: number;
  date: string; // YYYY-MM-DD
  plannedSalaryId: number | null;
  memo: string | null;
  createdAt: string;
}

export interface PlannedSalary {
  id: number;
  yearMonth: string; // YYYY-MM
  label: string;
  hourlyRate: number;
  hours: number;
  extraAllowance: number;
  estimatedAmount: number;
  status: PlannedSalaryStatus;
  confirmedIncomeId: number | null;
  confirmedAmount?: number | null;
  confirmedDate?: string | null;
  createdAt: string;
}

export interface CardSettlement {
  id: number;
  cardSource: CardSource;
  amount: number;
  settlementDate: string; // YYYY-MM-DD
  mode: SettlementMode;
  note: string | null;
  createdAt: string;
}

export interface BalanceAdjustment {
  id: number;
  date: string;
  expectedBalance: number;
  actualBalance: number;
  delta: number;
  note: string | null;
  createdAt: string;
}

export interface QuickPreset {
  id: number;
  kind: 'expense' | 'income';
  name: string;
  amount: number | null;
  source: string;
  sortOrder: number;
}

export interface CardHoldSummary {
  card: CardDefinition;
  unsettledTotal: number;
  nextPaymentDate: string; // YYYY-MM-DD (business-day adjusted)
  nextPaymentAmount: number; // Amount scheduled for nextPaymentDate
  laterPaymentAmount: number; // Amount scheduled for dates after nextPaymentDate
  upcomingSchedule: Array<{
    dueDate: string;
    amount: number;
  }>;
}

export interface CashDebitScheduleItem {
  subscriptionId: number;
  name: string;
  amount: number;
  debitDate: string; // YYYY-MM-DD
  billingDay: number;
  cycle: SubscriptionCycle;
}

export interface AnnualIncomeSummary {
  year: number;
  salaryTotal: number;
  extraTotal: number;
  combinedTotal: number;
  monthlyBreakdown: Array<{
    month: number; // 1-12
    salary: number;
    extra: number;
    expense: number;
  }>;
}

export type AssetHoldingType = 'mutual_fund' | 'jp_stock' | 'us_stock';

export interface AssetHolding {
  type: AssetHoldingType;
  name: string;
  code: string;
  account: string;
  valueJpy: number;
  dayPnlJpy: number;
  costJpy: number | null;
  unrealizedPnlJpy: number | null;
  unrealizedPnlPct: number | null;
  weightPct: number | null;
}

export interface AssetHistoryPoint {
  date: string; // YYYY-MM-DD
  cashPool: number;
  brokerageCash: number;
  mutualFund: number;
  jpStock: number;
  usStock: number;
  investmentTotal: number;
  totalAssets: number;
  dayPnl: number | null;
}

export interface AssetOverview {
  hasData: boolean;
  latestDate: string | null;
  sourceGeneratedAt: string | null;
  cashPool: number; // リアルタイム現金プール
  brokerageCash: number; // 証券口座内買付余力
  mutualFund: number; // 投資信託評価額
  jpStock: number; // 国内株評価額
  usStock: number; // 米国株評価額
  investmentTotal: number; // 投資評価額合計 (mutualFund + jpStock + usStock)
  nisaTotal: number; // 証券口座合計 (investmentTotal + brokerageCash)
  totalAssets: number; // 総資産 (cashPool + investmentTotal + brokerageCash)
  dayPnl: number | null;
  dayPnlPct: number | null;
  unrealizedPnl: number | null;
  unrealizedPnlPct: number | null;
  holdings: AssetHolding[];
  history: AssetHistoryPoint[];
}

export interface DashboardSummary {
  today: string; // YYYY-MM-DD (JST)
  currentYearMonth: string; // YYYY-MM
  settings: AppSettings;
  cashPool: number; // 現在の現金プール（実際の残高に一致）
  totalCardHold: number; // カード拘束金合計（各カードの次回支払い分のみ）
  totalCashDebitHold: number; // 今月の現金引き落とし予定（未実行の定額サブスク）合計
  totalDebitHold: number; // 引き落とし拘束金合計 = totalCardHold + totalCashDebitHold
  plannedSalaryThisMonth: number; // 今月の未確定予定給料合計
  plannedSalaryAll: number; // 全未確定予定給料合計
  immediateBuyingPower: number; // 手元買付余力 = cashPool - totalDebitHold
  buyingPower: number; // 買付余力（今月見込込み） = cashPool + plannedSalaryThisMonth - totalDebitHold - safetyBuffer
  buyingPowerRaw: number; // 安全枠控除前の買付余力
  remainingDaysInMonth: number; // 今日含む月末までの日数
  dailyAllowance: number; // 1日あたり使える目安
  weeklyAllowance: number; // 1週間あたり使える目安
  status: 'safe' | 'caution' | 'danger';
  statusMessage: string;
  nextTotalDebitWarning: boolean; // 直近の引き落とし額が現金プールを上回る警告
  thisMonthExpenseTotal: number;
  thisMonthIncomeTotal: number;
  todayExpenseTotal: number;
  thisWeekExpenseTotal: number;
  activeSubscriptionCount: number;
  subscriptionMonthlyEquivalent: number;
  unconfirmedOverdueSalaries: PlannedSalary[];
  cardSummaries: CardHoldSummary[];
  upcomingCashDebits: CashDebitScheduleItem[];
  assets: AssetOverview;
  annualIncome: AnnualIncomeSummary;
  recentNames: {
    expense: string[];
    income: string[];
  };
}
