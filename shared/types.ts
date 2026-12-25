export type WalletSource = 'cash' | 'paypay' | 'suica';
export type CardSource = 'smbc' | 'jcb' | 'view';
export type ExpenseSource = WalletSource | CardSource;
export type TransferTargetWallet = 'paypay' | 'suica';
export type TransferFundingSource = 'cash' | CardSource | 'direct';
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
  paypay: 'PayPay',
  suica: 'Suica',
  smbc: '三井住友カード',
  jcb: 'JCBカード',
  view: 'ビューカード',
};

export const WALLET_LABELS: Record<WalletSource, string> = {
  cash: '現金残高',
  paypay: 'PayPay',
  suica: 'Suica',
};

export const FUNDING_SOURCE_LABELS: Record<TransferFundingSource, string> = {
  cash: '現金残高',
  view: 'ビューカード',
  smbc: '三井住友カード',
  jcb: 'JCBカード',
  direct: '直接加算（移動なし）',
};

export const WALLET_SOURCES: WalletSource[] = ['cash', 'paypay', 'suica'];
export const EXPENSE_SOURCES: ExpenseSource[] = ['cash', 'paypay', 'suica', 'smbc', 'jcb', 'view'];
export const CARD_SOURCES: CardSource[] = ['smbc', 'jcb', 'view'];
export const TRANSFER_TARGET_WALLETS: TransferTargetWallet[] = ['paypay', 'suica'];
export const TRANSFER_FUNDING_SOURCES: TransferFundingSource[] = [
  'cash',
  'view',
  'smbc',
  'jcb',
  'direct',
];

export function isCardSource(source: string): source is CardSource {
  return source === 'smbc' || source === 'jcb' || source === 'view';
}

export function isWalletSource(source: string): source is WalletSource {
  return source === 'cash' || source === 'paypay' || source === 'suica';
}

export interface CardSchedule {
  closingDay: number; // 1-31 (31 means end of month / 月末)
  paymentDay: number; // 1-31 (31 means end of month / 月末)
}

export type CardSchedules = Record<CardSource, CardSchedule>;

export const DEFAULT_CARD_SCHEDULES: CardSchedules = {
  smbc: { closingDay: 31, paymentDay: 26 },
  jcb: { closingDay: 15, paymentDay: 10 },
  view: { closingDay: 5, paymentDay: 4 },
};

