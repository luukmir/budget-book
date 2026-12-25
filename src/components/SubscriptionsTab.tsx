import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  PauseCircle,
  PlayCircle,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  CARD_DEFINITIONS,
  CARD_SOURCES,
  isCardSource,
  SOURCE_LABELS,
  WALLET_SOURCES,
  type CardSchedules,
  type ExpenseSource,
  type Subscription,
  type SubscriptionCycle,
} from '../../shared/types';
import { getSubscriptionCardDueDate, getSubscriptionCashDebitDate } from '../../shared/holidays';
import { api } from '../lib/api';
import {
  ensureSubscriptions,
  setSubscriptionsCache,
  useDataCache,
} from '../lib/dataCache';
import { formatDateShort, formatYearMonth, formatYen } from '../lib/format';
import { InfoButton } from './InfoButton';
import { IosSwitch } from './IosSwitch';
import { useScrollLock } from '../lib/useScrollLock';

interface SubscriptionsTabProps {
  today: string;
  defaultExpenseSource: ExpenseSource;
  cardSchedules?: CardSchedules;
  refreshKey: number;
  onChanged: () => void;
}

interface DraftSub {
  name: string;
  cycle: SubscriptionCycle;
  amountStr: string;
  billingMonth: number;
  billingDay: number;
  source: ExpenseSource;
}

const POPULAR_TEMPLATES: Array<{
  name: string;
  cycle: SubscriptionCycle;
  amount: number;
  billingMonth?: number;
}> = [
  { name: 'Spotify', cycle: 'monthly', amount: 980 },
  { name: 'YouTube Premium', cycle: 'monthly', amount: 1280 },
  { name: 'Netflix', cycle: 'monthly', amount: 1590 },
  { name: 'iCloud+', cycle: 'monthly', amount: 400 },
  { name: 'Amazon Prime', cycle: 'yearly', amount: 5900, billingMonth: 12 },
  { name: 'ChatGPT Plus', cycle: 'monthly', amount: 3000 },
  { name: '携帯料金', cycle: 'monthly', amount: 2970 },
  { name: 'ジム', cycle: 'monthly', amount: 7700 },
];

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

const SOURCE_DOT: Record<ExpenseSource, string> = {
  cash: 'bg-neutral-500',
  paypay: 'bg-rose-500',
  suica: 'bg-lime-600',
  smbc: 'bg-emerald-500',
  jcb: 'bg-blue-500',
  view: 'bg-purple-500',
};

const SOURCE_BADGE: Record<ExpenseSource, string> = {
  cash: 'bg-neutral-100 text-neutral-700 border-neutral-200',
  paypay: 'bg-rose-50 text-rose-700 border-rose-200',
  suica: 'bg-lime-50 text-lime-800 border-lime-200',
  smbc: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  jcb: 'bg-blue-50 text-blue-700 border-blue-200',
  view: 'bg-purple-50 text-purple-700 border-purple-200',
};

function makeEmptyDraft(defaultSource: ExpenseSource, currentMonth: number): DraftSub {
  return {
    name: '',
    cycle: 'monthly',
    amountStr: '',
    billingMonth: currentMonth,
    billingDay: 1,
    source: defaultSource,
  };
}

