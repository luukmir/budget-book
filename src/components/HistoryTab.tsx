import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Trash2,
  X,
} from 'lucide-react';
import {
  EXPENSE_SOURCES,
  FUNDING_SOURCE_LABELS,
  isCardSource,
  SOURCE_LABELS,
  WALLET_LABELS,
  type CardSchedules,
  type Expense,
  type ExpenseSource,
  type Income,
  type TransferFundingSource,
  type TransferTargetWallet,
  type WalletSource,
  type WalletTransfer,
} from '../../shared/types';
import { calculateCardDueDate, getNextCardPaymentDate } from '../../shared/holidays';
import { api, type TransactionsResponse } from '../lib/api';
import { ensureTransactionsWindow, useDataCache } from '../lib/dataCache';
import { formatDateShort, formatYearMonth, formatYen } from '../lib/format';
import type { EntryEditTarget } from './QuickEntryModal';
import { FloatingMonthBar } from './FloatingMonthBar';
import { MonthSwipeDeck } from './MonthSwipeDeck';
import { useScrollLock } from '../lib/useScrollLock';

interface HistoryTabProps {
  today: string;
  refreshKey: number;
  cardSchedules?: CardSchedules;
  swipeEnabled?: boolean;
  onEdit: (target: EntryEditTarget) => void;
  onChanged: () => void;
}

const SOURCE_DOT: Record<ExpenseSource, string> = {
  cash: 'bg-neutral-500',
  paypay: 'bg-rose-500',
  suica: 'bg-lime-600',
  smbc: 'bg-emerald-500',
  jcb: 'bg-blue-500',
  view: 'bg-purple-500',
};

const WALLET_DOT: Record<WalletSource, string> = {
  cash: 'bg-neutral-500',
  paypay: 'bg-rose-500',
  suica: 'bg-lime-600',
};

type TimelineItem =
  | { kind: 'expense'; date: string; id: number; data: Expense }
  | { kind: 'income'; date: string; id: number; data: Income }
  | { kind: 'transfer'; date: string; id: number; data: WalletTransfer };

type HistoryFilter = 'all' | 'expense' | 'income' | ExpenseSource;

function formatIncomeMemo(memo: string): string {
  const legacy = memo.match(
    /^(\d{4})-(\d{2})\s+給料(?:見込|予定)?確定\s*[（(]\s*([\d,]+)円?\s*[×*x]\s*([\d.]+h?)\s*[）)]$/
  );
  if (legacy) {
    const [, year, month, rate, hours] = legacy;
    return `${Number(year)}年${Number(month)}月（¥${rate}×${hours}）`;
  }
  const jp = memo.match(
    /^(\d{4})年(\d{1,2})月\s+給料(?:見込|予定)?確定\s*[（(]\s*¥?([\d,]+)円?\s*[×*x]\s*([\d.]+h?)\s*[）)]$/
  );
  if (jp) {
    const [, year, month, rate, hours] = jp;
    return `${Number(year)}年${Number(month)}月（¥${rate}×${hours}）`;
  }
  return memo;
}

const EMPTY_SUMMARY: TransactionsResponse['summary'] = {
  totalExpense: 0,
  bySource: {
    cash: 0,
    paypay: 0,
    suica: 0,
    smbc: 0,
    jcb: 0,
    view: 0,
  },
  salaryIncome: 0,
  extraIncome: 0,
  totalIncome: 0,
  net: 0,
  transferMoveTotal: 0,
  transferDirectTotal: 0,
};

