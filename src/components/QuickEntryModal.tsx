import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronDown, ChevronUp, CreditCard, Link2, Trash2, Wallet, X } from 'lucide-react';
import {
  CARD_DEFINITIONS,
  CARD_SOURCES,
  EXPENSE_SOURCES,
  isCardSource,
  SOURCE_LABELS,
  WALLET_SOURCES,
  type Expense,
  type ExpenseSource,
  type Income,
  type IncomeCategory,
  type PlannedSalary,
  type QuickPreset,
} from '../../shared/types';
import { calculateCardDueDate } from '../../shared/holidays';
import { formatDateShort, formatYen } from '../lib/format';
import { api } from '../lib/api';

export type EntryEditTarget =
  | { kind: 'expense'; item: Expense }
  | { kind: 'income'; item: Income }
  | null;

interface QuickEntryModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  today: string;
  defaultExpenseSource: ExpenseSource;
  presets: QuickPreset[];
  recentNames: { expense: string[]; income: string[] };
  unconfirmedPlannedSalaries: PlannedSalary[];
  initialTab?: 'expense' | 'income';
  editTarget?: EntryEditTarget;
}

const SOURCE_STYLE: Record<ExpenseSource, { active: string; dot: string }> = {
  cash: {
    active: 'bg-neutral-900 text-white border-neutral-900 font-semibold',
    dot: 'bg-neutral-400',
  },
  paypay: {
    active: 'bg-rose-50 text-rose-800 border-rose-500 font-semibold',
    dot: 'bg-rose-500',
  },
  suica: {
    active: 'bg-lime-50 text-lime-800 border-lime-500 font-semibold',
    dot: 'bg-lime-600',
  },
  smbc: {
    active: 'bg-emerald-50 text-emerald-800 border-emerald-500 font-semibold',
    dot: 'bg-emerald-500',
  },
  jcb: {
    active: 'bg-blue-50 text-blue-800 border-blue-500 font-semibold',
    dot: 'bg-blue-500',
  },
  view: {
    active: 'bg-purple-50 text-purple-800 border-purple-500 font-semibold',
    dot: 'bg-purple-500',
  },
};

