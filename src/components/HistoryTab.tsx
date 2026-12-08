import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  RefreshCw,
  Scale,
} from 'lucide-react';
import {
  EXPENSE_SOURCES,
  SOURCE_LABELS,
  type Expense,
  type ExpenseSource,
  type Income,
} from '../../shared/types';
import { addDays, getNextCardPaymentDate } from '../../shared/holidays';
import { api, type TransactionsResponse } from '../lib/api';
import { formatDateFull, formatDateShort, formatYearMonth, formatYen, shiftYearMonth } from '../lib/format';
import type { EntryEditTarget } from './QuickEntryModal';

interface HistoryTabProps {
  today: string;
  refreshKey: number;
  onEdit: (target: EntryEditTarget) => void;
}

const SOURCE_BADGE: Record<ExpenseSource, string> = {
  cash: 'bg-neutral-100 text-neutral-700 border-neutral-200',
  smbc: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  jcb: 'bg-blue-50 text-blue-700 border-blue-200',
  view: 'bg-purple-50 text-purple-700 border-purple-200',
};

type TimelineItem =
  | { kind: 'expense'; date: string; id: number; data: Expense }
  | { kind: 'income'; date: string; id: number; data: Income };

export const HistoryTab: React.FC<HistoryTabProps> = ({ today, refreshKey, onEdit }) => {
  const [view, setView] = useState<'daily' | 'weekly' | 'monthly'>('monthly');
  const [anchorDate, setAnchorDate] = useState(today);
  const [sourceFilter, setSourceFilter] = useState<'all' | ExpenseSource>('all');
  const [txData, setTxData] = useState<TransactionsResponse | null>(null);
  const [loading, setLoading] = useState(false);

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
          <div className="text-sm font-bold text-neutral-900 tabular-nums">{periodLabel || '...'}</div>
          {anchorDate !== today && (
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
                給料: <strong className="text-neutral-800 tabular-nums">{formatYen(txData.summary.salaryIncome)}</strong>
              </span>
              <span>/</span>
              <span>
                臨時収入: <strong className="text-neutral-800 tabular-nums">{formatYen(txData.summary.extraIncome)}</strong>
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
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
                  <div className={`text-[10px] ${active ? 'text-neutral-300' : 'text-neutral-500'}`}>
                    {SOURCE_LABELS[src]}
                  </div>
                  <div className="text-xs font-bold tabular-nums mt-0.5">
                    {formatYen(txData.summary.bySource[src])}
                  </div>
                </button>
              );
            })}
          </div>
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

            return (
              <div
                key={dateStr}
                className="rounded-2xl bg-white border border-neutral-200 overflow-hidden"
              >
                <div className="px-3.5 py-2 bg-[#f6f7f9] border-b border-neutral-100 flex items-center justify-between text-xs">
                  <span className="font-semibold text-neutral-700">{formatDateShort(dateStr)}</span>
                  <div className="flex items-center gap-2.5 tabular-nums text-[11px]">
                    {dayIncome > 0 && (
                      <span className="text-emerald-700 font-medium">{formatYen(dayIncome, true)}</span>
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
                              {e.source !== 'cash' && e.dueDate && (() => {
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
                className="flex items-center justify-between text-xs bg-[#f6f7f9] rounded-xl px-3 py-2"
              >
                <div className="flex items-center gap-2 text-neutral-700">
                  <Scale className="w-3.5 h-3.5 text-neutral-500" />
                  <span>
                    {formatDateShort(a.date)} {a.note || '残高合わせ'}
                  </span>
                </div>
                <span
                  className={`font-bold tabular-nums ${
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