export const SubscriptionsTab: React.FC<SubscriptionsTabProps> = ({
  today,
  defaultExpenseSource,
  cardSchedules,
  refreshKey,
  onChanged,
}) => {
  const currentYearMonth = today.slice(0, 7);
  const currentYear = Number(today.slice(0, 4));
  const currentMonth = Number(today.slice(5, 7));

  const { subscriptions: cachedSubs } = useDataCache();
  const subs = cachedSubs ?? [];
  const loading = cachedSubs === null;
  const didAutoOpenRef = useRef(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [draft, setDraft] = useState<DraftSub>(() =>
    makeEmptyDraft(defaultExpenseSource, currentMonth)
  );
  const [applyCurrentMonth, setApplyCurrentMonth] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [editTarget, setEditTarget] = useState<Subscription | null>(null);
  const [editName, setEditName] = useState('');
  const [editCycle, setEditCycle] = useState<SubscriptionCycle>('monthly');
  const [editAmountStr, setEditAmountStr] = useState('');
  const [editBillingMonth, setEditBillingMonth] = useState(currentMonth);
  const [editBillingDay, setEditBillingDay] = useState(1);
  const [editSource, setEditSource] = useState<ExpenseSource>(defaultExpenseSource);
  const [editSyncCurrentMonth, setEditSyncCurrentMonth] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  useScrollLock(Boolean(editTarget));

  const load = async (force = false) => {
    try {
      await ensureSubscriptions(refreshKey, force);
    } catch (err) {
      setError(err instanceof Error ? err.message : '読み込みに失敗しました');
    }
  };

  useEffect(() => {
    void load(false);
  }, [refreshKey]);

  useEffect(() => {
    if (!didAutoOpenRef.current && cachedSubs !== null) {
      didAutoOpenRef.current = true;
      if (cachedSubs.length === 0) {
        setShowAddForm(true);
      }
    }
  }, [cachedSubs]);

  const showMessage = (msg: string) => {
    setToast(msg);
    setError(null);
    setTimeout(() => setToast(null), 4000);
  };

  const totals = useMemo(() => {
    const active = subs.filter((s) => s.active);
    let monthlyOnly = 0;
    let yearlyOnly = 0;
    for (const s of active) {
      if (s.cycle === 'monthly') monthlyOnly += s.amount;
      else yearlyOnly += s.amount;
    }
    const yearlyTotal = monthlyOnly * 12 + yearlyOnly;
    const monthlyEquivalent = Math.round(yearlyTotal / 12);
    return { activeCount: active.length, monthlyOnly, yearlyOnly, yearlyTotal, monthlyEquivalent };
  }, [subs]);

  const updateDraft = (patch: Partial<DraftSub>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const applyTemplate = (tpl: (typeof POPULAR_TEMPLATES)[number]) => {
    setShowAddForm(true);
    setDraft((prev) => ({
      ...prev,
      name: tpl.name,
      cycle: tpl.cycle,
      amountStr: String(tpl.amount),
      billingMonth: tpl.billingMonth ?? currentMonth,
    }));
  };

  const nextYearMonth = `${String(currentMonth === 12 ? currentYear + 1 : currentYear).padStart(4, '0')}-${String(
    currentMonth === 12 ? 1 : currentMonth + 1
  ).padStart(2, '0')}`;

  const getDraftDuePreview = (r: DraftSub): string | null => {
    const baseYm = applyCurrentMonth ? currentYearMonth : nextYearMonth;
    const [baseY, baseM] = baseYm.split('-').map(Number);
    const targetYm =
      r.cycle === 'monthly'
        ? baseYm
        : `${String(r.billingMonth >= baseM ? baseY : baseY + 1).padStart(4, '0')}-${String(r.billingMonth).padStart(2, '0')}`;

    if (!isCardSource(r.source)) {
      const debitDate = getSubscriptionCashDebitDate(r.billingDay, targetYm);
      return debitDate <= today
        ? `${formatDateShort(debitDate)} 付で${SOURCE_LABELS[r.source]}から即時減算`
        : `${formatDateShort(debitDate)} に${SOURCE_LABELS[r.source]}から自動減算予定`;
    }

    const due = getSubscriptionCardDueDate(r.source, targetYm, cardSchedules);
    return `${Number(targetYm.slice(5, 7))}月計上 → ${formatDateShort(due)} 引落`;
  };

  const isDraftValid = draft.name.trim().length > 0 && Number(draft.amountStr.replace(/[^\d]/g, '')) > 0;

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = draft.name.trim();
    const amount = Number(draft.amountStr.replace(/[^\d]/g, ''));
    if (!trimmedName || !amount || amount <= 0) {
      setError('サービス名と金額を入力してください');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await api.bulkCreateSubscriptions({
        items: [
          {
            name: trimmedName,
            amount,
            cycle: draft.cycle,
            billingMonth: draft.cycle === 'yearly' ? draft.billingMonth : null,
            billingDay: !isCardSource(draft.source) ? draft.billingDay : null,
            source: draft.source,
          },
        ],
        applyCurrentMonth,
      });
      setSubscriptionsCache(res.subscriptions, refreshKey);
      setDraft(makeEmptyDraft(defaultExpenseSource, currentMonth));
      setShowAddForm(false);
      showMessage(
        `「${trimmedName}」を追加しました` +
          (res.postedCount > 0 ? '（今月分を支出へ反映済み）' : '')
      );
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '追加に失敗しました');
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (sub: Subscription) => {
    setEditTarget(sub);
    setEditName(sub.name);
    setEditCycle(sub.cycle);
    setEditAmountStr(String(sub.amount));
    setEditBillingMonth(sub.billingMonth ?? currentMonth);
    setEditBillingDay(sub.billingDay ?? 1);
    setEditSource(sub.source);
    setEditSyncCurrentMonth(false);
    setError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    setError(null);
    try {
      const res = await api.updateSubscription(editTarget.id, {
        name: editName.trim(),
        amount: Number(editAmountStr.replace(/[^\d]/g, '')),
        cycle: editCycle,
        billingMonth: editCycle === 'yearly' ? editBillingMonth : null,
        billingDay: !isCardSource(editSource) ? editBillingDay : null,
        source: editSource,
        syncCurrentMonth: editSyncCurrentMonth,
      });
      setSubscriptionsCache(res.subscriptions, refreshKey);
      setEditTarget(null);
      showMessage(
        editSyncCurrentMonth
          ? `「${editName.trim()}」を更新しました（今月計上分にも反映）`
          : `「${editName.trim()}」を更新しました（次回請求分から適用・履歴は維持）`
      );
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新に失敗しました');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (sub: Subscription) => {
    setSavingEdit(true);
    setError(null);
    try {
      const res = await api.updateSubscription(sub.id, { active: !sub.active });
      setSubscriptionsCache(res.subscriptions, refreshKey);
      setEditTarget(null);
      showMessage(
        !sub.active ? `「${sub.name}」を再開しました` : `「${sub.name}」を一時停止しました`
      );
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '状態変更に失敗しました');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (sub: Subscription) => {
    const deleteThisMonth =
      sub.postedThisMonth &&
      window.confirm(
        `「${sub.name}」を削除します。\n今月すでに計上された支出も一緒に削除しますか？\n（OK = 今月の支出も削除 / キャンセル = 定額支払の定義だけ削除）`
      );
    if (!sub.postedThisMonth && !window.confirm(`「${sub.name}」を削除しますか？`)) {
      return;
    }
    setSavingEdit(true);
    setError(null);
    try {
      await api.deleteSubscription(sub.id, deleteThisMonth);
      setEditTarget(null);
      await load(true);
      showMessage(`「${sub.name}」を削除しました`);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '削除に失敗しました');
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Summary Card */}
      <section className="ios-card p-4">
        <div className="min-h-[60px] flex items-start justify-between gap-2">
          <div>
            <div className="text-xs text-[#8E8E93] flex items-center gap-1.5">
              <span>定額支払 月額換算（有効 {totals.activeCount}件）</span>
              <InfoButton
                title="定額支払の自動計上"
                content="毎月分・該当月の年額分を自動で支出に計上します。カード払いは登録月の翌月支払日（土日祝は翌平日）、現金払いは指定日に現金残高から自動減算されます。"
              />
            </div>
            <div className="text-3xl font-bold tabular-nums text-[#1C1C1E] mt-0.5">
              {formatYen(totals.monthlyEquivalent)}
              <span className="text-xs font-normal text-[#8E8E93]"> /月</span>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-[#8E8E93]">年間総額</div>
            <div className="text-base font-bold tabular-nums text-[#1C1C1E]">
              {formatYen(totals.yearlyTotal)}
            </div>
            <div className="text-[10px] text-[#AEAEB2] tabular-nums">
              月払 {formatYen(totals.monthlyOnly)} / 年払 {formatYen(totals.yearlyOnly)}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="mt-3.5 w-full h-10 px-3 rounded-[12px] bg-[#1C1C1E] active:opacity-80 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition"
        >
          {showAddForm ? (
            <>
              <X className="w-4 h-4" />
              閉じる
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" />
              新規追加
            </>
          )}
        </button>
      </section>

      {toast && (
        <div className="p-3 rounded-[14px] bg-emerald-500/10 text-emerald-800 text-xs font-medium">
          {toast}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-[14px] bg-red-500/10 text-red-700 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Single Item Add Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="ios-card p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#1C1C1E]">新規追加</h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="w-7 h-7 rounded-full bg-black/[0.05] active:bg-black/[0.1] flex items-center justify-center text-[#8E8E93]"
              aria-label="閉じる"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {POPULAR_TEMPLATES.map((tpl) => (
              <button
                key={tpl.name}
                type="button"
                onClick={() => applyTemplate(tpl)}
                className="px-2.5 py-1 rounded-full bg-[#F2F2F7] active:bg-black/[0.1] text-[11px] text-[#3A3A3C] transition"
              >
                {tpl.name}
                <span className="text-[#AEAEB2] ml-1">
                  {tpl.cycle === 'yearly' ? '年' : '月'}
                </span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 ios-segmented">
            <button
              type="button"
              onClick={() => updateDraft({ cycle: 'monthly' })}
              className={`py-1.5 rounded-[9px] text-xs font-semibold transition ${
                draft.cycle === 'monthly'
                  ? 'ios-segmented-active'
                  : 'text-[#636366]'
              }`}
            >
              月ごと
            </button>
            <button
              type="button"
              onClick={() => updateDraft({ cycle: 'yearly' })}
              className={`py-1.5 rounded-[9px] text-xs font-semibold transition ${
                draft.cycle === 'yearly'
                  ? 'ios-segmented-active'
                  : 'text-[#636366]'
              }`}
            >
              年ごと
            </button>
          </div>

          <div className="grid grid-cols-12 gap-2">
            <div className={draft.cycle === 'yearly' ? 'col-span-5' : 'col-span-7'}>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => updateDraft({ name: e.target.value })}
                placeholder="サービス名"
                className="w-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent focus:border-[#1C1C1E] focus:bg-white px-3 py-2 text-sm text-[#1C1C1E] placeholder:text-[#AEAEB2] outline-none"
              />
            </div>
            <div className={draft.cycle === 'yearly' ? 'col-span-4' : 'col-span-5'}>
              <div className="flex items-center rounded-[12px] bg-[#F2F2F7]/85 border border-transparent focus-within:border-[#1C1C1E] focus-within:bg-white px-2.5 py-2">
                <span className="text-xs text-[#AEAEB2] mr-1">¥</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={draft.amountStr}
                  onChange={(e) =>
                    updateDraft({
                      amountStr: e.target.value.replace(/[^\d]/g, ''),
                    })
                  }
                  placeholder={draft.cycle === 'yearly' ? '年額' : '月額'}
                  className="w-full bg-transparent text-sm font-bold tabular-nums text-[#1C1C1E] placeholder:text-[#AEAEB2] outline-none"
                />
              </div>
            </div>
            {draft.cycle === 'yearly' && (
              <div className="col-span-3">
                <select
                  value={draft.billingMonth}
                  onChange={(e) =>
                    updateDraft({ billingMonth: Number(e.target.value) })
                  }
                  className="w-full h-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent px-2 py-2 text-sm font-semibold text-[#1C1C1E] outline-none"
                  aria-label="請求月"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>
                      {m}月
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {WALLET_SOURCES.flatMap((w, i) => [w, CARD_SOURCES[i]]).map((src) => {
              const active = draft.source === src;
              return (
                <button
                  key={src}
                  type="button"
                  onClick={() => updateDraft({ source: src })}
                  className={`py-2 px-2 rounded-[12px] text-xs border transition whitespace-nowrap ${
                    active
                      ? SOURCE_BADGE[src] + ' font-bold'
                      : 'bg-[#F2F2F7]/75 border-transparent text-[#636366]'
                  }`}
                >
                  {SOURCE_LABELS[src]}
                </button>
              );
            })}
          </div>

          {!isCardSource(draft.source) && (
            <div className="flex items-center justify-between gap-2 ios-inset px-3 py-2">
              <span className="text-xs font-medium text-[#636366]">
                {SOURCE_LABELS[draft.source]}引き落とし日
              </span>
              <select
                value={draft.billingDay}
                onChange={(e) =>
                  updateDraft({ billingDay: Number(e.target.value) })
                }
                className="rounded-[10px] bg-white px-2.5 py-1 text-xs font-semibold text-[#1C1C1E] outline-none shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                aria-label="引き落とし日"
              >
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    {d === 31 ? '31日（月末）' : `${d}日`}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="text-[11px] text-[#8E8E93]">{getDraftDuePreview(draft)}</div>

          <div className="flex items-center justify-between gap-3 p-3 ios-inset">
            <div className="text-xs">
              <div className="font-semibold text-[#1C1C1E]">
                今月分（{formatYearMonth(currentYearMonth)}）から対象
              </div>
              <div className="text-[11px] text-[#8E8E93]">
                オフにすると来月から適用されます
              </div>
            </div>
            <IosSwitch
              checked={applyCurrentMonth}
              onChange={setApplyCurrentMonth}
              ariaLabel="今月分から対象にする"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || !isDraftValid}
            className="w-full py-3 rounded-[14px] bg-[#1C1C1E] active:opacity-80 text-white font-semibold text-sm disabled:opacity-40 transition"
          >
            {submitting ? '追加中...' : '追加する'}
          </button>
        </form>
      )}

      {/* List */}
      {loading && subs.length === 0 ? (
        <div className="text-center py-8 text-sm text-[#8E8E93]">読み込み中...</div>
      ) : subs.length === 0 ? (
        <div className="ios-card p-6 text-center">
          <p className="text-sm text-[#636366]">登録済みの定額支払はまだありません</p>
          <p className="text-xs text-[#AEAEB2] mt-1">
            「新規追加」から月額・年額の支払いを登録できます
          </p>
        </div>
      ) : (
        <div className="ios-card overflow-hidden divide-y divide-black/[0.05]">
          {subs.map((sub) => (
            <button
              key={sub.id}
              type="button"
              onClick={() => openEdit(sub)}
              className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-black/[0.03] transition ${
                sub.active ? '' : 'opacity-55'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-sm font-bold text-[#1C1C1E] truncate">{sub.name}</span>
                  {!sub.active && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/[0.06] text-[#636366] shrink-0">
                      停止中
                    </span>
                  )}
                </div>

                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#8E8E93]">
                  <span className="inline-flex items-center gap-1.5 shrink-0">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${SOURCE_DOT[sub.source]}`} />
                    <span>{SOURCE_LABELS[sub.source]}</span>
                  </span>
                  <span>
                    {sub.cycle === 'yearly'
                      ? !isCardSource(sub.source)
                        ? `毎年 ${sub.billingMonth}月${sub.billingDay ?? 1}日`
                        : `毎年 ${sub.billingMonth}月`
                      : !isCardSource(sub.source)
                        ? `毎月 ${sub.billingDay ?? 1}日`
                        : '毎月'}
                  </span>
                  {sub.active && sub.nextDueDate && (
                    <span>次回 {formatDateShort(sub.nextDueDate)}</span>
                  )}
                </div>

                {(sub.postedThisMonth || sub.cycle === 'yearly') && (
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px]">
                    {sub.postedThisMonth && (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <CheckCircle2 className="w-3 h-3" />
                        今月計上済
                      </span>
                    )}
                    {sub.cycle === 'yearly' && (
                      <span className="tabular-nums text-[#AEAEB2]">
                        月換算 {formatYen(Math.round(sub.amount / 12))}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="text-right shrink-0">
                <div className="text-base font-bold tabular-nums text-[#1C1C1E]">
                  {formatYen(sub.amount)}
                </div>
                <div className="text-[10px] text-[#AEAEB2]">
                  {sub.cycle === 'yearly' ? '/年' : '/月'}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Edit Modal (支出を記録と統一デザイン) */}
      {editTarget && (
        <div
          className="animate-ios-fade fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditTarget(null);
          }}
        >
          <div className="animate-ios-sheet w-full max-w-lg rounded-t-[28px] sm:rounded-[22px] bg-white shadow-xl flex flex-col max-h-[calc(92dvh-env(safe-area-inset-top))] overflow-hidden">
            {/* Sticky Header */}
            <div className="shrink-0 bg-white px-5 pt-2.5 pb-3 border-b border-black/[0.05]">
              <div className="w-9 h-1 rounded-full bg-black/15 mx-auto mb-3 sm:hidden" />
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-bold text-[#1C1C1E]">定額支払を編集</h3>
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="w-8 h-8 rounded-full bg-black/[0.05] active:bg-black/[0.1] flex items-center justify-center text-[#8E8E93] transition"
                  aria-label="閉じる"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveEdit} className="flex flex-col min-h-0">
              {/* Scrollable Body */}
              <div className="overflow-y-auto overscroll-contain px-5 pt-4 pb-3 space-y-3">
                {/* 1. 周期 */}
                <div className="flex items-center gap-2">
                  <div className="grid grid-cols-2 ios-segmented flex-1">
                    <button
                      type="button"
                      onClick={() => setEditCycle('monthly')}
                      className={`py-2 rounded-[9px] text-xs font-semibold transition ${
                        editCycle === 'monthly'
                          ? 'ios-segmented-active'
                          : 'text-[#636366]'
                      }`}
                    >
                      月ごと
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditCycle('yearly')}
                      className={`py-2 rounded-[9px] text-xs font-semibold transition ${
                        editCycle === 'yearly'
                          ? 'ios-segmented-active'
                          : 'text-[#636366]'
                      }`}
                    >
                      年ごと
                    </button>
                  </div>
                  {editCycle === 'yearly' && (
                    <select
                      value={editBillingMonth}
                      onChange={(e) => setEditBillingMonth(Number(e.target.value))}
                      className="rounded-[12px] bg-[#F2F2F7]/85 border border-transparent px-3 py-2 text-xs font-semibold text-[#1C1C1E] shrink-0"
                      aria-label="請求月"
                    >
                      {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                        <option key={m} value={m}>
                          {m}月
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* 2. 名称 */}
                <input
                  type="text"
                  value={editName}
                  autoComplete="off"
                  enterKeyHint="done"
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="名称"
                  className="w-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent focus:border-[#1C1C1E] focus:bg-white px-3.5 py-2.5 text-sm text-[#1C1C1E] placeholder:text-[#AEAEB2] outline-none transition"
                />

                {/* 3. 金額 */}
                <div className="relative flex items-center bg-[#F2F2F7]/85 border border-transparent focus-within:border-[#1C1C1E] focus-within:bg-white rounded-[12px] px-4 py-3 transition">
                  <span className="text-2xl font-bold text-[#AEAEB2] mr-2">¥</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    enterKeyHint="done"
                    value={editAmountStr}
                    onChange={(e) => setEditAmountStr(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder="0"
                    className="w-full bg-transparent text-3xl font-bold tabular-nums text-[#1C1C1E] outline-none placeholder:text-[#C7C7CC]"
                  />
                  {editAmountStr && (
                    <button
                      type="button"
                      onClick={() => setEditAmountStr('')}
                      className="text-xs px-2.5 py-1 rounded-full bg-black/[0.06] text-[#636366] active:bg-black/[0.12] shrink-0 transition"
                    >
                      クリア
                    </button>
                  )}
                </div>

                {/* 4. 財源（支出を記録と同じ2列デザイン） */}
                <div className="grid grid-cols-2 gap-2">
                  {WALLET_SOURCES.flatMap((w, i) => [w, CARD_SOURCES[i]]).map((src) => {
                    const active = editSource === src;
                    const style = SOURCE_STYLE[src];
                    const isCard = isCardSource(src);
                    return (
                      <button
                        key={src}
                        type="button"
                        onClick={() => setEditSource(src)}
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
                  })}
                </div>

                {/* 5. 引き落とし日（非カード時） */}
                {!isCardSource(editSource) && (
                  <div className="ios-inset flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <span className="text-xs font-medium text-[#636366]">
                      {SOURCE_LABELS[editSource]}引き落とし日
                    </span>
                    <select
                      value={editBillingDay}
                      onChange={(e) => setEditBillingDay(Number(e.target.value))}
                      className="rounded-[10px] bg-white px-2.5 py-1 text-xs font-semibold text-[#1C1C1E] outline-none shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                      aria-label="引き落とし日"
                    >
                      {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                        <option key={d} value={d}>
                          {d === 31 ? '31日（月末）' : `${d}日`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* 6. 今月計上済み反映 */}
                {editTarget.postedThisMonth && (
                  <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 ios-inset">
                    <div className="text-xs">
                      <div className="font-semibold text-[#1C1C1E]">
                        今月すでに計上済みの支出にも反映
                      </div>
                      <div className="text-[11px] text-[#8E8E93]">
                        オフのまま保存すると次回請求分から適用されます
                      </div>
                    </div>
                    <IosSwitch
                      checked={editSyncCurrentMonth}
                      onChange={setEditSyncCurrentMonth}
                      ariaLabel="今月すでに計上済みの支出にも反映する"
                    />
                  </div>
                )}
              </div>

              {/* Pinned Footer: 停止 → 削除 → 変更を保存 */}
              <div className="shrink-0 px-5 pt-2.5 pb-4 bg-white border-t border-black/[0.05] safe-bottom flex gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleActive(editTarget)}
                  disabled={savingEdit}
                  className={`w-12 h-12 rounded-[14px] flex items-center justify-center shrink-0 transition disabled:opacity-40 ${
                    editTarget.active
                      ? 'bg-amber-50 text-amber-600 active:bg-amber-100'
                      : 'bg-emerald-50 text-emerald-600 active:bg-emerald-100'
                  }`}
                  aria-label={editTarget.active ? '停止' : '再開'}
                  title={editTarget.active ? '停止' : '再開'}
                >
                  {editTarget.active ? (
                    <PauseCircle className="w-5 h-5" />
                  ) : (
                    <PlayCircle className="w-5 h-5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(editTarget)}
                  disabled={savingEdit}
                  className="w-12 h-12 rounded-[14px] bg-red-50 text-red-600 active:bg-red-100 flex items-center justify-center shrink-0 transition disabled:opacity-40"
                  aria-label="削除"
                  title="削除"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="flex-1 h-12 rounded-[14px] bg-[#1C1C1E] active:opacity-80 text-white font-semibold text-sm transition active:scale-[0.98] disabled:opacity-40"
                >
                  {savingEdit ? '保存中...' : '変更を保存'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