function buildMonthDays(
  ym: string,
  dailyTotals: TransactionsResponse['dailyTotals']
): Array<{ date: string; day: number; expense: number; income: number }> {
  const [y, m] = ym.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const map = new Map<string, { expense: number; income: number }>();
  for (const d of dailyTotals) {
    map.set(d.date, { expense: d.expense, income: d.income });
  }
  const result: Array<{ date: string; day: number; expense: number; income: number }> = [];
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${ym}-${String(day).padStart(2, '0')}`;
    const entry = map.get(date);
    result.push({
      date,
      day,
      expense: entry?.expense ?? 0,
      income: entry?.income ?? 0,
    });
  }
  return result;
}

export const HistoryTab: React.FC<HistoryTabProps> = ({
  today,
  refreshKey,
  cardSchedules,
  swipeEnabled = true,
  onEdit,
  onChanged,
}) => {
  const currentYearMonth = today.slice(0, 7);
  const [yearMonth, setYearMonth] = useState(currentYearMonth);
  const [sourceFilter, setSourceFilter] = useState<HistoryFilter>('all');
  const [transfersOpen, setTransfersOpen] = useState(false);
  const { transactions: txCache } = useDataCache();
  const [selectedDailyDate, setSelectedDailyDate] = useState<string | null>(null);
  const [dailyPopupPos, setDailyPopupPos] = useState<{
    left: number;
    bottom: number;
    caretLeft: number;
    visible: boolean;
  } | null>(null);
  const dailyChartRef = useRef<HTMLDivElement | null>(null);
  const dailyChartScrollRef = useRef<HTMLDivElement | null>(null);
  const dailyBarRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const dailyPopupRef = useRef<HTMLDivElement | null>(null);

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
  useScrollLock(Boolean(editTransfer));

  useEffect(() => {
    setSelectedDailyDate(null);
  }, [yearMonth]);

  useLayoutEffect(() => {
    if (dailyChartScrollRef.current) {
      dailyChartScrollRef.current.scrollLeft = 0;
    }
  }, [yearMonth]);

  const updateDailyPopupPos = useCallback(() => {
    if (!selectedDailyDate) {
      setDailyPopupPos(null);
      return;
    }
    const wrapper = dailyChartRef.current;
    const scrollEl = dailyChartScrollRef.current;
    const barBtn = dailyBarRefs.current[selectedDailyDate];
    if (!wrapper || !scrollEl || !barBtn) {
      setDailyPopupPos(null);
      return;
    }
    const wrapperRect = wrapper.getBoundingClientRect();
    const scrollRect = scrollEl.getBoundingClientRect();
    const barRect = barBtn.getBoundingClientRect();
    const barCenterViewportX = barRect.left + barRect.width / 2;

    if (barCenterViewportX < scrollRect.left - 4 || barCenterViewportX > scrollRect.right + 4) {
      setDailyPopupPos({ left: 0, bottom: 0, caretLeft: 0, visible: false });
      return;
    }

    const barCenterX = barCenterViewportX - wrapperRect.left;
    const popupWidth = dailyPopupRef.current?.offsetWidth ?? 116;
    const left = Math.max(
      0,
      Math.min(Math.max(0, wrapperRect.width - popupWidth), barCenterX - popupWidth / 2)
    );
    const caretLeft = Math.max(12, Math.min(popupWidth - 12, barCenterX - left));
    const bottom = Math.round(wrapperRect.bottom - scrollRect.top + 6);
    setDailyPopupPos({ left, bottom, caretLeft, visible: true });
  }, [selectedDailyDate]);

  useLayoutEffect(() => {
    updateDailyPopupPos();
  }, [updateDailyPopupPos, yearMonth, txCache]);

  useEffect(() => {
    if (!selectedDailyDate) return;
    const handleOutside = (e: PointerEvent) => {
      if (
        dailyChartRef.current &&
        !dailyChartRef.current.contains(e.target as Node)
      ) {
        setSelectedDailyDate(null);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [selectedDailyDate]);

  useEffect(() => {
    void ensureTransactionsWindow(yearMonth, refreshKey);
  }, [yearMonth, refreshKey]);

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
    return calculateCardDueDate(trFunding, trDate || today, cardSchedules);
  }, [trFunding, trDate, today, cardSchedules]);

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

  const renderMonth = (ym: string, isCurrent: boolean) => {
    const data = txCache[ym] ?? null;
    const summary = data?.summary ?? EMPTY_SUMMARY;
    const transfers = data?.transfers ?? [];
    const monthDays = buildMonthDays(ym, data?.dailyTotals ?? []);
    const maxDailyExpense = Math.max(1, ...monthDays.map((d) => d.expense));
    const selectedDay =
      isCurrent && selectedDailyDate
        ? monthDays.find((d) => d.date === selectedDailyDate) ?? null
        : null;

    const items: TimelineItem[] = [];
    if (data) {
      for (const e of data.expenses) {
        if (sourceFilter === 'income') continue;
        if (sourceFilter !== 'all' && sourceFilter !== 'expense' && e.source !== sourceFilter) {
          continue;
        }
        items.push({ kind: 'expense', date: e.date, id: e.id, data: e });
      }
      if (sourceFilter === 'all' || sourceFilter === 'income') {
        for (const inc of data.incomes) {
          items.push({ kind: 'income', date: inc.date, id: inc.id, data: inc });
        }
      }
      for (const tr of data.transfers) {
        const matchesFilter =
          sourceFilter === 'all' ||
          (sourceFilter !== 'expense' &&
            sourceFilter !== 'income' &&
            (tr.targetWallet === sourceFilter || tr.fundingSource === sourceFilter));
        if (!matchesFilter) continue;
        items.push({ kind: 'transfer', date: tr.date, id: tr.id, data: tr });
      }
    }
    const groups = new Map<string, TimelineItem[]>();
    for (const item of items) {
      const arr = groups.get(item.date) ?? [];
      arr.push(item);
      groups.set(item.date, arr);
    }
    const groupedTimeline = Array.from(groups.entries()).sort((a, b) => b[0].localeCompare(a[0]));

    return (
      <div className="space-y-4">
        {/* Top Month Display */}
        <div className="ios-card px-4 py-2.5 text-center">
          <div className="text-sm font-bold text-[#1C1C1E] tabular-nums">
            {formatYearMonth(ym)}
          </div>
        </div>

        {/* Period Summary & Source Breakdown (always keeps identical layout even when empty) */}
        <section className="ios-card p-4 space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <button
              type="button"
              onClick={() =>
                setSourceFilter((prev) => (prev === 'expense' ? 'all' : 'expense'))
              }
              className={`rounded-[14px] p-2.5 text-center transition ${
                sourceFilter === 'expense'
                  ? 'bg-[#1C1C1E] text-white'
                  : 'ios-inset active:bg-black/[0.07]'
              }`}
            >
              <div
                className={`text-[10px] ${
                  sourceFilter === 'expense' ? 'text-neutral-300' : 'text-[#8E8E93]'
                }`}
              >
                支出合計
              </div>
              <div
                className={`text-base font-bold tabular-nums mt-0.5 ${
                  sourceFilter === 'expense' ? 'text-white' : 'text-red-600'
                }`}
              >
                {formatYen(summary.totalExpense)}
              </div>
            </button>
            <button
              type="button"
              onClick={() =>
                setSourceFilter((prev) => (prev === 'income' ? 'all' : 'income'))
              }
              className={`rounded-[14px] p-2.5 text-center transition ${
                sourceFilter === 'income'
                  ? 'bg-[#1C1C1E] text-white'
                  : 'ios-inset active:bg-black/[0.07]'
              }`}
            >
              <div
                className={`text-[10px] ${
                  sourceFilter === 'income' ? 'text-neutral-300' : 'text-[#8E8E93]'
                }`}
              >
                収入合計
              </div>
              <div
                className={`text-base font-bold tabular-nums mt-0.5 ${
                  sourceFilter === 'income' ? 'text-white' : 'text-emerald-700'
                }`}
              >
                {formatYen(summary.totalIncome)}
              </div>
            </button>
            <div className="ios-inset p-2.5">
              <div className="text-[10px] text-[#8E8E93]">収支</div>
              <div
                className={`text-base font-bold tabular-nums mt-0.5 ${
                  summary.net >= 0 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {formatYen(summary.net, true)}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center gap-4 text-[11px] text-[#8E8E93]">
            <span>
              給料{' '}
              <strong className="text-[#1C1C1E] tabular-nums">
                {formatYen(summary.salaryIncome)}
              </strong>
            </span>
            <span>
              臨時収入{' '}
              <strong className="text-[#1C1C1E] tabular-nums">
                {formatYen(summary.extraIncome)}
              </strong>
            </span>
          </div>

          {/* 6-source Expense Breakdown Grid (2 rows x 3 cols) */}
          <div className="grid grid-cols-3 gap-1.5">
            {EXPENSE_SOURCES.map((src) => {
              const active = sourceFilter === src;
              return (
                <button
                  key={src}
                  type="button"
                  onClick={() => setSourceFilter(active ? 'all' : src)}
                  className={`rounded-[12px] px-2.5 py-2 text-left transition ${
                    active
                      ? 'bg-[#1C1C1E] text-white'
                      : 'ios-inset active:bg-black/[0.07] text-[#1C1C1E]'
                  }`}
                >
                  <div
                    className={`flex items-center gap-1 text-[10px] whitespace-nowrap truncate ${
                      active ? 'text-neutral-300' : 'text-[#8E8E93]'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${SOURCE_DOT[src]}`} />
                    <span className="truncate">{SOURCE_LABELS[src]}</span>
                  </div>
                  <div className="text-xs font-bold tabular-nums mt-0.5 truncate">
                    {formatYen(summary.bySource[src])}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Transfer / Charge Cashflow Collapsible Panel (always shown even when 0) */}
          <div className="rounded-[14px] bg-[#F2F2F7]/85 overflow-hidden">
            <button
              type="button"
              disabled={transfers.length === 0}
              onClick={() => setTransfersOpen((v) => !v)}
              className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-[#3A3A3C] transition ${
                transfers.length > 0 ? 'active:bg-black/[0.05]' : ''
              }`}
            >
              <span className="font-medium whitespace-nowrap">
                PayPay・Suica 入金 ({transfers.length}件)
              </span>
              <span className="flex items-center gap-1.5 tabular-nums text-xs font-bold text-[#1C1C1E] whitespace-nowrap shrink-0">
                <span>
                  {formatYen(summary.transferMoveTotal + summary.transferDirectTotal)}
                </span>
                {transfers.length > 0 &&
                  (transfersOpen ? (
                    <ChevronUp className="w-3.5 h-3.5 text-[#8E8E93] shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-[#8E8E93] shrink-0" />
                  ))}
              </span>
            </button>

            {transfersOpen && transfers.length > 0 && (
              <div className="border-t border-black/[0.06] bg-white divide-y divide-black/[0.05]">
                {transfers.map((t) => {
                  const isDirect = t.fundingSource === 'direct';
                  const targetLabel = WALLET_LABELS[t.targetWallet];
                  const label = isDirect
                    ? `${targetLabel} 受取`
                    : `${FUNDING_SOURCE_LABELS[t.fundingSource]} → ${targetLabel}`;
                  return (
                    <button
                      key={`tr-inline-${t.id}`}
                      type="button"
                      onClick={() => openTransferEdit(t)}
                      className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 transition text-left ${
                        isDirect
                          ? 'bg-emerald-500/[0.06] active:bg-emerald-500/[0.12]'
                          : 'bg-sky-500/[0.08] active:bg-sky-500/[0.14]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-[#1C1C1E]">
                          <span className="text-[11px] text-[#8E8E93] tabular-nums shrink-0">
                            {formatDateShort(t.date)}
                          </span>
                          <span className="truncate">{label}</span>
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[#8E8E93] truncate">
                          <span className="inline-flex items-center gap-1.5 shrink-0">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${WALLET_DOT[t.targetWallet]}`}
                            />
                            <span>{isDirect ? '受取' : '残高移動'}</span>
                          </span>
                          {isCardSource(t.fundingSource) && t.dueDate && (
                            <span className="truncate">
                              {t.isSettled ? '引落済' : `${formatDateShort(t.dueDate)} 引落`}
                            </span>
                          )}
                          {t.memo && <span className="truncate">{t.memo}</span>}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-bold tabular-nums shrink-0 ${
                          isDirect ? 'text-emerald-700' : 'text-[#1C1C1E]'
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

          {/* Full-Month Daily Expense Bar Chart (includes 0-yen days, scrollable, tap popup) */}
          <div
            ref={isCurrent ? dailyChartRef : undefined}
            data-no-month-swipe="true"
            className="relative pt-2 border-t border-black/[0.05]"
          >
            <div className="text-[10px] text-[#8E8E93] mb-1.5">日別支出推移</div>

            {selectedDay && (
              <div
                ref={dailyPopupRef}
                style={
                  dailyPopupPos
                    ? {
                        left: `${dailyPopupPos.left}px`,
                        bottom: `${dailyPopupPos.bottom}px`,
                        opacity: dailyPopupPos.visible ? 1 : 0,
                      }
                    : { left: 0, bottom: '70px', opacity: 0 }
                }
                className="absolute z-20 pointer-events-none whitespace-nowrap rounded-xl bg-white/95 backdrop-blur-sm border border-black/[0.06] px-3 py-1.5 shadow-lg text-[11px] tabular-nums flex items-center gap-2"
              >
                <span className="font-semibold text-[#636366]">
                  {formatDateShort(selectedDay.date)}
                </span>
                <span className="font-bold text-[#1C1C1E]">
                  {formatYen(selectedDay.expense)}
                </span>
                {dailyPopupPos && dailyPopupPos.visible && (
                  <span
                    style={{ left: `${dailyPopupPos.caretLeft}px` }}
                    className="absolute -bottom-1 w-2 h-2 -translate-x-1/2 rotate-45 bg-white border-r border-b border-black/[0.06]"
                  />
                )}
              </div>
            )}

            <div
              key={ym}
              ref={isCurrent ? dailyChartScrollRef : undefined}
              onScroll={isCurrent ? updateDailyPopupPos : undefined}
              className="flex items-end gap-1 h-16 overflow-x-auto no-scrollbar pb-0.5"
            >
              {monthDays.map((d) => {
                const hasSelection = isCurrent && selectedDailyDate !== null;
                const isSelected = isCurrent && selectedDailyDate === d.date;
                const pct =
                  d.expense > 0 ? Math.max(12, (d.expense / maxDailyExpense) * 100) : 6;
                const barColorClass = hasSelection
                  ? isSelected
                    ? d.expense > 0
                      ? 'bg-[#1C1C1E]'
                      : 'bg-[#636366]'
                    : d.expense > 0
                      ? 'bg-black/[0.14]'
                      : 'bg-black/[0.05]'
                  : d.expense > 0
                    ? 'bg-[#1C1C1E]'
                    : 'bg-black/[0.08]';
                const labelColorClass = isSelected
                  ? 'text-[#1C1C1E] font-bold'
                  : hasSelection
                    ? 'text-[#C7C7CC]'
                    : 'text-[#AEAEB2]';
                return (
                  <button
                    key={d.date}
                    ref={
                      isCurrent
                        ? (el) => {
                            dailyBarRefs.current[d.date] = el;
                          }
                        : undefined
                    }
                    type="button"
                    onClick={() =>
                      setSelectedDailyDate((prev) => (prev === d.date ? null : d.date))
                    }
                    className="w-5 shrink-0 flex flex-col items-center h-full justify-end active:opacity-70 transition"
                    aria-label={`${formatDateShort(d.date)} ${formatYen(d.expense)}`}
                  >
                    <div className="flex-1 flex items-end w-full">
                      <div
                        className={`w-full rounded-t-[3px] transition-colors ${barColorClass}`}
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                    <span className={`text-[9px] mt-0.5 tabular-nums leading-none ${labelColorClass}`}>
                      {d.day}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Timeline List */}
        {!data ? (
          <div className="ios-card p-8 text-center text-sm text-[#8E8E93]">読み込み中...</div>
        ) : groupedTimeline.length === 0 ? (
          <div className="ios-card p-8 text-center">
            <p className="text-sm text-[#636366]">
              {sourceFilter !== 'all'
                ? '該当する記録はありません'
                : 'この期間の記録はまだありません'}
            </p>
            <p className="text-xs text-[#AEAEB2] mt-1">
              {sourceFilter !== 'all'
                ? '上のフィルタをタップすると解除できます'
                : '下の「＋」ボタンから記録できます'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {groupedTimeline.map(([dateStr, dayItems]) => {
              const dayExpense = dayItems
                .filter((i): i is Extract<TimelineItem, { kind: 'expense' }> => i.kind === 'expense')
                .reduce((s, i) => s + i.data.amount, 0);
              const dayIncome = dayItems
                .filter((i): i is Extract<TimelineItem, { kind: 'income' }> => i.kind === 'income')
                .reduce((s, i) => s + i.data.amount, 0);
              const dayTransferMove = dayItems
                .filter(
                  (i): i is Extract<TimelineItem, { kind: 'transfer' }> =>
                    i.kind === 'transfer' && i.data.fundingSource !== 'direct'
                )
                .reduce((s, i) => s + i.data.amount, 0);
              const dayTransferDirect = dayItems
                .filter(
                  (i): i is Extract<TimelineItem, { kind: 'transfer' }> =>
                    i.kind === 'transfer' && i.data.fundingSource === 'direct'
                )
                .reduce((s, i) => s + i.data.amount, 0);

              return (
                <div key={dateStr} className="ios-card overflow-hidden">
                  <div className="px-4 py-2 bg-[#F2F2F7]/55 border-b border-black/[0.05] flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#3A3A3C]">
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
                          受取 {formatYen(dayTransferDirect, true)}
                        </span>
                      )}
                      {dayTransferMove > 0 && (
                        <span className="text-[#8E8E93] font-medium">
                          移動 {formatYen(dayTransferMove)}
                        </span>
                      )}
                      {dayExpense > 0 && (
                        <span className="text-red-600 font-medium">-{formatYen(dayExpense)}</span>
                      )}
                    </div>
                  </div>

                  <div className="divide-y divide-black/[0.05]">
                    {dayItems.map((item) => {
                      if (item.kind === 'expense') {
                        const e = item.data;
                        const isNextHold =
                          isCardSource(e.source) &&
                          Boolean(e.dueDate) &&
                          !e.isSettled &&
                          e.dueDate! <= getNextCardPaymentDate(e.source, today, cardSchedules);
                        return (
                          <button
                            key={`e-${e.id}`}
                            type="button"
                            onClick={() => onEdit({ kind: 'expense', item: e })}
                            className="w-full px-4 py-3 flex items-center justify-between gap-3 active:bg-black/[0.03] transition text-left"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-medium text-[#1C1C1E] truncate">
                                {e.name}
                              </div>
                              <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[#8E8E93] truncate">
                                <span className="inline-flex items-center gap-1.5 shrink-0">
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${SOURCE_DOT[e.source]}`}
                                  />
                                  <span>{SOURCE_LABELS[e.source]}</span>
                                </span>
                                {isCardSource(e.source) && e.dueDate && (
                                  <span
                                    className={`shrink-0 ${
                                      e.isSettled
                                        ? 'text-[#AEAEB2]'
                                        : isNextHold
                                          ? 'text-amber-700 font-medium'
                                          : 'text-[#8E8E93]'
                                    }`}
                                  >
                                    {e.isSettled
                                      ? '引落済'
                                      : `${formatDateShort(e.dueDate)} 引落`}
                                  </span>
                                )}
                                {e.memo && <span className="truncate">{e.memo}</span>}
                              </div>
                            </div>
                            <div className="text-sm font-bold tabular-nums text-[#1C1C1E] shrink-0">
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
                          ? `${targetLabel} 受取`
                          : `${FUNDING_SOURCE_LABELS[t.fundingSource]} → ${targetLabel} チャージ`;
                        const isNextHold =
                          isCardSource(t.fundingSource) &&
                          Boolean(t.dueDate) &&
                          !t.isSettled &&
                          t.dueDate! <= getNextCardPaymentDate(t.fundingSource, today, cardSchedules);

                        return (
                          <button
                            key={`t-${t.id}`}
                            type="button"
                            onClick={() => openTransferEdit(t)}
                            className={`w-full px-4 py-3 flex items-center justify-between gap-3 transition text-left ${
                              isDirect
                                ? 'bg-emerald-500/[0.06] active:bg-emerald-500/[0.12]'
                                : 'bg-sky-500/[0.08] active:bg-sky-500/[0.14]'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-medium text-[#1C1C1E] truncate">
                                {title}
                              </div>
                              <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[#8E8E93] truncate">
                                <span className="inline-flex items-center gap-1.5 shrink-0">
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${WALLET_DOT[t.targetWallet]}`}
                                  />
                                  <span>{isDirect ? '受取' : '残高移動'}</span>
                                </span>
                                {isCardSource(t.fundingSource) && t.dueDate && (
                                  <span
                                    className={`shrink-0 ${
                                      t.isSettled
                                        ? 'text-[#AEAEB2]'
                                        : isNextHold
                                          ? 'text-amber-700 font-medium'
                                          : 'text-[#8E8E93]'
                                    }`}
                                  >
                                    {t.isSettled
                                      ? '引落済'
                                      : `${formatDateShort(t.dueDate)} 引落`}
                                  </span>
                                )}
                                {t.memo && <span className="truncate">{t.memo}</span>}
                              </div>
                            </div>
                            <div
                              className={`text-sm font-bold tabular-nums shrink-0 ${
                                isDirect ? 'text-emerald-700' : 'text-[#636366]'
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
                          className="w-full px-4 py-3 flex items-center justify-between gap-3 bg-emerald-500/[0.06] active:bg-emerald-500/[0.12] transition text-left"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium text-[#1C1C1E] truncate">
                              {inc.name}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[#8E8E93] truncate">
                              <span className="inline-flex items-center gap-1.5 shrink-0">
                                <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-neutral-500" />
                                <span>
                                  {inc.category === 'salary' ? '給料枠' : '臨時収入枠'}
                                </span>
                              </span>
                              {inc.memo && (
                                <span className="truncate">{formatIncomeMemo(inc.memo)}</span>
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

        {data && (data.settlements.length > 0 || data.adjustments.length > 0) && (
          <section className="ios-card p-4 space-y-2">
            <div className="text-xs font-semibold text-[#8E8E93]">
              この期間のカード精算・残高調整
            </div>
            <div className="space-y-1.5">
              {data.settlements.map((s) => (
                <div
                  key={`s-${s.id}`}
                  className="flex items-center justify-between text-xs ios-inset px-3 py-2"
                >
                  <div className="flex items-center gap-2 text-[#3A3A3C]">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                    <span>
                      {formatDateShort(s.settlementDate)} {SOURCE_LABELS[s.cardSource]} 精算
                      <span className="text-[10px] text-[#8E8E93] ml-1">
                        ({s.mode === 'auto' ? '自動' : '手動'})
                      </span>
                    </span>
                  </div>
                  <span className="font-bold tabular-nums text-[#1C1C1E]">
                    {formatYen(s.amount)}
                  </span>
                </div>
              ))}
              {data.adjustments.map((a) => (
                <div
                  key={`a-${a.id}`}
                  className="flex items-center justify-between gap-2 text-xs ios-inset px-3 py-2"
                >
                  <div className="flex items-center gap-2 text-[#3A3A3C] min-w-0">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${WALLET_DOT[a.wallet]}`} />
                    <span className="truncate">
                      {formatDateShort(a.date)} {WALLET_LABELS[a.wallet]} {a.note || '残高合わせ'}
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
      </div>
    );
  };

  return (
    <div className="pb-16">
      <MonthSwipeDeck
        yearMonth={yearMonth}
        enabled={swipeEnabled && !editTransfer}
        onChangeYearMonth={setYearMonth}
        renderMonth={renderMonth}
      />

      {/* Transfer Edit Modal */}
      {editTransfer && (
        <div
          className="animate-ios-fade fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditTransfer(null);
          }}
        >
          <form
            onSubmit={handleSaveTransfer}
            className="animate-ios-sheet w-full max-w-md rounded-t-[28px] sm:rounded-[22px] bg-white p-5 pt-3 space-y-3.5 shadow-xl max-h-[calc(92dvh-env(safe-area-inset-top))] overflow-y-auto overscroll-contain safe-bottom"
          >
            <div className="w-9 h-1 rounded-full bg-black/15 mx-auto mb-2 sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1C1C1E]">入金・チャージを編集</h3>
              <button
                type="button"
                onClick={() => setEditTransfer(null)}
                className="w-8 h-8 rounded-full bg-black/[0.05] active:bg-black/[0.1] flex items-center justify-center text-[#8E8E93]"
                aria-label="閉じる"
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
                className={`py-2.5 rounded-[12px] text-xs font-semibold border transition ${
                  trWallet === 'paypay'
                    ? 'bg-rose-50 text-rose-700 border-rose-400'
                    : 'bg-[#F2F2F7]/75 text-[#636366] border-transparent'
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
                className={`py-2.5 rounded-[12px] text-xs font-semibold border transition ${
                  trWallet === 'suica'
                    ? 'bg-lime-50 text-lime-800 border-lime-500'
                    : 'bg-[#F2F2F7]/75 text-[#636366] border-transparent'
                }`}
              >
                Suica
              </button>
            </div>

            <div>
              <label className="block text-xs text-[#8E8E93] mb-1">入金元・方法</label>
              <div className="flex flex-wrap gap-1.5">
                {transferFundingOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setTrFunding(opt.id);
                      setTrDueDate('');
                    }}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium transition ${
                      trFunding === opt.id
                        ? 'bg-[#1C1C1E] text-white'
                        : 'bg-[#F2F2F7] text-[#3A3A3C]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#8E8E93] mb-1">金額（円）</label>
              <input
                type="text"
                inputMode="numeric"
                value={trAmountStr}
                onChange={(e) => setTrAmountStr(e.target.value.replace(/[^\d]/g, ''))}
                className="w-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent focus:border-[#1C1C1E] focus:bg-white px-3 py-2.5 text-lg font-bold tabular-nums text-[#1C1C1E] outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="min-w-0">
                <label className="block text-xs text-[#8E8E93] mb-1">日付</label>
                <input
                  type="date"
                  value={trDate}
                  onChange={(e) => setTrDate(e.target.value)}
                  className="block w-full min-w-0 max-w-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent px-3 py-2 text-xs text-[#1C1C1E]"
                />
              </div>
              {isCardSource(trFunding) && (
                <div className="min-w-0">
                  <label className="block text-xs text-[#8E8E93] mb-1">引き落とし日</label>
                  <input
                    type="date"
                    value={effectiveTrDueDate ?? ''}
                    onChange={(e) => setTrDueDate(e.target.value)}
                    className="block w-full min-w-0 max-w-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent px-3 py-2 text-xs text-[#1C1C1E]"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs text-[#8E8E93] mb-1">メモ（任意）</label>
              <input
                type="text"
                value={trMemo}
                onChange={(e) => setTrMemo(e.target.value)}
                className="w-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent focus:border-[#1C1C1E] focus:bg-white px-3 py-2 text-xs text-[#1C1C1E] placeholder:text-[#AEAEB2] outline-none"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleDeleteTransfer}
                disabled={trSubmitting}
                className="px-4 py-3 rounded-[14px] bg-red-50 text-red-600 active:bg-red-100 flex items-center justify-center transition"
                aria-label="削除"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="submit"
                disabled={trSubmitting}
                className="flex-1 py-3 rounded-[14px] bg-[#1C1C1E] active:opacity-80 text-white font-semibold text-sm transition disabled:opacity-40"
              >
                {trSubmitting ? '保存中...' : '変更を保存'}
              </button>
            </div>
          </form>
        </div>
      )}
      <FloatingMonthBar
        yearMonth={yearMonth}
        currentYearMonth={currentYearMonth}
        onChangeYearMonth={setYearMonth}
      />
    </div>
  );
};
