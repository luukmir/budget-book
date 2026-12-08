import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { PlannedSalary } from '../../shared/types';
import { api } from '../lib/api';
import { formatDateShort, formatYearMonth, formatYen, shiftYearMonth } from '../lib/format';

interface SalaryTabProps {
  today: string;
  initialYearMonth?: string | null;
  refreshKey: number;
  onChanged: () => void;
}

export const SalaryTab: React.FC<SalaryTabProps> = ({
  today,
  initialYearMonth,
  refreshKey,
  onChanged,
}) => {
  const [yearMonth, setYearMonth] = useState(initialYearMonth || today.slice(0, 7));

  useEffect(() => {
    if (initialYearMonth) {
      setYearMonth(initialYearMonth);
    }
  }, [initialYearMonth]);

  const [items, setItems] = useState<PlannedSalary[]>([]);
  const [loading, setLoading] = useState(false);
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
  const [confirmAmountStr, setConfirmAmountStr] = useState('');
  const [confirmDate, setConfirmDate] = useState(today);
  const [confirming, setConfirming] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.getPlannedSalaries(yearMonth);
      setItems(res.plannedSalaries);
    } catch (err) {
      setError(err instanceof Error ? err.message : '読み込みに失敗しました');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [yearMonth, refreshKey]);

  const plannedTotal = useMemo(
    () => items.filter((i) => i.status === 'planned').reduce((s, i) => s + i.estimatedAmount, 0),
    [items]
  );

  const confirmedTotal = useMemo(
    () =>
      items
        .filter((i) => i.status === 'confirmed')
        .reduce((s, i) => s + (i.confirmedAmount ?? i.estimatedAmount), 0),
    [items]
  );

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

  const adjustHoursQuick = async (item: PlannedSalary, deltaHours: number) => {
    const nextHours = Math.max(0, Math.round((item.hours + deltaHours) * 100) / 100);
    try {
      await api.updatePlannedSalary(item.id, {
        label: item.label,
        hourlyRate: item.hourlyRate,
        hours: nextHours,
        extraAllowance: item.extraAllowance,
      });
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新に失敗しました');
    }
  };

  const handleDelete = async (item: PlannedSalary) => {
    if (!window.confirm(`「${item.label}」を削除しますか？`)) return;
    await api.deletePlannedSalary(item.id);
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
    setConfirmAmountStr(String(item.estimatedAmount));
    setConfirmDate(today);
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmTarget) return;
    const actualAmount = Number(confirmAmountStr.replace(/[^\d]/g, ''));
    if (!actualAmount || actualAmount <= 0) return;
    setConfirming(true);
    try {
      await api.confirmPlannedSalary(confirmTarget.id, {
        actualAmount,
        date: confirmDate,
      });
      setConfirmTarget(null);
      setMessage(`「${confirmTarget.label}」を給料枠で入金確定しました`);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '確定に失敗しました');
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Month Navigator */}
      <div className="flex items-center justify-between rounded-2xl bg-white border border-neutral-200 px-3 py-2.5">
        <button
          type="button"
          onClick={() => setYearMonth((ym) => shiftYearMonth(ym, -1))}
          className="p-2 rounded-lg bg-neutral-100 text-neutral-600 hover:text-neutral-900"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="text-center">
          <div className="text-sm font-bold text-neutral-900">{formatYearMonth(yearMonth)} の予定給料</div>
        </div>
        <button
          type="button"
          onClick={() => setYearMonth((ym) => shiftYearMonth(ym, 1))}
          className="p-2 rounded-lg bg-neutral-100 text-neutral-600 hover:text-neutral-900"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Summary Card */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-4">
        <div className="flex items-end justify-between">
          <div>
            <div className="text-xs text-neutral-500">予定給料 合計（未確定）</div>
            <div className="text-3xl font-bold tabular-nums text-neutral-900 mt-0.5">
              {formatYen(plannedTotal)}
            </div>
          </div>
          {confirmedTotal > 0 && (
            <div className="text-right">
              <div className="text-[10px] text-neutral-500">入金確定済</div>
              <div className="text-sm font-bold tabular-nums text-emerald-700">
                {formatYen(confirmedTotal)}
              </div>
            </div>
          )}
        </div>

        <div className="flex gap-2 mt-4">
          <button
            type="button"
            onClick={openNewForm}
            className="flex-1 py-2.5 px-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition"
          >
            <Plus className="w-4 h-4" />
            予定給料を追加
          </button>
          <button
            type="button"
            onClick={handleCopyPrev}
            className="py-2.5 px-3 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-800 font-medium text-xs flex items-center gap-1.5 transition"
          >
            <Copy className="w-3.5 h-3.5" />
            前月からコピー
          </button>
        </div>
      </section>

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

      {/* Add / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl bg-white border border-neutral-300 p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-neutral-900">
              {editingId ? '予定給料を編集' : '予定給料を追加'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1 text-neutral-400 hover:text-neutral-900"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div>
            <label className="block text-xs text-neutral-500 mb-1">ラベル（勤務先・案件名）</label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="例: 塾講師、カフェバイト、TA"
              className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 focus:border-neutral-900 focus:bg-white px-3 py-2 text-sm text-neutral-900 outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs text-neutral-500 mb-1">時給（円）</label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={hourlyRateStr}
                onChange={(e) => setHourlyRateStr(e.target.value)}
                placeholder="1300"
                className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 focus:border-neutral-900 focus:bg-white px-3 py-2 text-sm tabular-nums text-neutral-900 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">時間（h・小数可）</label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.25"
                value={hoursStr}
                onChange={(e) => setHoursStr(e.target.value)}
                placeholder="40.5"
                className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 focus:border-neutral-900 focus:bg-white px-3 py-2 text-sm tabular-nums text-neutral-900 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-neutral-500 mb-1">交通費・手当など加算（任意・円）</label>
            <input
              type="number"
              inputMode="numeric"
              value={allowanceStr}
              onChange={(e) => setAllowanceStr(e.target.value)}
              placeholder="0"
              className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 focus:border-neutral-900 focus:bg-white px-3 py-2 text-sm tabular-nums text-neutral-900 outline-none"
            />
          </div>

          <div className="rounded-xl bg-[#f6f7f9] px-3.5 py-2.5 flex items-center justify-between">
            <span className="text-xs text-neutral-500">概算金額（時給 × 時間 + 手当）</span>
            <span className="text-lg font-bold tabular-nums text-emerald-700">
              {formatYen(previewAmount)}
            </span>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-sm transition disabled:opacity-40"
          >
            {saving ? '保存中...' : editingId ? '変更を保存' : '追加する'}
          </button>
        </form>
      )}

      {/* List */}
      {loading && items.length === 0 ? (
        <div className="text-center py-8 text-sm text-neutral-400">読み込み中...</div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl bg-white border border-neutral-200 p-8 text-center">
          <Clock className="w-7 h-7 text-neutral-300 mx-auto mb-2" />
          <p className="text-sm text-neutral-600">{formatYearMonth(yearMonth)} の予定給料はまだありません</p>
          <p className="text-xs text-neutral-400 mt-1">
            ラベル・時給・時間を登録すると概算額が買付余力に反映されます
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const confirmed = item.status === 'confirmed';
            const isOverdue = !confirmed && item.estimatedAmount > 0 && `${item.yearMonth}-23` <= today;
            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-4 space-y-3 ${
                  confirmed
                    ? 'bg-neutral-50 border-neutral-200/80'
                    : isOverdue
                      ? 'bg-amber-50/70 border-amber-300'
                      : 'bg-white border-neutral-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-neutral-900">{item.label}</span>
                      {confirmed ? (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                          入金確定済
                        </span>
                      ) : isOverdue ? (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-bold">
                          反映漏れ（23日超過）
                        </span>
                      ) : (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600 font-medium">
                          予定（23日見込）
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-neutral-500 mt-1 tabular-nums">
                      時給 {formatYen(item.hourlyRate)} × <strong className="text-neutral-800">{item.hours}h</strong>
                      {item.extraAllowance !== 0 && (
                        <span> {formatYen(item.extraAllowance, true)}</span>
                      )}
                    </div>
                    {confirmed && item.confirmedAmount !== null && item.confirmedAmount !== undefined && (
                      <div className="text-[11px] text-emerald-700 mt-1 tabular-nums">
                        実振込 {formatYen(item.confirmedAmount)}
                        {item.confirmedDate
                          ? `（${formatDateShort(item.confirmedDate)} 現金プール反映済・重複なし）`
                          : '（現金プール反映済）'}
                      </div>
                    )}
                  </div>

                  <div className="text-right">
                    <div className="text-lg font-bold tabular-nums text-neutral-900">
                      {formatYen(
                        confirmed && item.confirmedAmount ? item.confirmedAmount : item.estimatedAmount
                      )}
                    </div>
                    <div className="text-[10px] text-neutral-400">{confirmed ? '確定額' : '概算'}</div>
                  </div>
                </div>

                {!confirmed && (
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-100">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => adjustHoursQuick(item, -0.5)}
                        className="px-2 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-[11px] text-neutral-700 tabular-nums"
                      >
                        -0.5h
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustHoursQuick(item, 0.5)}
                        className="px-2 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-[11px] text-neutral-700 tabular-nums"
                      >
                        +0.5h
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustHoursQuick(item, 1)}
                        className="px-2 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-[11px] text-neutral-700 tabular-nums"
                      >
                        +1h
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustHoursQuick(item, 4)}
                        className="px-2 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-[11px] text-neutral-700 tabular-nums"
                      >
                        +4h
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditForm(item)}
                        className="p-2 rounded-lg bg-neutral-100 text-neutral-600 hover:text-neutral-900"
                        aria-label="編集"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="p-2 rounded-lg bg-neutral-100 text-neutral-500 hover:text-red-600"
                        aria-label="削除"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openConfirmModal(item)}
                        className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-semibold flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        入金確定
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Confirm Modal */}
      {confirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmTarget(null);
          }}
        >
          <form
            onSubmit={handleConfirm}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-neutral-200 p-5 space-y-4 shadow-xl max-h-[calc(92dvh-env(safe-area-inset-top))] overflow-y-auto overscroll-contain safe-bottom"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-neutral-900">
                  「{confirmTarget.label}」を入金確定
                </h3>
                <p className="text-xs text-neutral-500">
                  「給料枠」として現金プールに加算し、予定から確定へ切り替えます
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                className="p-2 rounded-lg bg-neutral-100 text-neutral-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs text-neutral-500 mb-1">
                実際の振込金額（概算 {formatYen(confirmTarget.estimatedAmount)}・変更可）
              </label>
              <div className="flex items-center bg-[#f6f7f9] border border-neutral-200 focus-within:border-neutral-900 focus-within:bg-white rounded-xl px-3.5 py-2.5">
                <span className="text-lg font-bold text-neutral-400 mr-1.5">¥</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={confirmAmountStr}
                  onChange={(e) => setConfirmAmountStr(e.target.value.replace(/[^\d]/g, ''))}
                  className="w-full bg-transparent text-xl font-bold tabular-nums text-neutral-900 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-neutral-500 mb-1">
                入金日（23日以前でも重複せず切り替わります）
              </label>
              <input
                type="date"
                value={confirmDate}
                onChange={(e) => setConfirmDate(e.target.value)}
                className="block w-full min-w-0 max-w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-xs text-neutral-900"
              />
            </div>

            <button
              type="submit"
              disabled={confirming}
              className="w-full py-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-sm transition disabled:opacity-40"
            >
              {confirming ? '処理中...' : '給料として現金プールへ反映する'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
