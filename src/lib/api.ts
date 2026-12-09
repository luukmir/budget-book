import type {
  AppSettings,
  BalanceAdjustment,
  CardSettlement,
  CardSource,
  DashboardSummary,
  Expense,
  ExpenseSource,
  Income,
  IncomeCategory,
  PlannedSalary,
  QuickPreset,
  Subscription,
  SubscriptionCycle,
  TransferFundingSource,
  TransferTargetWallet,
  WalletSource,
  WalletTransfer,
} from '../../shared/types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface TransactionsResponse {
  view: 'daily' | 'weekly' | 'monthly';
  start: string;
  end: string;
  summary: {
    totalExpense: number;
    bySource: Record<ExpenseSource, number>;
    salaryIncome: number;
    extraIncome: number;
    totalIncome: number;
    net: number;
    transferMoveTotal: number;
    transferDirectTotal: number;
  };
  dailyTotals: Array<{ date: string; expense: number; income: number }>;
  expenses: Expense[];
  incomes: Income[];
  transfers: WalletTransfer[];
  settlements: CardSettlement[];
  adjustments: BalanceAdjustment[];
}

export const api = {
  getDashboard: (year?: number) =>
    request<DashboardSummary>(year ? `/api/dashboard?year=${year}` : '/api/dashboard'),

  getTransactions: (view: 'daily' | 'weekly' | 'monthly', date: string) =>
    request<TransactionsResponse>(`/api/transactions?view=${view}&date=${date}`),

  createExpense: (payload: {
    name: string;
    amount: number;
    source: ExpenseSource;
    date: string;
    dueDate?: string | null;
    memo?: string | null;
  }) => request<{ expense: Expense }>('/api/expenses', { method: 'POST', body: JSON.stringify(payload) }),

  updateExpense: (
    id: number,
    payload: {
      name: string;
      amount: number;
      source: ExpenseSource;
      date: string;
      dueDate?: string | null;
      memo?: string | null;
    }
  ) => request<{ expense: Expense }>(`/api/expenses/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),

  deleteExpense: (id: number) =>
    request<{ deleted: boolean }>(`/api/expenses/${id}`, { method: 'DELETE' }),

  createIncome: (payload: {
    category: IncomeCategory;
    name: string;
    amount: number;
    date: string;
    memo?: string | null;
  }) => request<{ income: Income }>('/api/incomes', { method: 'POST', body: JSON.stringify(payload) }),

  updateIncome: (
    id: number,
    payload: {
      category: IncomeCategory;
      name: string;
      amount: number;
      date: string;
      memo?: string | null;
    }
  ) => request<{ income: Income }>(`/api/incomes/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),

  deleteIncome: (id: number) =>
    request<{ deleted: boolean }>(`/api/incomes/${id}`, { method: 'DELETE' }),

  getPlannedSalaries: (yearMonth?: string) =>
    request<{ plannedSalaries: PlannedSalary[] }>(
      yearMonth ? `/api/planned-salaries?yearMonth=${yearMonth}` : '/api/planned-salaries'
    ),

  createPlannedSalary: (payload: {
    yearMonth: string;
    label: string;
    hourlyRate: number;
    hours: number;
    extraAllowance?: number;
  }) =>
    request<{ plannedSalary: PlannedSalary }>('/api/planned-salaries', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePlannedSalary: (
    id: number,
    payload: {
      yearMonth?: string;
      label: string;
      hourlyRate: number;
      hours: number;
      extraAllowance?: number;
    }
  ) =>
    request<{ plannedSalary: PlannedSalary }>(`/api/planned-salaries/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deletePlannedSalary: (id: number) =>
    request<{ deleted: boolean }>(`/api/planned-salaries/${id}`, { method: 'DELETE' }),

  confirmPlannedSalary: (
    id: number,
    payload: { actualAmount?: number; date?: string; name?: string; memo?: string | null }
  ) =>
    request<{ income: Income; confirmed: boolean }>(`/api/planned-salaries/${id}/confirm`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  copyPrevPlannedSalaries: (yearMonth: string, keepHours = false) =>
    request<{ copied: PlannedSalary[] }>('/api/planned-salaries/copy-prev', {
      method: 'POST',
      body: JSON.stringify({ yearMonth, keepHours }),
    }),

  getSettlements: () => request<{ settlements: CardSettlement[] }>('/api/settlements'),

  createSettlement: (payload: {
    cardSource: CardSource;
    amount?: number;
    settlementDate?: string;
    note?: string;
  }) =>
    request<{ settlement: CardSettlement }>('/api/settlements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteSettlement: (id: number) =>
    request<{ deleted: boolean }>(`/api/settlements/${id}`, { method: 'DELETE' }),

  getTransfers: () => request<{ transfers: WalletTransfer[] }>('/api/transfers'),

  createTransfer: (payload: {
    targetWallet: TransferTargetWallet;
    fundingSource: TransferFundingSource;
    amount: number;
    date?: string;
    dueDate?: string | null;
    memo?: string | null;
  }) =>
    request<{ transfer: WalletTransfer }>('/api/transfers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTransfer: (
    id: number,
    payload: {
      targetWallet: TransferTargetWallet;
      fundingSource: TransferFundingSource;
      amount: number;
      date?: string;
      dueDate?: string | null;
      memo?: string | null;
    }
  ) =>
    request<{ transfer: WalletTransfer }>(`/api/transfers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteTransfer: (id: number) =>
    request<{ deleted: boolean }>(`/api/transfers/${id}`, { method: 'DELETE' }),

  reconcileBalance: (payload: {
    wallet?: WalletSource;
    actualBalance: number;
    date?: string;
    note?: string;
  }) =>
    request<{ adjustment: BalanceAdjustment | null; delta: number; message?: string }>(
      '/api/reconcile',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  getAdjustments: () => request<{ adjustments: BalanceAdjustment[] }>('/api/adjustments'),

  deleteAdjustment: (id: number) =>
    request<{ deleted: boolean }>(`/api/adjustments/${id}`, { method: 'DELETE' }),

  getSettings: () => request<{ settings: AppSettings }>('/api/settings'),

  updateSettings: (payload: Partial<AppSettings>) =>
    request<{ settings: AppSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getPresets: () => request<{ presets: QuickPreset[] }>('/api/presets'),

  createPreset: (payload: {
    kind: 'expense' | 'income';
    name: string;
    amount?: number | null;
    source: string;
  }) =>
    request<{ preset: QuickPreset }>('/api/presets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deletePreset: (id: number) =>
    request<{ deleted: boolean }>(`/api/presets/${id}`, { method: 'DELETE' }),

  getSubscriptions: () =>
    request<{ today: string; currentYearMonth: string; subscriptions: Subscription[] }>(
      '/api/subscriptions'
    ),

  bulkCreateSubscriptions: (payload: {
    items: Array<{
      name: string;
      amount: number;
      cycle: SubscriptionCycle;
      billingMonth?: number | null;
      billingDay?: number | null;
      source: ExpenseSource;
      memo?: string | null;
    }>;
    applyCurrentMonth: boolean;
  }) =>
    request<{ createdCount: number; postedCount: number; subscriptions: Subscription[] }>(
      '/api/subscriptions/bulk',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  updateSubscription: (
    id: number,
    payload: {
      name?: string;
      amount?: number;
      cycle?: SubscriptionCycle;
      billingMonth?: number | null;
      billingDay?: number | null;
      source?: ExpenseSource;
      active?: boolean;
      memo?: string | null;
      syncCurrentMonth?: boolean;
    }
  ) =>
    request<{ subscriptions: Subscription[] }>(`/api/subscriptions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteSubscription: (id: number, deleteCurrentMonthExpense = false) =>
    request<{ deleted: boolean }>(
      `/api/subscriptions/${id}${deleteCurrentMonthExpense ? '?deleteCurrentMonthExpense=true' : ''}`,
      { method: 'DELETE' }
    ),
};
