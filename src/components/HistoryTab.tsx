import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CreditCard,
  PlusCircle,
  RefreshCw,
  Scale,
  Trash2,
  X,
} from 'lucide-react';
import {
  EXPENSE_SOURCES,
  FUNDING_SOURCE_LABELS,
  isCardSource,
  SOURCE_LABELS,
  WALLET_LABELS,
  type Expense,
  type ExpenseSource,
  type Income,
  type TransferFundingSource,
  type TransferTargetWallet,
  type WalletSource,
  type WalletTransfer,
} from '../../shared/types';
import { addDays, calculateCardDueDate, getNextCardPaymentDate } from '../../shared/holidays';
import { api, type TransactionsResponse } from '../lib/api';
import {
  formatDateFull,
  formatDateShort,
  formatYearMonth,
  formatYen,
  shiftYearMonth,
} from '../lib/format';
import type { EntryEditTarget } from './QuickEntryModal';

interface HistoryTabProps {
  today: string;
  refreshKey: number;
  onEdit: (target: EntryEditTarget) => void;
  onChanged: () => void;
}

const SOURCE_BADGE: Record<ExpenseSource, string> = {
  cash: 'bg-neutral-100 text-neutral-700 border-neutral-200',
  paypay: 'bg-rose-50 text-rose-700 border-rose-200',
  suica: 'bg-lime-50 text-lime-800 border-lime-200',
  smbc: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  jcb: 'bg-blue-50 text-blue-700 border-blue-200',
  view: 'bg-purple-50 text-purple-700 border-purple-200',
};

const WALLET_BADGE: Record<WalletSource, string> = {
  cash: 'bg-neutral-100 text-neutral-700 border-neutral-200',
  paypay: 'bg-rose-50 text-rose-700 border-rose-200',
  suica: 'bg-lime-50 text-lime-800 border-lime-200',
};

type TimelineItem =
  | { kind: 'expense'; date: string; id: number; data: Expense }
  | { kind: 'income'; date: string; id: number; data: Income }
  | { kind: 'transfer'; date: string; id: number; data: WalletTransfer };

type HistoryFilter = 'all' | ExpenseSource;

