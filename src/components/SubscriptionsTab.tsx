import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Edit3,
  PauseCircle,
  PlayCircle,
  Plus,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import {
  CARD_SOURCES,
  isCardSource,
  SOURCE_LABELS,
  WALLET_SOURCES,
  type ExpenseSource,
  type Subscription,
  type SubscriptionCycle,
} from '../../shared/types';
import { getSubscriptionCardDueDate, getSubscriptionCashDebitDate } from '../../shared/holidays';
import { api } from '../lib/api';
import { formatDateShort, formatYearMonth, formatYen } from '../lib/format';

interface SubscriptionsTabProps {
  today: string;
  defaultExpenseSource: ExpenseSource;
  refreshKey: number;
  onChanged: () => void;
}

interface DraftSubRow {
  key: string;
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

const SOURCE_BADGE: Record<ExpenseSource, string> = {
  cash: 'bg-neutral-100 text-neutral-700 border-neutral-200',
  paypay: 'bg-rose-50 text-rose-700 border-rose-200',
  suica: 'bg-lime-50 text-lime-800 border-lime-200',
  smbc: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  jcb: 'bg-blue-50 text-blue-700 border-blue-200',
  view: 'bg-purple-50 text-purple-700 border-purple-200',
};

function makeEmptyRow(defaultSource: ExpenseSource, currentMonth: number): DraftSubRow {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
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
  refreshKey,
  onChanged,
}) => {
  const currentYearMonth = today.slice(0, 7);
  const currentYear = Number(today.slice(0, 4));
  const currentMonth = Number(today.slice(5, 7));

  const [subs, setSubs] = useState<Subscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [showBulkForm, setShowBulkForm] = useState(false);
  const [rows, setRows] = useState<DraftSubRow[]>([
    makeEmptyRow(defaultExpenseSource, currentMonth),
  ]);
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

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.getSubscriptions();
      setSubs(res.subscriptions);
      if (res.subscriptions.length === 0) {
        setShowBulkForm(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '読み込みに失敗しました');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refreshKey]);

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

  const updateRow = (key: string, patch: Partial<DraftSubRow>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const removeRow = (key: string) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.key !== key)));
  };

  const addEmptyRow = () => {
    setRows((prev) => [...prev, makeEmptyRow(defaultExpenseSource, currentMonth)]);
  };

  const addTemplateRow = (tpl: (typeof POPULAR_TEMPLATES)[number]) => {
    setShowBulkForm(true);
    setRows((prev) => {
      const newRow: DraftSubRow = {
        key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: tpl.name,
        cycle: tpl.cycle,
        amountStr: String(tpl.amount),
        billingMonth: tpl.billingMonth ?? currentMonth,
        billingDay: 1,
        source: defaultExpenseSource,
      };
      if (prev.length === 1 && !prev[0].name.trim() && !prev[0].amountStr.trim()) {
        return [newRow];
      }
      return [...prev, newRow];
    });
  };

  const nextYearMonth = `${String(currentMonth === 12 ? currentYear + 1 : currentYear).padStart(4, '0')}-${String(
    currentMonth === 12 ? 1 : currentMonth + 1
  ).padStart(2, '0')}`;

  const getRowDuePreview = (r: DraftSubRow): string | null => {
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

    const due = getSubscriptionCardDueDate(r.source, targetYm);
    return `${Number(targetYm.slice(5, 7))}月計上 → ${formatDateShort(due)} 引落`;
  };

  const validDraftCount = useMemo(
    () => rows.filter((r) => r.name.trim() && Number(r.amountStr) > 0).length,
    [rows]
  );

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nonEmpty = rows.filter((r) => r.name.trim() || r.amountStr.trim());
    if (nonEmpty.length === 0) {
      setError('1件以上のサブスクを入力してください');
      return;
    }

    const payloadItems = nonEmpty.map((r) => ({
      name: r.name.trim(),
      amount: Number(r.amountStr.replace(/[^\d]/g, '')),
      cycle: r.cycle,
      billingMonth: r.cycle === 'yearly' ? r.billingMonth : null,
      billingDay: !isCardSource(r.source) ? r.billingDay : null,
      source: r.source,
    }));

    setSubmitting(true);
    setError(null);
    try {
      const res = await api.bulkCreateSubscriptions({
        items: payloadItems,
        applyCurrentMonth,
      });
      setSubs(res.subscriptions);
      setRows([makeEmptyRow(defaultExpenseSource, currentMonth)]);
      setShowBulkForm(false);
      showMessage(
        `${res.createdCount}件のサブスクを一括登録しました` +
          (res.postedCount > 0 ? `（今月分 ${res.postedCount}件を支出へ反映済み）` : '')
      );
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '一括登録に失敗しました');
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
      setSubs(res.subscriptions);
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
    try {
      const res = await api.updateSubscription(sub.id, { active: !sub.active });
      setSubs(res.subscriptions);
      showMessage(
        !sub.active ? `「${sub.name}」を再開しました` : `「${sub.name}」を一時停止しました`
      );
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '状態変更に失敗しました');
    }
  };

  const handleDelete = async (sub: Subscription) => {
    const deleteThisMonth =
      sub.postedThisMonth &&
      window.confirm(
        `「${sub.name}」を削除します。\n今月すでに計上された支出も一緒に削除しますか？\n（OK = 今月の支出も削除 / キャンセル = サブスク定義だけ削除）`
      );
    if (!sub.postedThisMonth && !window.confirm(`「${sub.name}」を削除しますか？`)) {
      return;
    }
    try {
      await api.deleteSubscription(sub.id, deleteThisMonth);
      await load();
      showMessage(`「${sub.name}」を削除しました`);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '削除に失敗しました');
    }
  };

  return (
    <div className="space-y-4">
      {/* Summary Card */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-xs text-neutral-500 flex items-center gap-1.5">
              <Repeat className="w-3.5 h-3.5" />
              サブスク月額換算（有効 {totals.activeCount}件）
            </div>
            <div className="text-3xl font-bold tabular-nums text-neutral-900 mt-0.5">
              {formatYen(totals.monthlyEquivalent)}
              <span className="text-xs font-normal text-neutral-500"> /月</span>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-neutral-500">年間総額</div>
            <div className="text-base font-bold tabular-nums text-neutral-900">
              {formatYen(totals.yearlyTotal)}
            </div>
            <div className="text-[10px] text-neutral-400 tabular-nums">
              月払 {formatYen(totals.monthlyOnly)} / 年払 {formatYen(totals.yearlyOnly)}
            </div>
          </div>
        </div>

        <p className="text-[11px] text-neutral-500 mt-2.5 leading-relaxed">
          毎月分・該当月の年額分を自動で支出に計上します。カード払いは
          <strong className="text-neutral-800">登録月の翌月支払日（土日祝は翌平日）</strong>
          、現金払いは<strong className="text-neutral-800">指定日</strong>に現金残高から自動減算されます。
        </p>

        <button
          type="button"
          onClick={() => setShowBulkForm((v) => !v)}
          className="mt-3.5 w-full py-2.5 px-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition"
        >
          {showBulkForm ? (
            <>
              <X className="w-4 h-4" />
              一括登録フォームを閉じる
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" />
              サブスクを一括登録する
            </>
          )}
        </button>
      </section>

      {toast && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
          {toast}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Bulk Registration Panel */}
      {showBulkForm && (
        <form
          onSubmit={handleBulkSubmit}
          className="rounded-2xl bg-white border border-neutral-300 p-4 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-neutral-900">サブスク一括登録</h3>
            <span className="text-[11px] text-neutral-500">複数行まとめて追加</span>
          </div>

          <div>
            <div className="text-[10px] text-neutral-500 mb-1.5">定番からワンタップで行を追加:</div>
            <div className="flex flex-wrap gap-1.5">
              {POPULAR_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.name}
                  type="button"
                  onClick={() => addTemplateRow(tpl)}
                  className="px-2.5 py-1 rounded-full bg-neutral-100 hover:bg-neutral-200 text-[11px] text-neutral-700 transition"
                >
                  ＋{tpl.name}
                  <span className="text-neutral-400 ml-1">
                    {tpl.cycle === 'yearly' ? '年' : '月'}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            {rows.map((row, idx) => (
              <div
                key={row.key}
                className="rounded-xl bg-[#f6f7f9] border border-neutral-200 p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-neutral-400">#{idx + 1}</span>
                  <div className="grid grid-cols-2 bg-neutral-200/80 p-0.5 rounded-lg">
                    <button
                      type="button"
                      onClick={() => updateRow(row.key, { cycle: 'monthly' })}
                      className={`px-3 py-1 rounded-md text-[11px] font-semibold transition ${
                        row.cycle === 'monthly'
                          ? 'bg-white text-neutral-900 shadow-xs'
                          : 'text-neutral-500'
                      }`}
                    >
                      月ごと
                    </button>
                    <button
                      type="button"
                      onClick={() => updateRow(row.key, { cycle: 'yearly' })}
                      className={`px-3 py-1 rounded-md text-[11px] font-semibold transition ${
                        row.cycle === 'yearly'
                          ? 'bg-white text-neutral-900 shadow-xs'
                          : 'text-neutral-500'
                      }`}
                    >
                      年ごと
                    </button>
                  </div>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeRow(row.key)}
                      className="p-1 text-neutral-400 hover:text-red-600"
                      aria-label="行を削除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-12 gap-2">
                  <div className={row.cycle === 'yearly' ? 'col-span-5' : 'col-span-7'}>
                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) => updateRow(row.key, { name: e.target.value })}
                      placeholder="サービス名"
                      className="w-full rounded-lg bg-white border border-neutral-200 focus:border-neutral-900 px-2.5 py-2 text-xs text-neutral-900 outline-none"
                    />
                  </div>
                  <div className={row.cycle === 'yearly' ? 'col-span-4' : 'col-span-5'}>
                    <div className="flex items-center rounded-lg bg-white border border-neutral-200 focus-within:border-neutral-900 px-2.5 py-2">
                      <span className="text-xs text-neutral-400 mr-1">¥</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={row.amountStr}
                        onChange={(e) =>
                          updateRow(row.key, {
                            amountStr: e.target.value.replace(/[^\d]/g, ''),
                          })
                        }
                        placeholder={row.cycle === 'yearly' ? '年額' : '月額'}
                        className="w-full bg-transparent text-xs font-bold tabular-nums text-neutral-900 outline-none"
                      />
                    </div>
                  </div>
                  {row.cycle === 'yearly' && (
                    <div className="col-span-3">
                      <select
                        value={row.billingMonth}
                        onChange={(e) =>
                          updateRow(row.key, { billingMonth: Number(e.target.value) })
                        }
                        className="w-full rounded-lg bg-white border border-neutral-300 px-2 py-2 text-xs font-semibold text-neutral-900 outline-none"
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
                    const active = row.source === src;
                    return (
                      <button
                        key={src}
                        type="button"
                        onClick={() => updateRow(row.key, { source: src })}
                        className={`py-1.5 px-2 rounded-lg text-[11px] border transition whitespace-nowrap ${
                          active
                            ? SOURCE_BADGE[src] + ' font-bold'
                            : 'bg-white border-neutral-200 text-neutral-500 hover:text-neutral-900'
                        }`}
                      >
                        {SOURCE_LABELS[src]}
                      </button>
                    );
                  })}
                </div>

                {!isCardSource(row.source) && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-white border border-neutral-200 px-2.5 py-1.5">
                    <span className="text-[11px] font-medium text-neutral-600">
                      {SOURCE_LABELS[row.source]}引き落とし日
                    </span>
                    <select
                      value={row.billingDay}
                      onChange={(e) =>
                        updateRow(row.key, { billingDay: Number(e.target.value) })
                      }
                      className="rounded-md bg-[#f6f7f9] border border-neutral-300 px-2 py-1 text-xs font-semibold text-neutral-900 outline-none"
                      aria-label="現金引き落とし日"
                    >
                      {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                        <option key={d} value={d}>
                          {d === 31 ? '31日（月末）' : `${d}日`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="text-[10px] text-neutral-500 flex items-center gap-1">
                  <CreditCard className="w-3 h-3 text-neutral-400 shrink-0" />
                  <span>{getRowDuePreview(row)}</span>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={addEmptyRow}
            className="w-full py-2 rounded-xl border border-dashed border-neutral-300 hover:border-neutral-500 text-xs text-neutral-600 hover:text-neutral-900 flex items-center justify-center gap-1 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            行を追加する
          </button>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#f6f7f9] border border-neutral-200 cursor-pointer">
            <input
              type="checkbox"
              checked={applyCurrentMonth}
              onChange={(e) => setApplyCurrentMonth(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-neutral-900 rounded"
            />
            <div className="text-xs">
              <div className="font-semibold text-neutral-800">
                今月分（{formatYearMonth(currentYearMonth)}）から対象にする
              </div>
              <div className="text-[11px] text-neutral-500">
                カード払いは今月計上、現金払いは指定日に現金残高から自動減算されます（今月分を手動入力済みの場合はチェックを外すと来月から適用）
              </div>
            </div>
          </label>

          <button
            type="submit"
            disabled={submitting || validDraftCount === 0}
            className="w-full py-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-sm disabled:opacity-40 transition"
          >
            {submitting
              ? '登録中...'
              : `${validDraftCount || rows.length}件のサブスクを一括登録する`}
          </button>
        </form>
      )}

      {/* List */}
      {loading && subs.length === 0 ? (
        <div className="text-center py-8 text-sm text-neutral-400">読み込み中...</div>
      ) : subs.length === 0 ? (
        <div className="rounded-2xl bg-white border border-neutral-200 p-6 text-center">
          <CalendarClock className="w-7 h-7 text-neutral-300 mx-auto mb-2" />
          <p className="text-sm text-neutral-600">登録済みのサブスクはまだありません</p>
          <p className="text-xs text-neutral-400 mt-1">
            上のフォームから月額・年額サブスクをまとめて登録できます
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {subs.map((sub) => (
            <div
              key={sub.id}
              className={`rounded-2xl border p-3.5 transition ${
                sub.active
                  ? 'bg-white border-neutral-200'
                  : 'bg-neutral-50 border-neutral-200/70 opacity-65'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-neutral-900 truncate">{sub.name}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-700 font-medium">
                      {sub.cycle === 'yearly'
                        ? !isCardSource(sub.source)
                          ? `毎年 ${sub.billingMonth}月${sub.billingDay ?? 1}日`
                          : `毎年 ${sub.billingMonth}月`
                        : !isCardSource(sub.source)
                          ? `毎月 ${sub.billingDay ?? 1}日`
                          : '毎月'}
                    </span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${SOURCE_BADGE[sub.source]}`}
                    >
                      {SOURCE_LABELS[sub.source]}
                    </span>
                    {!sub.active && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-200 text-neutral-600">
                        停止中
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-neutral-500">
                    {sub.postedThisMonth && (
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <CheckCircle2 className="w-3 h-3" />
                        今月計上済
                      </span>
                    )}
                    {sub.active && sub.nextDueDate && (
                      <span>次回引落予定: {formatDateShort(sub.nextDueDate)}</span>
                    )}
                    {sub.cycle === 'yearly' && (
                      <span className="tabular-nums text-neutral-400">
                        (月換算 {formatYen(Math.round(sub.amount / 12))})
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-base font-bold tabular-nums text-neutral-900">
                    {formatYen(sub.amount)}
                  </div>
                  <div className="text-[10px] text-neutral-400">
                    {sub.cycle === 'yearly' ? '/年' : '/月'}
                  </div>
                </div>
              </div>

              <div className="mt-2.5 pt-2 border-t border-neutral-100 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => handleToggleActive(sub)}
                  className="px-2.5 py-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-[11px] text-neutral-700 flex items-center gap-1"
                >
                  {sub.active ? (
                    <>
                      <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                      停止
                    </>
                  ) : (
                    <>
                      <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                      再開
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(sub)}
                  className="p-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-600"
                  aria-label="編集"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(sub)}
                  className="p-1.5 rounded-lg bg-neutral-100 hover:bg-red-50 text-neutral-500 hover:text-red-600"
                  aria-label="削除"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Edit Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditTarget(null);
          }}
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-neutral-200 p-5 space-y-3.5 shadow-xl max-h-[calc(92dvh-env(safe-area-inset-top))] overflow-y-auto overscroll-contain safe-bottom"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-neutral-900">サブスクを編集</h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-2 rounded-lg bg-neutral-100 text-neutral-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs text-neutral-500 mb-1">サービス名</label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-sm text-neutral-900 outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEditCycle('monthly')}
                className={`py-2 rounded-xl text-xs font-semibold border ${
                  editCycle === 'monthly'
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-white text-neutral-600 border-neutral-200'
                }`}
              >
                月ごと
              </button>
              <button
                type="button"
                onClick={() => setEditCycle('yearly')}
                className={`py-2 rounded-xl text-xs font-semibold border ${
                  editCycle === 'yearly'
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-white text-neutral-600 border-neutral-200'
                }`}
              >
                年ごと
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs text-neutral-500 mb-1">
                  {editCycle === 'yearly' ? '年額（円）' : '月額（円）'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={editAmountStr}
                  onChange={(e) => setEditAmountStr(e.target.value.replace(/[^\d]/g, ''))}
                  className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-sm font-bold tabular-nums text-neutral-900 outline-none"
                />
              </div>
              {editCycle === 'yearly' && (
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">請求月</label>
                  <select
                    value={editBillingMonth}
                    onChange={(e) => setEditBillingMonth(Number(e.target.value))}
                    className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-sm text-neutral-900"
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

            <div>
              <label className="block text-xs text-neutral-500 mb-1">使用する財源</label>
              <div className="grid grid-cols-2 gap-1.5">
                {WALLET_SOURCES.flatMap((w, i) => [w, CARD_SOURCES[i]]).map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setEditSource(src)}
                    className={`py-2 px-2 rounded-xl text-xs border whitespace-nowrap ${
                      editSource === src
                        ? SOURCE_BADGE[src] + ' font-bold'
                        : 'bg-white border-neutral-200 text-neutral-500'
                    }`}
                  >
                    {SOURCE_LABELS[src]}
                  </button>
                ))}
              </div>
            </div>

            {!isCardSource(editSource) && (
              <div>
                <label className="block text-xs text-neutral-500 mb-1">
                  {SOURCE_LABELS[editSource]}引き落とし日（指定日に残高から自動減算）
                </label>
                <select
                  value={editBillingDay}
                  onChange={(e) => setEditBillingDay(Number(e.target.value))}
                  className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-sm font-semibold text-neutral-900"
                >
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      {d === 31 ? '31日（月末）' : `${d}日`}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-neutral-400 mt-1">
                  29〜31日を指定した場合、日数が少ない月は月末日に自動調整されます
                </p>
              </div>
            )}

            {editTarget.postedThisMonth && (
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#f6f7f9] border border-neutral-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editSyncCurrentMonth}
                  onChange={(e) => setEditSyncCurrentMonth(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-neutral-900 rounded"
                />
                <div className="text-xs">
                  <div className="font-semibold text-neutral-800">
                    今月すでに計上済みの支出にも反映する
                  </div>
                  <div className="text-[11px] text-neutral-500">
                    オフのまま保存すると今月・過去の履歴は改変されず、次回請求分から新しい料金が適用されます
                  </div>
                </div>
              </label>
            )}

            <button
              type="submit"
              disabled={savingEdit}
              className="w-full py-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-sm transition disabled:opacity-40"
            >
              {savingEdit ? '保存中...' : '変更を保存'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
