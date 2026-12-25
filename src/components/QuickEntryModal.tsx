import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronDown, Link2, Trash2, Wallet, X } from 'lucide-react';
import {
  CARD_DEFINITIONS,
  CARD_SOURCES,
  EXPENSE_SOURCES,
  isCardSource,
  SOURCE_LABELS,
  WALLET_SOURCES,
  type CardSchedules,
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
import { useScrollLock } from '../lib/useScrollLock';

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
  cardSchedules?: CardSchedules;
  presets: QuickPreset[];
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
  cardSchedules,
  presets,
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
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkedPlannedId, setLinkedPlannedId] = useState<number | null>(null);
  useScrollLock(open);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editTarget?.kind === 'expense') {
      setTab('expense');
      setAmountStr(String(editTarget.item.amount));
      setName(editTarget.item.name);
      setSource(editTarget.item.source);
      setDate(editTarget.item.date);
    } else if (editTarget?.kind === 'income') {
      setTab('income');
      setAmountStr(String(editTarget.item.amount));
      setName(editTarget.item.name);
      setIncomeCategory(editTarget.item.category);
      setDate(editTarget.item.date);
    } else {
      setTab(initialTab);
      setAmountStr('');
      setName('');
      setSource(defaultExpenseSource);
      setIncomeCategory('salary');
      setDate(today);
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

  const expensePresets = useMemo(
    () => presets.filter((p) => p.kind === 'expense'),
    [presets]
  );

  const incomePresets = useMemo(
    () => presets.filter((p) => p.kind === 'income'),
    [presets]
  );

  const applyPreset = (p: QuickPreset) => {
    setName(p.name);
    if (p.amount) setAmountStr(String(p.amount));
    if (p.kind === 'expense' && EXPENSE_SOURCES.includes(p.source as ExpenseSource)) {
      setSource(p.source as ExpenseSource);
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
        const effectiveDate = date || today;
        const dueDate = !isCardSource(source)
          ? null
          : editTarget?.kind === 'expense' &&
              editTarget.item.source === source &&
              editTarget.item.date === effectiveDate
            ? editTarget.item.dueDate
            : calculateCardDueDate(source, effectiveDate, cardSchedules);
        const payload = {
          name: trimmedName,
          amount: parsedAmount,
          source,
          date: effectiveDate,
          dueDate,
          memo: editTarget?.kind === 'expense' ? (editTarget.item.memo ?? null) : null,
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
            memo: editTarget?.kind === 'income' ? (editTarget.item.memo ?? null) : null,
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

  const renderPanelContent = (kind: 'expense' | 'income', isSizer = false) => {
    const panelPresets = kind === 'expense' ? expensePresets : incomePresets;
    return (
      <>
        {!isSizer && error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
            {error}
          </div>
        )}

        {/* 1. 日付（左上・塗りつぶしなし・1タップでカレンダー表示） */}
        <div className="flex items-center">
          <label className="relative inline-flex items-center gap-1.5 py-0.5 text-xs text-neutral-600 hover:text-neutral-900 cursor-pointer select-none overflow-hidden">
            <Calendar className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
            <span className="font-medium tabular-nums">{formatDateShort(date)}</span>
            <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
            <input
              type="date"
              value={date}
              disabled={isSizer}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
              onClick={(e) => {
                try {
                  (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
                } catch {
                  // iOS Safari opens date picker natively
                }
              }}
              aria-label="日付を選択"
              style={{ minHeight: 0 }}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </label>
        </div>

        {/* 2. プリセット & 名称 */}
        {panelPresets.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {panelPresets.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={isSizer}
                onClick={() => applyPreset(p)}
                className="px-2.5 py-1 rounded-full bg-neutral-100 hover:bg-neutral-200 text-xs text-neutral-700 transition"
              >
                {p.name}
                {p.amount ? ` ¥${p.amount.toLocaleString()}` : ''}
              </button>
            ))}
          </div>
        )}

        <input
          type="text"
          value={name}
          disabled={isSizer}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(e) => setName(e.target.value)}
          placeholder={
            kind === 'expense' ? '名称（例: コンビニ、昼食、Amazon）' : '名称（例: バイト給料、メルカリ売上）'
          }
          className="w-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent focus:border-[#1C1C1E] focus:bg-white px-3.5 py-2.5 text-sm text-[#1C1C1E] outline-none placeholder:text-[#AEAEB2] transition"
        />

        {/* 3. 金額 */}
        <div className="relative flex items-center bg-[#F2F2F7]/85 border border-transparent focus-within:border-[#1C1C1E] focus-within:bg-white rounded-[12px] px-4 py-3 transition">
          <span className="text-2xl font-bold text-[#AEAEB2] mr-2">¥</span>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            enterKeyHint="done"
            value={amountStr}
            disabled={isSizer}
            onChange={(e) => setAmountStr(e.target.value.replace(/[^\d]/g, ''))}
            placeholder="0"
            className="w-full bg-transparent text-3xl font-bold tabular-nums text-[#1C1C1E] outline-none placeholder:text-[#C7C7CC]"
          />
          {!isSizer && amountStr && (
            <button
              type="button"
              onClick={() => setAmountStr('')}
              className="text-xs px-2.5 py-1 rounded-full bg-black/[0.06] text-[#636366] active:bg-black/[0.12] shrink-0 transition"
            >
              クリア
            </button>
          )}
        </div>

        {/* 4. 枠 / カード */}
        {kind === 'expense' ? (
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
                    disabled={isSizer}
                    onClick={() => {
                      setSource(src);
                    }}
                    className={`flex items-center justify-between gap-1 px-3 py-2.5 rounded-[12px] border text-xs whitespace-nowrap active:scale-[0.98] transition ${
                      active
                        ? style.active
                        : 'bg-[#F2F2F7]/75 border-transparent text-[#3A3A3C]'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${style.dot}`} />
                      <span className="whitespace-nowrap">{SOURCE_LABELS[src]}</span>
                    </span>
                    {isCard ? (
                      <span className="text-[10px] opacity-65 whitespace-nowrap shrink-0 tabular-nums">
                        {(cardSchedules?.[src]?.paymentDay ?? CARD_DEFINITIONS[src].paymentDay) === 31
                          ? '月末'
                          : `${cardSchedules?.[src]?.paymentDay ?? CARD_DEFINITIONS[src].paymentDay}日`}
                      </span>
                    ) : (
                      <Wallet className="w-3.5 h-3.5 opacity-45 shrink-0" />
                    )}
                  </button>
                );
              }
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIncomeCategory('salary')}
                className={`py-2.5 px-3 rounded-[12px] border text-sm font-semibold active:scale-[0.98] transition ${
                  incomeCategory === 'salary'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-500'
                    : 'bg-[#F2F2F7]/75 border-transparent text-[#3A3A3C]'
                }`}
              >
                給料枠
              </button>
              <button
                type="button"
                onClick={() => setIncomeCategory('extra')}
                className={`py-2.5 px-3 rounded-[12px] border text-sm font-semibold active:scale-[0.98] transition ${
                  incomeCategory === 'extra'
                    ? 'bg-blue-50 text-blue-800 border-blue-500'
                    : 'bg-[#F2F2F7]/75 border-transparent text-[#3A3A3C]'
                }`}
              >
                臨時収入枠
              </button>
            </div>

            {!isEditing && incomeCategory === 'salary' && unconfirmedPlanned.length > 0 && (
              <div className="p-3 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800">
                  <Link2 className="w-3.5 h-3.5" />
                  <span>給料見込と紐付けて確定（二重計上を防止）</span>
                </div>
                <p className="text-[10px] text-emerald-900/70">
                  23日以前でも、対応する給料見込を選ぶと見込枠から確定へ切り替わり重複しません。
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
      </>
    );
  };

  return (
    <div
      className="animate-ios-fade fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-ios-sheet w-full max-w-lg rounded-t-[28px] sm:rounded-[22px] bg-white shadow-xl flex flex-col max-h-[calc(92dvh-env(safe-area-inset-top))] overflow-hidden">
        {/* Header */}
        <div className="shrink-0 bg-white px-5 pt-2.5 pb-3 border-b border-black/[0.05]">
          <div className="w-9 h-1 rounded-full bg-black/15 mx-auto mb-3 sm:hidden" />
          <div className="flex items-center justify-between gap-3">
            {!isEditing ? (
              <div className="grid grid-cols-2 ios-segmented flex-1">
                <button
                  type="button"
                  onClick={() => setTab('expense')}
                  className={`py-2 rounded-[9px] text-sm font-semibold transition ${
                    tab === 'expense'
                      ? 'ios-segmented-active'
                      : 'text-[#636366] active:opacity-70'
                  }`}
                >
                  支出を記録
                </button>
                <button
                  type="button"
                  onClick={() => setTab('income')}
                  className={`py-2 rounded-[9px] text-sm font-semibold transition ${
                    tab === 'income'
                      ? 'ios-segmented-active'
                      : 'text-[#636366] active:opacity-70'
                  }`}
                >
                  収入を記録
                </button>
              </div>
            ) : (
              <h2 className="text-base font-bold text-[#1C1C1E]">
                {tab === 'expense' ? '支出を編集' : '収入を編集'}
              </h2>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-black/[0.05] active:bg-black/[0.1] flex items-center justify-center text-[#8E8E93] transition"
              aria-label="閉じる"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col min-h-0">
          {!isEditing ? (
            <div className="relative min-h-0 grid">
              {/* 支出パネルを高さ基準にして、支出は余白なし・収入は同じ高さに揃える */}
              <div
                className={`col-start-1 row-start-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-3 space-y-3 ${
                  tab === 'expense' ? '' : 'invisible pointer-events-none select-none'
                }`}
                aria-hidden={tab !== 'expense'}
              >
                {renderPanelContent('expense', tab !== 'expense')}
              </div>
              {tab === 'income' && (
                <div className="col-start-1 row-start-1 absolute inset-0 overflow-y-auto overscroll-contain px-5 pt-4 pb-3 space-y-3 bg-white">
                  {renderPanelContent('income')}
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-y-auto overscroll-contain px-5 pt-4 pb-3 space-y-3">
              {renderPanelContent(tab)}
            </div>
          )}

          {/* Submit & Delete (pinned to exact same bottom position across tabs) */}
          <div className="shrink-0 px-5 pt-2.5 pb-4 bg-white border-t border-black/[0.05] safe-bottom flex gap-2">
            {isEditing && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={submitting}
                className="px-4 py-3.5 rounded-[14px] bg-red-50 text-red-600 active:bg-red-100 flex items-center justify-center transition"
                aria-label="削除"
              >
                <Trash2 className="w-5 h-5" />
              </button>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-3.5 rounded-[14px] bg-[#1C1C1E] active:opacity-80 text-white font-semibold text-sm transition active:scale-[0.98] disabled:opacity-40"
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