export interface AppSettings {
  initialCashPool: number;
  initialPaypayBalance: number;
  initialSuicaBalance: number;
  safetyBuffer: number;
  autoSettleCards: boolean;
  defaultExpenseSource: ExpenseSource;
  cardSchedules: CardSchedules;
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

export interface WalletTransfer {
  id: number;
  targetWallet: TransferTargetWallet;
  fundingSource: TransferFundingSource;
  amount: number;
  date: string; // YYYY-MM-DD
  dueDate: string | null; // YYYY-MM-DD when fundingSource is a card
  memo: string | null;
  createdAt: string;
  // Computed via FIFO settlement allocation (for card-funded charges)
  settledAmount: number;
  isSettled: boolean;
}

export interface BalanceAdjustment {
  id: number;
  wallet: WalletSource;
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
  source: WalletSource;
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
  cashPool: number; // リアルタイム現金残高（手元＋口座）
  paypayBalance: number; // リアルタイムPayPay残高
  suicaBalance: number; // リアルタイムSuica残高
  liquidTotal: number; // 現金＋PayPay＋Suica 合計
  brokerageCash: number; // 証券口座内買付余力
  mutualFund: number; // 投資信託評価額
  jpStock: number; // 国内株評価額
  usStock: number; // 米国株評価額
  investmentTotal: number; // 投資評価額合計 (mutualFund + jpStock + usStock)
  nisaTotal: number; // 証券口座合計 (investmentTotal + brokerageCash)
  totalAssets: number; // 総資産 (liquidTotal + investmentTotal + brokerageCash)
  dayPnl: number | null;
  dayPnlPct: number | null;
  unrealizedPnl: number | null;
  unrealizedPnlPct: number | null;
  holdings: AssetHolding[];
  history: AssetHistoryPoint[];
}

export interface MonthlyScheduleBucket {
  yearMonth: string; // YYYY-MM
  amount: number;
  includesLater?: boolean; // true when this bucket also aggregates unsettled debits after yearMonth
}

export interface NextPaydayCashCheck {
  nextPaydayDate: string; // YYYY-MM-DD (次の23日基準の給料日)
  scheduledDebitTotal: number; // 次回給料日前日までの口座引落総額（カード＋現金サブスク）
  cashBalance: number; // 現在の現金残高 (cashPool)
  isSufficient: boolean; // cashBalance >= scheduledDebitTotal
  shortfall: number; // Math.max(0, scheduledDebitTotal - cashBalance)
}

export interface DashboardSummary {
  today: string; // YYYY-MM-DD (JST)
  currentYearMonth: string; // YYYY-MM
  settings: AppSettings;
  cashPool: number; // 現在の現金残高（手元＋口座）
  paypayBalance: number; // 現在のPayPay残高
  suicaBalance: number; // 現在のSuica残高
  totalLiquidBalance: number; // 現金残高＋PayPay＋Suica 合計
  totalCardHold: number; // カード拘束金合計（全未精算カード残高）
  totalCashDebitHold: number; // 表示2ヶ月分の現金・電子マネー引き落とし予定（未実行の定額サブスク）合計
  totalDebitHold: number; // 引き落とし拘束金合計 = totalCardHold + totalCashDebitHold
  plannedSalaryThisMonth: number; // カレンダー当月の未確定予定給料合計
  plannedSalaryIncluded: number; // 買付余力に反映中の予定給料合計（表示2ヶ月分）
  plannedSalaryAll: number; // 全未確定予定給料合計
  plannedSalaryBreakdown: [MonthlyScheduleBucket, MonthlyScheduleBucket]; // 給料予定の2ヶ月内訳（当月確定済みなら翌月・翌々月へ進行）
  debitHoldBreakdown: [MonthlyScheduleBucket, MonthlyScheduleBucket]; // 引落予定の2ヶ月内訳（2段目は翌月以降を合算、当月完了なら進行）
  immediateBuyingPower: number; // 手元買付余力 = totalLiquidBalance - totalDebitHold
  buyingPower: number; // 買付余力（2ヶ月見込込み） = totalLiquidBalance + plannedSalaryIncluded - totalDebitHold - safetyBuffer
  buyingPowerRaw: number; // 安全枠控除前の買付余力
  remainingDaysInMonth: number; // 今日含む計算対象期末（翌月末等）までの残り日数
  allowanceEndDate: string; // 1日目安の計算対象期末日 (YYYY-MM-DD)
  dailyAllowance: number; // 1日あたり使える目安
  weeklyAllowance: number; // 1週間あたり使える目安
  status: 'safe' | 'caution' | 'danger';
  statusMessage: string;
  nextTotalDebitWarning: boolean; // 今後の引き落とし額が現金プールを上回る警告
  nextPaydayCashCheck: NextPaydayCashCheck;
  thisMonthExpenseTotal: number;
  thisMonthIncomeTotal: number;
  todayExpenseTotal: number;
  thisWeekExpenseTotal: number;
  activeSubscriptionCount: number;
  subscriptionMonthlyEquivalent: number;
  unconfirmedOverdueSalaries: PlannedSalary[];
  unconfirmedPlannedSalaries: PlannedSalary[];
  cardSummaries: CardHoldSummary[];
  upcomingCashDebits: CashDebitScheduleItem[];
  assets: AssetOverview;
  annualIncome: AnnualIncomeSummary;
  recentNames: {
    expense: string[];
    income: string[];
  };
}
