import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  Copy,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { PlannedSalary } from '../../shared/types';
import { api } from '../lib/api';
import {
  ensurePlannedSalariesMonth,
  ensurePlannedSalariesWindow,
  useDataCache,
} from '../lib/dataCache';
import { formatDateShort, formatYearMonth, formatYen } from '../lib/format';
import { FloatingMonthBar } from './FloatingMonthBar';
import { MonthSwipeDeck } from './MonthSwipeDeck';
import { useScrollLock } from '../lib/useScrollLock';

interface SalaryTabProps {
  today: string;
  initialYearMonth?: string | null;
  targetSeq?: number;
  refreshKey: number;
  swipeEnabled?: boolean;
  onChanged: () => void;
}

export const SalaryTab: React.FC<SalaryTabProps> = ({
  today,
  initialYearMonth,
  targetSeq,
  refreshKey,
  swipeEnabled = true,
  onChanged,
}) => {
  const [yearMonth, setYearMonth] = useState(initialYearMonth || today.slice(0, 7));

  useEffect(() => {
    if (initialYearMonth) {
      setYearMonth(initialYearMonth);
    }
  }, [initialYearMonth, targetSeq]);

  const { plannedSalaries: salaryCache } = useDataCache();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [label, setLabel] = useState('');
  const [hourlyRateStr, setHourlyRateStr] = useState('');
  const [hoursStr, setHoursStr] = useState('');
  const [allowanceStr, setAllowanceStr] = useState('');
  const [saving, setSaving] = useState(false);

  const [confirmTarget, setConfirmTarget] = useState<PlannedSalary | null>(null);
  const [confirmName, setConfirmName] = useState('');
  const [confirmAmountStr, setConfirmAmountStr] = useState('');
  const [confirmDate, setConfirmDate] = useState(today);
  const [confirming, setConfirming] = useState(false);
  useScrollLock(Boolean(confirmTarget) || showForm);

  const items = salaryCache[yearMonth] ?? [];

  const editingItem = useMemo(
    () => (editingId ? items.find((i) => i.id === editingId) ?? null : null),
    [editingId, items]
  );

  const load = async (targetYm = yearMonth) => {
    try {
      await ensurePlannedSalariesMonth(targetYm, refreshKey, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '読み込みに失敗しました');
    }
  };

  useEffect(() => {
    void ensurePlannedSalariesWindow(yearMonth, refreshKey);
  }, [yearMonth, refreshKey]);

  const previewAmount = useMemo(() => {
    const rate = Number(hourlyRateStr) || 0;
    const hrs = Number(hoursStr) || 0;
    const extra = Number(allowanceStr) || 0;
    return Math.round(rate * hrs) + Math.round(extra);
  }, [hourlyRateStr, hoursStr, allowanceStr]);

  const openNewForm = () => {
    setEditingId(null);
    setLabel('');
    setHourlyRateStr('');
    setHoursStr('');
    setAllowanceStr('');
    setError(null);
    setShowForm(true);
  };

  const openEditForm = (item: PlannedSalary) => {
    setEditingId(item.id);
    setLabel(item.label);
    setHourlyRateStr(String(item.hourlyRate));
    setHoursStr(String(item.hours));
    setAllowanceStr(item.extraAllowance ? String(item.extraAllowance) : '');
    setError(null);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) {
      setError('ラベルを入力してください');
      return;
    }
    const hourlyRate = Number(hourlyRateStr);
    const hours = Number(hoursStr);
    const extraAllowance = Number(allowanceStr) || 0;
    if (!Number.isFinite(hourlyRate) || hourlyRate < 0) {
      setError('時給を正しく入力してください');
      return;
    }
    if (!Number.isFinite(hours) || hours < 0) {
      setError('時間を正しく入力してください');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (editingId) {
        await api.updatePlannedSalary(editingId, {
          yearMonth,
          label: label.trim(),
          hourlyRate,
          hours,
          extraAllowance,
        });
      } else {
        await api.createPlannedSalary({
          yearMonth,
          label: label.trim(),
          hourlyRate,
          hours,
          extraAllowance,
        });
      }
      setShowForm(false);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: PlannedSalary) => {
    if (!window.confirm(`「${item.label}」を削除しますか？`)) return;
    await api.deletePlannedSalary(item.id);
    if (editingId === item.id) {
      setShowForm(false);
      setEditingId(null);
    }
    await load();
    onChanged();
  };

  const handleCopyPrev = async () => {
    setError(null);
    setMessage(null);
    try {
      const res = await api.copyPrevPlannedSalaries(yearMonth, false);
      setMessage(`前月から ${res.copied.length} 件のラベル・時給をコピーしました`);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'コピーに失敗しました');
    }
  };

  const openConfirmModal = (item: PlannedSalary) => {
    setConfirmTarget(item);
    setConfirmName(item.label);
    setConfirmAmountStr(item.estimatedAmount > 0 ? String(item.estimatedAmount) : '');
    setConfirmDate(today);
    setError(null);
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmTarget) return;
    const actualAmount = Number(confirmAmountStr.replace(/[^\d]/g, ''));
    if (!actualAmount || actualAmount <= 0) {
      setError('確定金額を1円以上で入力してください');
      return;
    }
    setConfirming(true);
    setError(null);
    try {
      await api.confirmPlannedSalary(confirmTarget.id, {
        actualAmount,
        date: confirmDate,
        name: confirmName.trim() || confirmTarget.label,
        memo: null,
      });
      setConfirmTarget(null);
      setMessage(
        `「${confirmName.trim() || confirmTarget.label}」${formatYen(actualAmount)} を給料枠として現金残高へ反映しました`
      );
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '反映に失敗しました');
    } finally {
      setConfirming(false);
    }
  };

  const renderMonth = (ym: string) => {
    const monthItems = salaryCache[ym];
    const list = monthItems ?? [];
    const monthPlannedTotal = list
      .filter((i) => i.status === 'planned')
      .reduce((s, i) => s + i.estimatedAmount, 0);
    const monthConfirmedTotal = list
      .filter((i) => i.status === 'confirmed')
      .reduce((s, i) => s + (i.confirmedAmount ?? i.estimatedAmount), 0);

    return (
      <div className="space-y-4">
        {/* Summary Card */}
        <section className="ios-card p-4">
          <div className="min-h-[60px] flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs text-[#8E8E93]">
                給料見込計（{formatYearMonth(ym)}）
              </div>
              <div className="text-3xl font-bold tabular-nums text-[#1C1C1E] mt-0.5">
                {formatYen(monthPlannedTotal)}
              </div>
            </div>
            {monthConfirmedTotal > 0 && (
              <div className="text-right shrink-0">
                <div className="text-[10px] text-[#8E8E93]">入金確定済</div>
                <div className="text-base font-bold tabular-nums text-emerald-700">
                  {formatYen(monthConfirmedTotal)}
                </div>
              </div>
            )}
          </div>

          <div className="flex gap-2 mt-3.5">
            <button
              type="button"
              onClick={openNewForm}
              className="flex-1 h-10 px-3 rounded-[12px] bg-[#1C1C1E] active:opacity-80 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition"
            >
              <Plus className="w-4 h-4" />
              新規追加
            </button>
            <button
              type="button"
              onClick={handleCopyPrev}
              className="h-10 px-3 rounded-[12px] bg-[#F2F2F7] active:bg-black/[0.08] text-[#1C1C1E] font-medium text-xs flex items-center justify-center gap-1.5 transition shrink-0"
            >
              <Copy className="w-3.5 h-3.5" />
              前月からコピー
            </button>
          </div>
        </section>

        {/* List */}
        {!monthItems ? (
          <div className="ios-card p-8 text-center text-sm text-[#8E8E93]">読み込み中...</div>
        ) : list.length === 0 ? (
          <div className="ios-card p-8 text-center">
            <p className="text-sm text-[#636366]">{formatYearMonth(ym)} の給料見込はまだありません</p>
            <p className="text-xs text-[#AEAEB2] mt-1">
              ラベル・時給・時間を登録すると概算額が支払余力に反映されます
            </p>
          </div>
        ) : (
          <div className="ios-card overflow-hidden divide-y divide-black/[0.05]">
            {list.map((item) => {
              const confirmed = item.status === 'confirmed';
              const isOverdue =
                !confirmed && item.estimatedAmount > 0 && `${item.yearMonth}-23` <= today;
              if (confirmed) {
                return (
                  <div
                    key={item.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 opacity-60"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm font-bold text-[#1C1C1E] truncate">
                          {item.label}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 font-semibold shrink-0">
                          入金確定済
                        </span>
                      </div>
                      <div className="text-[11px] text-[#8E8E93] mt-0.5 tabular-nums truncate">
                        時給 {formatYen(item.hourlyRate)} × {item.hours}h
                        {item.extraAllowance !== 0 && (
                          <span> {formatYen(item.extraAllowance, true)}</span>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-base font-bold tabular-nums text-[#1C1C1E]">
                        {formatYen(item.confirmedAmount ?? item.estimatedAmount)}
                      </div>
                      <div className="text-[10px] text-[#AEAEB2]">確定額</div>
                    </div>
                  </div>
                );
              }
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openEditForm(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openEditForm(item);
                    }
                  }}
                  className={`px-4 py-3 flex items-center justify-between gap-3 cursor-pointer active:bg-black/[0.03] transition ${
                    isOverdue ? 'bg-amber-500/[0.06]' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm font-bold text-[#1C1C1E] truncate">
                        {item.label}
                      </span>
                      {isOverdue && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-900 font-bold shrink-0">
                          反映漏れ
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#8E8E93] mt-0.5 tabular-nums truncate">
                      時給 {formatYen(item.hourlyRate)} × {item.hours}h
                      {item.extraAllowance !== 0 && (
                        <span> {formatYen(item.extraAllowance, true)}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="text-right">
                      <div className="text-base font-bold tabular-nums text-[#1C1C1E]">
                        {formatYen(item.estimatedAmount)}
                      </div>
                      <div className="text-[10px] text-[#AEAEB2]">概算</div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openConfirmModal(item);
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-[#1C1C1E] active:opacity-80 text-white text-xs font-semibold transition"
                    >
                      確定
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 pb-16">
      {message && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
          {message}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
          {error}
        </div>
      )}

      <MonthSwipeDeck
        yearMonth={yearMonth}
        enabled={swipeEnabled && !showForm && !confirmTarget}
        onChangeYearMonth={setYearMonth}
        renderMonth={renderMonth}
      />

      {/* Add / Edit Bottom Sheet (支出を記録と統一デザイン) */}
      {showForm && (
        <div
          className="animate-ios-fade fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowForm(false);
          }}
        >
          <div className="animate-ios-sheet w-full max-w-lg rounded-t-[28px] sm:rounded-[22px] bg-white shadow-xl flex flex-col max-h-[calc(92dvh-env(safe-area-inset-top))] overflow-hidden">
            {/* Sticky Header */}
            <div className="shrink-0 bg-white px-5 pt-2.5 pb-3 border-b border-black/[0.05]">
              <div className="w-9 h-1 rounded-full bg-black/15 mx-auto mb-3 sm:hidden" />
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-bold text-[#1C1C1E]">
                  {editingId ? '給料見込を編集' : '新規追加'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="w-8 h-8 rounded-full bg-black/[0.05] active:bg-black/[0.1] flex items-center justify-center text-[#8E8E93] transition"
                  aria-label="閉じる"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSave} className="flex flex-col min-h-0">
              <div className="overflow-y-auto overscroll-contain px-5 pt-4 pb-3 space-y-3">
                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
                    {error}
                  </div>
                )}

                {/* 1. 名称 */}
                <input
                  type="text"
                  value={label}
                  autoComplete="off"
                  enterKeyHint="done"
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="名称（例: 塾講師、カフェバイト、TA）"
                  className="w-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent focus:border-[#1C1C1E] focus:bg-white px-3.5 py-2.5 text-sm text-[#1C1C1E] placeholder:text-[#AEAEB2] outline-none transition"
                />

                {/* 2. 時給 × 時間 */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="flex items-center bg-[#F2F2F7]/85 border border-transparent focus-within:border-[#1C1C1E] focus-within:bg-white rounded-[12px] px-3.5 py-2.5 transition">
                    <span className="text-base font-bold text-[#AEAEB2] mr-1">¥</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      step="1"
                      enterKeyHint="done"
                      value={hourlyRateStr}
                      onChange={(e) => setHourlyRateStr(e.target.value)}
                      placeholder="時給"
                      className="w-full min-w-0 bg-transparent text-xl font-bold tabular-nums text-[#1C1C1E] outline-none placeholder:text-[#C7C7CC]"
                    />
                    <span className="text-xs text-[#8E8E93] ml-1 shrink-0">/時</span>
                  </div>
                  <div className="flex items-center bg-[#F2F2F7]/85 border border-transparent focus-within:border-[#1C1C1E] focus-within:bg-white rounded-[12px] px-3.5 py-2.5 transition">
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.25"
                      enterKeyHint="done"
                      value={hoursStr}
                      onChange={(e) => setHoursStr(e.target.value)}
                      placeholder="時間"
                      className="w-full min-w-0 bg-transparent text-xl font-bold tabular-nums text-[#1C1C1E] outline-none placeholder:text-[#C7C7CC]"
                    />
                    <span className="text-xs text-[#8E8E93] ml-1 shrink-0">h</span>
                  </div>
                </div>

                {/* 3. 交通費・手当（任意） */}
                <div className="flex items-center bg-[#F2F2F7]/85 border border-transparent focus-within:border-[#1C1C1E] focus-within:bg-white rounded-[12px] px-3.5 py-2.5 transition">
                  <span className="text-xs font-medium text-[#AEAEB2] mr-1.5 shrink-0">+ ¥</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    enterKeyHint="done"
                    value={allowanceStr}
                    onChange={(e) => setAllowanceStr(e.target.value)}
                    placeholder="交通費・手当（任意）"
                    className="w-full bg-transparent text-sm tabular-nums text-[#1C1C1E] placeholder:text-[#AEAEB2] outline-none"
                  />
                </div>

                {/* 4. 概算プレビュー */}
                <div className="ios-inset px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-xs text-[#8E8E93]">概算</span>
                  <span className="text-lg font-bold tabular-nums text-emerald-700">
                    {formatYen(previewAmount)}
                  </span>
                </div>
              </div>

              {/* Pinned Footer */}
              <div className="shrink-0 px-5 pt-2.5 pb-4 bg-white border-t border-black/[0.05] safe-bottom flex gap-2">
                {editingItem && (
                  <button
                    type="button"
                    onClick={() => handleDelete(editingItem)}
                    disabled={saving}
                    className="w-12 h-12 rounded-[14px] bg-red-50 text-red-600 active:bg-red-100 flex items-center justify-center shrink-0 transition disabled:opacity-40"
                    aria-label="削除"
                    title="削除"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 h-12 rounded-[14px] bg-[#1C1C1E] active:opacity-80 text-white font-semibold text-sm transition active:scale-[0.98] disabled:opacity-40"
                >
                  {saving ? '保存中...' : editingId ? '変更を保存' : '追加する'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Modal (収入・支出の記録モーダルと統一デザイン) */}
      {confirmTarget && (
        <div
          className="animate-ios-fade fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmTarget(null);
          }}
        >
          <div className="animate-ios-sheet w-full max-w-lg rounded-t-[28px] sm:rounded-[22px] bg-white shadow-xl flex flex-col max-h-[calc(92dvh-env(safe-area-inset-top))] overflow-hidden">
            {/* Header */}
            <div className="shrink-0 bg-white px-5 pt-2.5 pb-3 border-b border-black/[0.05]">
              <div className="w-9 h-1 rounded-full bg-black/15 mx-auto mb-3 sm:hidden" />
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-lg font-bold text-[#1C1C1E] truncate">
                  {confirmTarget.label}
                </h3>
                <button
                  type="button"
                  onClick={() => setConfirmTarget(null)}
                  className="w-8 h-8 rounded-full bg-black/[0.05] active:bg-black/[0.1] flex items-center justify-center text-[#8E8E93] shrink-0 transition"
                  aria-label="閉じる"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <form onSubmit={handleConfirm} className="flex flex-col min-h-0">
              <div className="overflow-y-auto overscroll-contain px-5 pt-4 pb-3 space-y-3">
                {/* 1. 日付（左上・塗りつぶしなし・1タップでカレンダー表示） */}
                <div className="flex items-center">
                  <label className="relative inline-flex items-center gap-1.5 py-0.5 text-xs text-neutral-600 hover:text-neutral-900 cursor-pointer select-none overflow-hidden">
                    <Calendar className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    <span className="font-medium tabular-nums">{formatDateShort(confirmDate)}</span>
                    <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    <input
                      type="date"
                      value={confirmDate}
                      onChange={(e) => {
                        if (e.target.value) setConfirmDate(e.target.value);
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

                {/* 2. 名称 */}
                <input
                  type="text"
                  value={confirmName}
                  autoComplete="off"
                  enterKeyHint="done"
                  onChange={(e) => setConfirmName(e.target.value)}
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
                    value={confirmAmountStr}
                    onChange={(e) => setConfirmAmountStr(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder="0"
                    className="w-full bg-transparent text-3xl font-bold tabular-nums text-[#1C1C1E] outline-none placeholder:text-[#C7C7CC]"
                  />
                  {confirmAmountStr && (
                    <button
                      type="button"
                      onClick={() => setConfirmAmountStr('')}
                      className="text-xs px-2.5 py-1 rounded-full bg-black/[0.06] text-[#636366] active:bg-black/[0.12] shrink-0 transition"
                    >
                      クリア
                    </button>
                  )}
                </div>
              </div>

              {/* Pinned Bottom Button */}
              <div className="shrink-0 px-5 pt-2.5 pb-4 bg-white border-t border-black/[0.05] safe-bottom">
                <button
                  type="submit"
                  disabled={confirming || !Number(confirmAmountStr)}
                  className="w-full py-3.5 rounded-[14px] bg-[#1C1C1E] active:opacity-80 text-white font-semibold text-sm transition active:scale-[0.98] disabled:opacity-40"
                >
                  {confirming
                    ? '反映中...'
                    : `確定${Number(confirmAmountStr) ? `（現金残高 +${formatYen(Number(confirmAmountStr))}）` : ''}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <FloatingMonthBar
        yearMonth={yearMonth}
        currentYearMonth={today.slice(0, 7)}
        onChangeYearMonth={setYearMonth}
      />
    </div>
  );
};