export const QuickEntryModal: React.FC<QuickEntryModalProps> = ({
  open,
  onClose,
  onSaved,
  today,
  defaultExpenseSource,
  presets,
  recentNames,
  unconfirmedPlannedSalaries,
  initialTab = 'expense',
  editTarget = null,
}) => {
  const [tab, setTab] = useState<'expense' | 'income'>(initialTab);
  const [amountStr, setAmountStr] = useState('');
  const [name, setName] = useState('');
  const [source, setSource] = useState<ExpenseSource>(defaultExpenseSource);
  const [incomeCategory, setIncomeCategory] = useState<IncomeCategory>('salary');
  const [date, setDate] = useState(today);
  const [customDueDate, setCustomDueDate] = useState('');
  const [memo, setMemo] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkedPlannedId, setLinkedPlannedId] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editTarget?.kind === 'expense') {
      setTab('expense');
      setAmountStr(String(editTarget.item.amount));
      setName(editTarget.item.name);
      setSource(editTarget.item.source);
      setDate(editTarget.item.date);
      setCustomDueDate(editTarget.item.dueDate ?? '');
      setMemo(editTarget.item.memo ?? '');
      setShowAdvanced(Boolean(editTarget.item.memo));
    } else if (editTarget?.kind === 'income') {
      setTab('income');
      setAmountStr(String(editTarget.item.amount));
      setName(editTarget.item.name);
      setIncomeCategory(editTarget.item.category);
      setDate(editTarget.item.date);
      setCustomDueDate('');
      setMemo(editTarget.item.memo ?? '');
      setShowAdvanced(Boolean(editTarget.item.memo));
    } else {
      setTab(initialTab);
      setAmountStr('');
      setName('');
      setSource(defaultExpenseSource);
      setIncomeCategory('salary');
      setDate(today);
      setCustomDueDate('');
      setMemo('');
      setShowAdvanced(false);
      setLinkedPlannedId(null);
    }
  }, [open, editTarget, initialTab, defaultExpenseSource, today]);

  const unconfirmedPlanned = useMemo(() => {
    if (editTarget || tab !== 'income' || incomeCategory !== 'salary') return [];
    const ym = (date || today).slice(0, 7);
    return unconfirmedPlannedSalaries.filter((ps) => ps.yearMonth === ym);
  }, [editTarget, tab, incomeCategory, date, today, unconfirmedPlannedSalaries]);

  useEffect(() => {
    if (linkedPlannedId !== null && !unconfirmedPlanned.some((ps) => ps.id === linkedPlannedId)) {
      setLinkedPlannedId(null);
    }
  }, [unconfirmedPlanned, linkedPlannedId]);

  const parsedAmount = useMemo(() => {
    const cleaned = amountStr.replace(/[^\d]/g, '');
    return cleaned ? Number(cleaned) : 0;
  }, [amountStr]);

  const autoDueDate = useMemo(() => {
    if (!isCardSource(source)) return null;
    return calculateCardDueDate(source, date || today);
  }, [source, date, today]);

  const effectiveDueDate = customDueDate || autoDueDate;

  const filteredPresets = useMemo(
    () => presets.filter((p) => p.kind === tab),
    [presets, tab]
  );

  const quickAddAmount = (delta: number) => {
    setAmountStr(String(parsedAmount + delta));
  };

  const applyPreset = (p: QuickPreset) => {
    setName(p.name);
    if (p.amount) setAmountStr(String(p.amount));
    if (p.kind === 'expense' && EXPENSE_SOURCES.includes(p.source as ExpenseSource)) {
      setSource(p.source as ExpenseSource);
      setCustomDueDate('');
    }
    if (p.kind === 'income' && (p.source === 'salary' || p.source === 'extra')) {
      setIncomeCategory(p.source);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsedAmount || parsedAmount <= 0) {
      setError('金額を入力してください');
      return;
    }
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('名前を入力してください');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      if (tab === 'expense') {
        const payload = {
          name: trimmedName,
          amount: parsedAmount,
          source,
          date: date || today,
          dueDate: isCardSource(source) ? effectiveDueDate : null,
          memo: memo.trim() || null,
        };
        if (editTarget?.kind === 'expense') {
          await api.updateExpense(editTarget.item.id, payload);
        } else {
          await api.createExpense(payload);
        }
      } else {
        if (!editTarget && incomeCategory === 'salary' && linkedPlannedId) {
          await api.confirmPlannedSalary(linkedPlannedId, {
            actualAmount: parsedAmount,
            date: date || today,
            name: trimmedName,
          });
        } else {
          const payload = {
            category: incomeCategory,
            name: trimmedName,
            amount: parsedAmount,
            date: date || today,
            memo: memo.trim() || null,
          };
          if (editTarget?.kind === 'income') {
            await api.updateIncome(editTarget.item.id, payload);
          } else {
            await api.createIncome(payload);
          }
        }
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存に失敗しました');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!editTarget) return;
    if (!window.confirm('この記録を削除しますか？')) return;
    setSubmitting(true);
    try {
      if (editTarget.kind === 'expense') {
        await api.deleteExpense(editTarget.item.id);
      } else {
        await api.deleteIncome(editTarget.item.id);
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '削除に失敗しました');
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  const isEditing = Boolean(editTarget);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-white border border-neutral-200 shadow-xl max-h-[calc(92dvh-env(safe-area-inset-top))] overflow-y-auto overscroll-contain safe-bottom">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur px-5 pt-3 pb-3 border-b border-neutral-100">
          <div className="w-10 h-1 rounded-full bg-neutral-200 mx-auto mb-3 sm:hidden" />
          <div className="flex items-center justify-between gap-3">
            {!isEditing ? (
              <div className="grid grid-cols-2 bg-neutral-100 p-1 rounded-xl flex-1">
                <button
                  type="button"
                  onClick={() => setTab('expense')}
                  className={`py-2 rounded-lg text-sm font-semibold transition ${
                    tab === 'expense'
                      ? 'bg-white text-neutral-900 shadow-xs'
                      : 'text-neutral-500 hover:text-neutral-800'
                  }`}
                >
                  支出を記録
                </button>
                <button
                  type="button"
                  onClick={() => setTab('income')}
                  className={`py-2 rounded-lg text-sm font-semibold transition ${
                    tab === 'income'
                      ? 'bg-white text-neutral-900 shadow-xs'
                      : 'text-neutral-500 hover:text-neutral-800'
                  }`}
                >
                  収入を記録
                </button>
              </div>
            ) : (
              <h2 className="text-base font-bold text-neutral-900">
                {tab === 'expense' ? '支出を編集' : '収入を編集'}
              </h2>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg bg-neutral-100 text-neutral-500 hover:text-neutral-900"
              aria-label="閉じる"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
              {error}
            </div>
          )}

          {/* Amount Input */}
          <div>
            <label className="block text-xs text-neutral-500 mb-1.5">金額（円）</label>
            <div className="relative flex items-center bg-[#f6f7f9] border border-neutral-200 focus-within:border-neutral-900 focus-within:bg-white rounded-xl px-4 py-3 transition">
              <span className="text-2xl font-bold text-neutral-400 mr-2">¥</span>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoFocus={!isEditing}
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="0"
                className="w-full bg-transparent text-3xl font-bold tabular-nums text-neutral-900 outline-none placeholder:text-neutral-300"
              />
              {amountStr && (
                <button
                  type="button"
                  onClick={() => setAmountStr('')}
                  className="text-xs px-2 py-1 rounded-md bg-neutral-200 text-neutral-600 hover:text-neutral-900"
                >
                  クリア
                </button>
              )}
            </div>
            <div className="flex gap-1.5 mt-2 overflow-x-auto no-scrollbar">
              {[100, 500, 1000, 3000, 5000, 10000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => quickAddAmount(v)}
                  className="shrink-0 px-2.5 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-xs text-neutral-700 tabular-nums"
                >
                  +{v.toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          {/* Source / Income Category */}
          {tab === 'expense' ? (
            <div className="space-y-2">
              <label className="block text-xs text-neutral-500">
                財源（現金・電子マネー / クレカ）
              </label>
              <div className="grid grid-cols-2 gap-2">
                {WALLET_SOURCES.flatMap((walletSrc, idx) => [walletSrc, CARD_SOURCES[idx]]).map(
                  (src) => {
                    const active = source === src;
                    const style = SOURCE_STYLE[src];
                    const isCard = isCardSource(src);
                    return (
                      <button
                        key={src}
                        type="button"
                        onClick={() => {
                          setSource(src);
                          setCustomDueDate('');
                        }}
                        className={`flex items-center justify-between gap-1 px-2.5 py-2.5 rounded-xl border text-xs whitespace-nowrap transition ${
                          active
                            ? style.active
                            : 'bg-white border-neutral-200 text-neutral-700 hover:border-neutral-300'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${style.dot}`} />
                          <span className="whitespace-nowrap">{SOURCE_LABELS[src]}</span>
                        </span>
                        {isCard ? (
                          <span className="text-[10px] opacity-70 whitespace-nowrap shrink-0 tabular-nums">
                            {CARD_DEFINITIONS[src].paymentDay}日
                          </span>
                        ) : (
                          <Wallet className="w-3.5 h-3.5 opacity-50 shrink-0" />
                        )}
                      </button>
                    );
                  }
                )}
              </div>
              {isCardSource(source) ? (
                effectiveDueDate && (
                  <div className="flex items-center gap-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                    <CreditCard className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                    <span>
                      買付余力から即時控除 → <strong>{formatDateShort(effectiveDueDate)}</strong> に自動精算
                    </span>
                  </div>
                )
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] text-neutral-600 bg-[#f6f7f9] border border-neutral-200/70 rounded-xl px-3 py-1.5">
                  <Wallet className="w-3.5 h-3.5 shrink-0 text-neutral-500" />
                  <span>{SOURCE_LABELS[source]}残高から即時減算されます</span>
                </div>
              )}
            </div>
          ) : (
            <div>
              <label className="block text-xs text-neutral-500 mb-1.5">収入枠（統一の現金残高へ加算）</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIncomeCategory('salary')}
                  className={`py-2.5 px-3 rounded-xl border text-sm font-semibold transition ${
                    incomeCategory === 'salary'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-500'
                      : 'bg-white border-neutral-200 text-neutral-700'
                  }`}
                >
                  給料枠
                </button>
                <button
                  type="button"
                  onClick={() => setIncomeCategory('extra')}
                  className={`py-2.5 px-3 rounded-xl border text-sm font-semibold transition ${
                    incomeCategory === 'extra'
                      ? 'bg-blue-50 text-blue-800 border-blue-500'
                      : 'bg-white border-neutral-200 text-neutral-700'
                  }`}
                >
                  臨時収入枠
                </button>
              </div>

              {!isEditing && incomeCategory === 'salary' && unconfirmedPlanned.length > 0 && (
                <div className="mt-2.5 p-3 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800">
                    <Link2 className="w-3.5 h-3.5" />
                    <span>給料予定と紐付けて確定（二重計上を防止）</span>
                  </div>
                  <p className="text-[10px] text-emerald-900/70">
                    23日以前でも、対応する給料予定を選ぶと見込枠から確定へ切り替わり重複しません。
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLinkedPlannedId(null)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] border transition ${
                        linkedPlannedId === null
                          ? 'bg-neutral-900 text-white border-neutral-900 font-semibold'
                          : 'bg-white text-neutral-700 border-neutral-200'
                      }`}
                    >
                      紐付けない
                    </button>
                    {unconfirmedPlanned.map((ps) => {
                      const active = linkedPlannedId === ps.id;
                      return (
                        <button
                          key={ps.id}
                          type="button"
                          onClick={() => {
                            setLinkedPlannedId(ps.id);
                            setName(ps.label);
                            if (!amountStr) setAmountStr(String(ps.estimatedAmount));
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] border tabular-nums transition ${
                            active
                              ? 'bg-emerald-600 text-white border-emerald-600 font-semibold'
                              : 'bg-white text-emerald-800 border-emerald-200 hover:border-emerald-400'
                          }`}
                        >
                          {ps.label} ({formatYen(ps.estimatedAmount)})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Name Input */}
          <div>
            <label className="block text-xs text-neutral-500 mb-1.5">名前</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tab === 'expense' ? '例: コンビニ、昼食、Amazon' : '例: バイト給料、メルカリ売上'}
              className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 focus:border-neutral-900 focus:bg-white px-3.5 py-2.5 text-sm text-neutral-900 outline-none placeholder:text-neutral-400"
            />

            {filteredPresets.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {filteredPresets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className="px-2.5 py-1 rounded-full bg-neutral-100 hover:bg-neutral-200 text-xs text-neutral-700 transition"
                  >
                    {p.name}
                    {p.amount ? ` ¥${p.amount.toLocaleString()}` : ''}
                  </button>
                ))}
              </div>
            )}

            {(tab === 'expense' ? recentNames.expense : recentNames.income).length > 0 && (
              <div className="flex items-center gap-1.5 mt-2 overflow-x-auto no-scrollbar">
                <span className="text-[10px] text-neutral-400 shrink-0">履歴:</span>
                {(tab === 'expense' ? recentNames.expense : recentNames.income).slice(0, 8).map((rn) => (
                  <button
                    key={rn}
                    type="button"
                    onClick={() => setName(rn)}
                    className="shrink-0 px-2 py-0.5 rounded-md bg-white text-[11px] text-neutral-600 hover:text-neutral-900 border border-neutral-200"
                  >
                    {rn}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Collapsible Date / Custom Due Date / Memo */}
          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex items-center gap-1.5 text-xs text-neutral-500 hover:text-neutral-900"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>日付: {formatDateShort(date)}</span>
              {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {showAdvanced && (
              <div className="mt-2.5 space-y-3 p-3 rounded-xl bg-[#f6f7f9] border border-neutral-200">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <label className="block text-[11px] text-neutral-500 mb-1">日付</label>
                    <input
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="block w-full min-w-0 max-w-full rounded-lg bg-white border border-neutral-200 px-3 py-2 text-xs text-neutral-900"
                    />
                  </div>
                  {tab === 'expense' && isCardSource(source) && (
                    <div className="min-w-0">
                      <label className="block text-[11px] text-neutral-500 mb-1">引き落とし日（変更可）</label>
                      <input
                        type="date"
                        value={effectiveDueDate ?? ''}
                        onChange={(e) => setCustomDueDate(e.target.value)}
                        className="block w-full min-w-0 max-w-full rounded-lg bg-white border border-neutral-200 px-3 py-2 text-xs text-neutral-900"
                      />
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <label className="block text-[11px] text-neutral-500 mb-1">メモ（任意）</label>
                  <input
                    type="text"
                    value={memo}
                    onChange={(e) => setMemo(e.target.value)}
                    placeholder="備考があれば入力"
                    className="block w-full min-w-0 rounded-lg bg-white border border-neutral-200 px-3 py-2 text-xs text-neutral-900"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Submit & Delete */}
          <div className="flex gap-2 pt-1 pb-2">
            {isEditing && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={submitting}
                className="px-4 py-3.5 rounded-xl bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 flex items-center justify-center"
                aria-label="削除"
              >
                <Trash2 className="w-5 h-5" />
              </button>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-3.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-sm transition active:scale-[0.98] disabled:opacity-40"
            >
              {submitting
                ? '保存中...'
                : isEditing
                  ? '変更を保存'
                  : tab === 'expense'
                    ? `支出を記録${parsedAmount ? `（余力 -${formatYen(parsedAmount)}）` : ''}`
                    : `収入を記録${parsedAmount ? `（現金残高 +${formatYen(parsedAmount)}）` : ''}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