export const HistoryTab: React.FC<HistoryTabProps> = ({
  today,
  refreshKey,
  onEdit,
  onChanged,
}) => {
  const [view, setView] = useState<'daily' | 'weekly' | 'monthly'>('monthly');
  const [anchorDate, setAnchorDate] = useState(today);
  const [sourceFilter, setSourceFilter] = useState<HistoryFilter>('all');
  const [transfersOpen, setTransfersOpen] = useState(false);
  const [txData, setTxData] = useState<TransactionsResponse | null>(null);
  const [loading, setLoading] = useState(false);

  // Transfer edit modal state
  const [editTransfer, setEditTransfer] = useState<WalletTransfer | null>(null);
  const [trWallet, setTrWallet] = useState<TransferTargetWallet>('paypay');
  const [trFunding, setTrFunding] = useState<TransferFundingSource>('cash');
  const [trAmountStr, setTrAmountStr] = useState('');
  const [trDate, setTrDate] = useState(today);
  const [trDueDate, setTrDueDate] = useState('');
  const [trMemo, setTrMemo] = useState('');
  const [trSubmitting, setTrSubmitting] = useState(false);
  const [trError, setTrError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getTransactions(view, anchorDate)
      .then((res) => {
        if (active) setTxData(res);
      })
      .catch(console.error)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [view, anchorDate, refreshKey]);

  const navigate = (dir: -1 | 1) => {
    if (view === 'daily') {
      setAnchorDate(addDays(anchorDate, dir));
    } else if (view === 'weekly') {
      setAnchorDate(addDays(anchorDate, dir * 7));
    } else {
      const nextYm = shiftYearMonth(anchorDate.slice(0, 7), dir);
      setAnchorDate(`${nextYm}-01`);
    }
  };

  const openTransferEdit = (t: WalletTransfer) => {
    setEditTransfer(t);
    setTrWallet(t.targetWallet);
    setTrFunding(t.fundingSource);
    setTrAmountStr(String(t.amount));
    setTrDate(t.date);
    setTrDueDate(t.dueDate ?? '');
    setTrMemo(t.memo ?? '');
    setTrError(null);
  };

  const autoTrDueDate = useMemo(() => {
    if (!isCardSource(trFunding)) return null;
    return calculateCardDueDate(trFunding, trDate || today);
  }, [trFunding, trDate, today]);

  const effectiveTrDueDate = trDueDate || autoTrDueDate;

  const handleSaveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTransfer) return;
    const amt = Number(trAmountStr.replace(/[^\d]/g, ''));
    if (!amt || amt <= 0) {
      setTrError('金額を1円以上で入力してください');
      return;
    }
    setTrSubmitting(true);
    setTrError(null);
    try {
      await api.updateTransfer(editTransfer.id, {
        targetWallet: trWallet,
        fundingSource: trFunding,
        amount: amt,
        date: trDate || today,
        dueDate: isCardSource(trFunding) ? effectiveTrDueDate : null,
        memo: trMemo.trim() || null,
      });
      setEditTransfer(null);
      onChanged();
    } catch (err) {
      setTrError(err instanceof Error ? err.message : '更新に失敗しました');
    } finally {
      setTrSubmitting(false);
    }
  };

  const handleDeleteTransfer = async () => {
    if (!editTransfer) return;
    if (!window.confirm('この入金・チャージ記録を削除しますか？')) return;
    setTrSubmitting(true);
    try {
      await api.deleteTransfer(editTransfer.id);
      setEditTransfer(null);
      onChanged();
    } catch (err) {
      setTrError(err instanceof Error ? err.message : '削除に失敗しました');
    } finally {
      setTrSubmitting(false);
    }
  };

  const isCurrentPeriod = useMemo(() => {
    if (view === 'monthly') {
      return anchorDate.slice(0, 7) === today.slice(0, 7);
    }
    if (view === 'weekly' && txData) {
      return today >= txData.start && today <= txData.end;
    }
    return anchorDate === today;
  }, [view, anchorDate, today, txData]);

  const periodLabel = useMemo(() => {
    if (!txData) return '';
    if (view === 'daily') return formatDateFull(txData.start);
    if (view === 'weekly') {
      return `${formatDateShort(txData.start)} 〜 ${formatDateShort(txData.end)}`;
    }
    return formatYearMonth(txData.start.slice(0, 7));
  }, [txData, view]);

  const groupedTimeline = useMemo(() => {
    if (!txData) return [];
    const items: TimelineItem[] = [];

    for (const e of txData.expenses) {
      if (sourceFilter !== 'all' && e.source !== sourceFilter) continue;
      items.push({ kind: 'expense', date: e.date, id: e.id, data: e });
    }

    if (sourceFilter === 'all') {
      for (const inc of txData.incomes) {
        items.push({ kind: 'income', date: inc.date, id: inc.id, data: inc });
      }
    }

    for (const tr of txData.transfers) {
      const matchesFilter =
        sourceFilter === 'all' ||
        tr.targetWallet === sourceFilter ||
        tr.fundingSource === sourceFilter;
      if (!matchesFilter) continue;
      items.push({ kind: 'transfer', date: tr.date, id: tr.id, data: tr });
    }

    const groups = new Map<string, TimelineItem[]>();
    for (const item of items) {
      const arr = groups.get(item.date) ?? [];
      arr.push(item);
      groups.set(item.date, arr);
    }
    return Array.from(groups.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [txData, sourceFilter]);

  const maxDailyExpense = useMemo(() => {
    if (!txData) return 1;
    return Math.max(1, ...txData.dailyTotals.map((d) => d.expense));
  }, [txData]);

  const transferFundingOptions: Array<{ id: TransferFundingSource; label: string }> =
    trWallet === 'paypay'
      ? [
          { id: 'cash', label: '現金残高から移動' },
          { id: 'direct', label: '直接加算（移動なし）' },
        ]
      : [
          { id: 'view', label: 'ビューカードから移動' },
          { id: 'cash', label: '現金残高から移動' },
          { id: 'direct', label: '直接加算（移動なし）' },
        ];

  return (
    <div className="space-y-4">
      {/* View Switcher */}
      <div className="grid grid-cols-3 bg-neutral-200/70 p-1 rounded-xl">
        {(
          [
            { id: 'daily', label: '日別' },
            { id: 'weekly', label: '週別' },
            { id: 'monthly', label: '月別' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setView(tab.id)}
            className={`py-2 rounded-lg text-xs font-semibold transition ${
              view === tab.id
                ? 'bg-white text-neutral-900 shadow-xs'
                : 'text-neutral-600 hover:text-neutral-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Period Navigator */}
      <div className="flex items-center justify-between rounded-2xl bg-white border border-neutral-200 px-3 py-2.5">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="p-2 rounded-lg bg-neutral-100 text-neutral-600 hover:text-neutral-900"
          aria-label="前の期間"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div className="text-center">
          <div className="text-sm font-bold text-neutral-900 tabular-nums">
            {periodLabel || '...'}
          </div>
          {!isCurrentPeriod && (
            <button
              type="button"
              onClick={() => setAnchorDate(today)}
              className="text-[11px] text-neutral-500 underline mt-0.5"
            >
              今日へ戻る
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => navigate(1)}
          className="p-2 rounded-lg bg-neutral-100 text-neutral-600 hover:text-neutral-900"
          aria-label="次の期間"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Period Summary & Source Breakdown */}
      {txData && (
        <section className="rounded-2xl bg-white border border-neutral-200 p-4 space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[#f6f7f9] p-2.5">
              <div className="text-[10px] text-neutral-500">支出合計</div>
              <div className="text-base font-bold tabular-nums text-red-600 mt-0.5">
                {formatYen(txData.summary.totalExpense)}
              </div>
            </div>
            <div className="rounded-xl bg-[#f6f7f9] p-2.5">
              <div className="text-[10px] text-neutral-500">収入合計</div>
              <div className="text-base font-bold tabular-nums text-emerald-700 mt-0.5">
                {formatYen(txData.summary.totalIncome)}
              </div>
            </div>
            <div className="rounded-xl bg-[#f6f7f9] p-2.5">
              <div className="text-[10px] text-neutral-500">収支</div>
              <div
                className={`text-base font-bold tabular-nums mt-0.5 ${
                  txData.summary.net >= 0 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {formatYen(txData.summary.net, true)}
              </div>
            </div>
          </div>

          {txData.summary.totalIncome > 0 && (
            <div className="flex items-center justify-center gap-3 text-[11px] text-neutral-500">
              <span>
                給料:{' '}
                <strong className="text-neutral-800 tabular-nums">
                  {formatYen(txData.summary.salaryIncome)}
                </strong>
              </span>
              <span>/</span>
              <span>
                臨時収入:{' '}
                <strong className="text-neutral-800 tabular-nums">
                  {formatYen(txData.summary.extraIncome)}
                </strong>
              </span>
            </div>
          )}

          {/* 6-source Expense Breakdown Grid (2 rows x 3 cols) */}
          <div className="grid grid-cols-3 gap-1.5">
            {EXPENSE_SOURCES.map((src) => {
              const active = sourceFilter === src;
              return (
                <button
                  key={src}
                  type="button"
                  onClick={() => setSourceFilter(active ? 'all' : src)}
                  className={`rounded-xl px-2.5 py-2 border text-left transition ${
                    active
                      ? 'bg-neutral-900 border-neutral-900 text-white'
                      : 'bg-[#f6f7f9] border-neutral-200/80 hover:border-neutral-300 text-neutral-900'
                  }`}
                >
                  <div
                    className={`text-[10px] whitespace-nowrap truncate ${
                      active ? 'text-neutral-300' : 'text-neutral-500'
                    }`}
                  >
                    {SOURCE_LABELS[src]}
                  </div>
                  <div className="text-xs font-bold tabular-nums mt-0.5 truncate">
                    {formatYen(txData.summary.bySource[src])}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Transfer / Charge Cashflow Collapsible Panel */}
          {txData.transfers.length > 0 && (
            <div className="rounded-xl border border-neutral-200/80 bg-[#f6f7f9] overflow-hidden">
              <button
                type="button"
                onClick={() => setTransfersOpen((v) => !v)}
                className="w-full px-3 py-2 flex items-center justify-between gap-2 text-xs text-neutral-700 hover:bg-neutral-100/70 transition"
              >
                <span className="flex items-center gap-1.5 font-medium whitespace-nowrap">
                  <ArrowLeftRight className="w-3.5 h-3.5 shrink-0 text-neutral-500" />
                  <span>PayPay・Suica 入金 ({txData.transfers.length}件)</span>
                </span>
                <span className="flex items-center gap-1.5 tabular-nums text-xs font-bold text-neutral-900 whitespace-nowrap shrink-0">
                  <span>
                    {formatYen(
                      txData.summary.transferMoveTotal + txData.summary.transferDirectTotal
                    )}
                  </span>
                  {transfersOpen ? (
                    <ChevronUp className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                  )}
                </span>
              </button>

              {transfersOpen && (
                <div className="border-t border-neutral-200/80 bg-white divide-y divide-neutral-100">
                  {txData.transfers.map((t) => {
                    const isDirect = t.fundingSource === 'direct';
                    const targetLabel = WALLET_LABELS[t.targetWallet];
                    const label = isDirect
                      ? `${targetLabel} 残高追加`
                      : `${FUNDING_SOURCE_LABELS[t.fundingSource]} → ${targetLabel}`;
                    return (
                      <button
                        key={`tr-inline-${t.id}`}
                        type="button"
                        onClick={() => openTransferEdit(t)}
                        className="w-full px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-neutral-50 transition text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-neutral-900">
                            <span className="text-[11px] text-neutral-400 tabular-nums shrink-0">
                              {formatDateShort(t.date)}
                            </span>
                            <span className="truncate">{label}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${
                                isDirect
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-neutral-100 text-neutral-600 border-neutral-200'
                              }`}
                            >
                              {isDirect ? '直接加算' : '残高移動'}
                            </span>
                            {isCardSource(t.fundingSource) && t.dueDate && (
                              <span className="text-[10px] text-neutral-500">
                                {t.isSettled
                                  ? `精算済 (${formatDateShort(t.dueDate)})`
                                  : `引落 ${formatDateShort(t.dueDate)}`}
                              </span>
                            )}
                            {t.memo && (
                              <span className="text-[10px] text-neutral-400 truncate max-w-[150px]">
                                {t.memo}
                              </span>
                            )}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-bold tabular-nums shrink-0 ${
                            isDirect ? 'text-emerald-700' : 'text-neutral-800'
                          }`}
                        >
                          {isDirect ? formatYen(t.amount, true) : formatYen(t.amount)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {sourceFilter !== 'all' && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSourceFilter('all')}
                className="text-[11px] text-neutral-500 underline"
              >
                フィルタ解除（すべて表示）
              </button>
            </div>
          )}

          {view !== 'daily' && txData.dailyTotals.length > 0 && (
            <div className="pt-2 border-t border-neutral-100">
              <div className="text-[10px] text-neutral-500 mb-1.5">日別支出推移</div>
              <div className="flex items-end gap-1 h-14 overflow-x-auto no-scrollbar">
                {txData.dailyTotals.map((d) => {
                  const pct = d.expense > 0 ? Math.max(10, (d.expense / maxDailyExpense) * 100) : 4;
                  return (
                    <div
                      key={d.date}
                      className="flex-1 min-w-[14px] max-w-[32px] flex flex-col items-center h-full justify-end"
                      title={`${formatDateShort(d.date)}: ${formatYen(d.expense)}`}
                    >
                      <div
                        className={`w-full rounded-t-sm ${
                          d.expense > 0 ? 'bg-neutral-800' : 'bg-neutral-200'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                      <span className="text-[9px] text-neutral-400 mt-0.5 tabular-nums">
                        {Number(d.date.slice(8, 10))}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Timeline List */}
      {loading && !txData ? (
        <div className="text-center py-10 text-sm text-neutral-400">読み込み中...</div>
      ) : groupedTimeline.length === 0 ? (
        <div className="rounded-2xl bg-white border border-neutral-200 p-8 text-center">
          <p className="text-sm text-neutral-600">この期間の記録はまだありません</p>
          <p className="text-xs text-neutral-400 mt-1">下の「＋」ボタンから記録できます</p>
        </div>
      ) : (
        <div className="space-y-3">
          {groupedTimeline.map(([dateStr, items]) => {
            const dayExpense = items
              .filter((i): i is Extract<TimelineItem, { kind: 'expense' }> => i.kind === 'expense')
              .reduce((s, i) => s + i.data.amount, 0);
            const dayIncome = items
              .filter((i): i is Extract<TimelineItem, { kind: 'income' }> => i.kind === 'income')
              .reduce((s, i) => s + i.data.amount, 0);
            const dayTransferMove = items
              .filter(
                (i): i is Extract<TimelineItem, { kind: 'transfer' }> =>
                  i.kind === 'transfer' && i.data.fundingSource !== 'direct'
              )
              .reduce((s, i) => s + i.data.amount, 0);
            const dayTransferDirect = items
              .filter(
                (i): i is Extract<TimelineItem, { kind: 'transfer' }> =>
                  i.kind === 'transfer' && i.data.fundingSource === 'direct'
              )
              .reduce((s, i) => s + i.data.amount, 0);

            return (
              <div
                key={dateStr}
                className="rounded-2xl bg-white border border-neutral-200 overflow-hidden"
              >
                <div className="px-3.5 py-2 bg-[#f6f7f9] border-b border-neutral-100 flex items-center justify-between text-xs">
                  <span className="font-semibold text-neutral-700">
                    {formatDateShort(dateStr)}
                  </span>
                  <div className="flex items-center gap-2.5 tabular-nums text-[11px]">
                    {dayIncome > 0 && (
                      <span className="text-emerald-700 font-medium">
                        {formatYen(dayIncome, true)}
                      </span>
                    )}
                    {dayTransferDirect > 0 && (
                      <span className="text-emerald-600 font-medium">
                        追加 {formatYen(dayTransferDirect, true)}
                      </span>
                    )}
                    {dayTransferMove > 0 && (
                      <span className="text-neutral-500 font-medium">
                        移動 {formatYen(dayTransferMove)}
                      </span>
                    )}
                    {dayExpense > 0 && (
                      <span className="text-red-600 font-medium">-{formatYen(dayExpense)}</span>
                    )}
                  </div>
                </div>

                <div className="divide-y divide-neutral-100">
                  {items.map((item) => {
                    if (item.kind === 'expense') {
                      const e = item.data;
                      return (
                        <button
                          key={`e-${e.id}`}
                          type="button"
                          onClick={() => onEdit({ kind: 'expense', item: e })}
                          className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-neutral-50 transition text-left"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <ArrowDownLeft className="w-3.5 h-3.5 text-red-500 shrink-0" />
                              <span className="text-sm font-medium text-neutral-900 truncate">
                                {e.name}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1 pl-5">
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${SOURCE_BADGE[e.source]}`}
                              >
                                {SOURCE_LABELS[e.source]}
                              </span>
                              {isCardSource(e.source) &&
                                e.dueDate &&
                                (() => {
                                  const isNextHold =
                                    !e.isSettled &&
                                    e.dueDate <= getNextCardPaymentDate(e.source, today);
                                  return (
                                    <span
                                      className={`text-[10px] px-1.5 py-0.5 rounded ${
                                        e.isSettled
                                          ? 'bg-neutral-100 text-neutral-500'
                                          : isNextHold
                                            ? 'bg-amber-50 text-amber-800'
                                            : 'bg-neutral-100 text-neutral-600'
                                      }`}
                                    >
                                      {e.isSettled
                                        ? `精算済 (${formatDateShort(e.dueDate)})`
                                        : isNextHold
                                          ? `拘束中・引落 ${formatDateShort(e.dueDate)}`
                                          : `翌月以降・引落 ${formatDateShort(e.dueDate)}`}
                                    </span>
                                  );
                                })()}
                              {e.memo && (
                                <span className="text-[10px] text-neutral-400 truncate max-w-[140px]">
                                  {e.memo}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="text-sm font-bold tabular-nums text-neutral-900 shrink-0">
                            -{formatYen(e.amount)}
                          </div>
                        </button>
                      );
                    }

                    if (item.kind === 'transfer') {
                      const t = item.data;
                      const isDirect = t.fundingSource === 'direct';
                      const targetLabel = WALLET_LABELS[t.targetWallet];
                      const title = isDirect
                        ? `${targetLabel} 残高追加`
                        : `${FUNDING_SOURCE_LABELS[t.fundingSource]} → ${targetLabel} チャージ`;

                      return (
                        <button
                          key={`t-${t.id}`}
                          type="button"
                          onClick={() => openTransferEdit(t)}
                          className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-neutral-50 transition text-left"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              {isDirect ? (
                                <PlusCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              ) : (
                                <ArrowLeftRight className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                              )}
                              <span className="text-sm font-medium text-neutral-900 truncate">
                                {title}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1 pl-5">
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${
                                  isDirect
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-neutral-100 text-neutral-600 border-neutral-200'
                                }`}
                              >
                                {isDirect ? '直接加算' : '残高移動'}
                              </span>
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${WALLET_BADGE[t.targetWallet]}`}
                              >
                                {isDirect
                                  ? targetLabel
                                  : `${
                                      t.fundingSource === 'cash'
                                        ? '現金'
                                        : SOURCE_LABELS[t.fundingSource as ExpenseSource]
                                    } → ${targetLabel}`}
                              </span>
                              {isCardSource(t.fundingSource) &&
                                t.dueDate &&
                                (() => {
                                  const isNextHold =
                                    !t.isSettled &&
                                    t.dueDate <= getNextCardPaymentDate(t.fundingSource, today);
                                  return (
                                    <span
                                      className={`text-[10px] px-1.5 py-0.5 rounded ${
                                        t.isSettled
                                          ? 'bg-neutral-100 text-neutral-500'
                                          : isNextHold
                                            ? 'bg-amber-50 text-amber-800'
                                            : 'bg-neutral-100 text-neutral-600'
                                      }`}
                                    >
                                      {t.isSettled
                                        ? `精算済 (${formatDateShort(t.dueDate)})`
                                        : isNextHold
                                          ? `拘束中・引落 ${formatDateShort(t.dueDate)}`
                                          : `翌月以降・引落 ${formatDateShort(t.dueDate)}`}
                                    </span>
                                  );
                                })()}
                              {t.memo && (
                                <span className="text-[10px] text-neutral-400 truncate max-w-[140px]">
                                  {t.memo}
                                </span>
                              )}
                            </div>
                          </div>
                          <div
                            className={`text-sm font-bold tabular-nums shrink-0 ${
                              isDirect ? 'text-emerald-700' : 'text-neutral-700'
                            }`}
                          >
                            {isDirect ? formatYen(t.amount, true) : formatYen(t.amount)}
                          </div>
                        </button>
                      );
                    }

                    const inc = item.data;
                    return (
                      <button
                        key={`i-${inc.id}`}
                        type="button"
                        onClick={() => onEdit({ kind: 'income', item: inc })}
                        className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-neutral-50 transition text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span className="text-sm font-medium text-neutral-900 truncate">
                              {inc.name}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-1 pl-5">
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${
                                inc.category === 'salary'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-blue-50 text-blue-700 border-blue-200'
                              }`}
                            >
                              {inc.category === 'salary' ? '給料枠' : '臨時収入枠'}
                            </span>
                            {inc.memo && (
                              <span className="text-[10px] text-neutral-400 truncate max-w-[160px]">
                                {inc.memo}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-sm font-bold tabular-nums text-emerald-700 shrink-0">
                          {formatYen(inc.amount, true)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {txData && (txData.settlements.length > 0 || txData.adjustments.length > 0) && (
        <section className="rounded-2xl bg-white border border-neutral-200 p-3.5 space-y-2">
          <div className="text-xs font-semibold text-neutral-500 flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" />
            この期間のカード精算・残高調整
          </div>
          <div className="space-y-1.5">
            {txData.settlements.map((s) => (
              <div
                key={`s-${s.id}`}
                className="flex items-center justify-between text-xs bg-[#f6f7f9] rounded-xl px-3 py-2"
              >
                <div className="flex items-center gap-2 text-neutral-700">
                  <CreditCard className="w-3.5 h-3.5 text-amber-600" />
                  <span>
                    {formatDateShort(s.settlementDate)} {SOURCE_LABELS[s.cardSource]} 精算
                    <span className="text-[10px] text-neutral-400 ml-1">
                      ({s.mode === 'auto' ? '自動' : '手動'})
                    </span>
                  </span>
                </div>
                <span className="font-bold tabular-nums text-neutral-900">
                  {formatYen(s.amount)}
                </span>
              </div>
            ))}
            {txData.adjustments.map((a) => (
              <div
                key={`a-${a.id}`}
                className="flex items-center justify-between gap-2 text-xs bg-[#f6f7f9] rounded-xl px-3 py-2"
              >
                <div className="flex items-center gap-1.5 text-neutral-700 min-w-0 flex-wrap">
                  <Scale className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${WALLET_BADGE[a.wallet]}`}
                  >
                    {WALLET_LABELS[a.wallet]}
                  </span>
                  <span className="truncate">
                    {formatDateShort(a.date)} {a.note || '残高合わせ'}
                  </span>
                </div>
                <span
                  className={`font-bold tabular-nums shrink-0 ${
                    a.delta >= 0 ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {formatYen(a.delta, true)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Transfer Edit Modal */}
      {editTransfer && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditTransfer(null);
          }}
        >
          <form
            onSubmit={handleSaveTransfer}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-neutral-200 p-5 space-y-3.5 shadow-xl max-h-[calc(92dvh-env(safe-area-inset-top))] overflow-y-auto overscroll-contain safe-bottom"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-neutral-900">入金・チャージを編集</h3>
              <button
                type="button"
                onClick={() => setEditTransfer(null)}
                className="p-2 rounded-lg bg-neutral-100 text-neutral-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {trError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                {trError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setTrWallet('paypay');
                  if (trFunding === 'view') setTrFunding('cash');
                  setTrDueDate('');
                }}
                className={`py-2 rounded-xl text-xs font-semibold border ${
                  trWallet === 'paypay'
                    ? 'bg-rose-50 text-rose-700 border-rose-400'
                    : 'bg-white text-neutral-600 border-neutral-200'
                }`}
              >
                PayPay
              </button>
              <button
                type="button"
                onClick={() => {
                  setTrWallet('suica');
                  setTrDueDate('');
                }}
                className={`py-2 rounded-xl text-xs font-semibold border ${
                  trWallet === 'suica'
                    ? 'bg-lime-50 text-lime-800 border-lime-500'
                    : 'bg-white text-neutral-600 border-neutral-200'
                }`}
              >
                Suica
              </button>
            </div>

            <div>
              <label className="block text-xs text-neutral-500 mb-1">入金元・方法</label>
              <div className="flex flex-wrap gap-1.5">
                {transferFundingOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setTrFunding(opt.id);
                      setTrDueDate('');
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                      trFunding === opt.id
                        ? 'bg-neutral-900 text-white border-neutral-900'
                        : 'bg-[#f6f7f9] text-neutral-700 border-neutral-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs text-neutral-500 mb-1">金額（円）</label>
              <input
                type="text"
                inputMode="numeric"
                value={trAmountStr}
                onChange={(e) => setTrAmountStr(e.target.value.replace(/[^\d]/g, ''))}
                className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-lg font-bold tabular-nums text-neutral-900 outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="min-w-0">
                <label className="block text-xs text-neutral-500 mb-1">日付</label>
                <input
                  type="date"
                  value={trDate}
                  onChange={(e) => setTrDate(e.target.value)}
                  className="block w-full min-w-0 max-w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-xs text-neutral-900"
                />
              </div>
              {isCardSource(trFunding) && (
                <div className="min-w-0">
                  <label className="block text-xs text-neutral-500 mb-1">引き落とし日</label>
                  <input
                    type="date"
                    value={effectiveTrDueDate ?? ''}
                    onChange={(e) => setTrDueDate(e.target.value)}
                    className="block w-full min-w-0 max-w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-xs text-neutral-900"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs text-neutral-500 mb-1">メモ（任意）</label>
              <input
                type="text"
                value={trMemo}
                onChange={(e) => setTrMemo(e.target.value)}
                className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-xs text-neutral-900 outline-none"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleDeleteTransfer}
                disabled={trSubmitting}
                className="px-4 py-3 rounded-xl bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 flex items-center justify-center"
                aria-label="削除"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="submit"
                disabled={trSubmitting}
                className="flex-1 py-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-sm transition disabled:opacity-40"
              >
                {trSubmitting ? '保存中...' : '変更を保存'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
