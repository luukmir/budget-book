import React, { useEffect, useState } from 'react';
import {
  CreditCard,
  Download,
  Plus,
  Save,
  Scale,
  Settings2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  EXPENSE_SOURCES,
  SOURCE_LABELS,
  type BalanceAdjustment,
  type CardSettlement,
  type DashboardSummary,
  type ExpenseSource,
  type QuickPreset,
} from '../../shared/types';
import { api } from '../lib/api';
import { formatDateShort, formatYen } from '../lib/format';

interface SettingsTabProps {
  dashboard: DashboardSummary;
  presets: QuickPreset[];
  onChanged: () => void;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  dashboard,
  presets,
  onChanged,
}) => {
  const [actualBalanceStr, setActualBalanceStr] = useState(String(dashboard.cashPool));
  const [reconcileNote, setReconcileNote] = useState('');
  const [reconciling, setReconciling] = useState(false);

  const [initialCashStr, setInitialCashStr] = useState(
    String(dashboard.settings.initialCashPool)
  );
  const [safetyBufferStr, setSafetyBufferStr] = useState(
    String(dashboard.settings.safetyBuffer)
  );
  const [autoSettle, setAutoSettle] = useState(dashboard.settings.autoSettleCards);
  const [savingSettings, setSavingSettings] = useState(false);

  const [presetKind, setPresetKind] = useState<'expense' | 'income'>('expense');
  const [presetName, setPresetName] = useState('');
  const [presetAmountStr, setPresetAmountStr] = useState('');
  const [presetSource, setPresetSource] = useState<string>('smbc');

  const [settlements, setSettlements] = useState<CardSettlement[]>([]);
  const [adjustments, setAdjustments] = useState<BalanceAdjustment[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = async () => {
    const [sRes, aRes] = await Promise.all([api.getSettlements(), api.getAdjustments()]);
    setSettlements(sRes.settlements);
    setAdjustments(aRes.adjustments);
  };

  useEffect(() => {
    setActualBalanceStr(String(dashboard.cashPool));
    setInitialCashStr(String(dashboard.settings.initialCashPool));
    setSafetyBufferStr(String(dashboard.settings.safetyBuffer));
    setAutoSettle(dashboard.settings.autoSettleCards);
    loadLogs().catch(console.error);
  }, [dashboard]);

  const showToast = (msg: string) => {
    setToast(msg);
    setError(null);
    setTimeout(() => setToast(null), 3500);
  };

  const parsedActual = Number(actualBalanceStr.replace(/[^\d-]/g, ''));
  const reconcileDelta = Number.isFinite(parsedActual) ? parsedActual - dashboard.cashPool : 0;

  const handleReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(parsedActual)) return;
    setReconciling(true);
    setError(null);
    try {
      const res = await api.reconcileBalance({
        actualBalance: parsedActual,
        note: reconcileNote.trim() || undefined,
      });
      setReconcileNote('');
      showToast(
        res.delta === 0
          ? '残高はすでに一致しています'
          : `残高を合わせました（調整額 ${formatYen(res.delta, true)}）`
      );
      await loadLogs();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '残高合わせに失敗しました');
    } finally {
      setReconciling(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setError(null);
    try {
      await api.updateSettings({
        initialCashPool: Number(initialCashStr) || 0,
        safetyBuffer: Math.max(0, Number(safetyBufferStr) || 0),
        autoSettleCards: autoSettle,
      });
      showToast('設定を保存しました');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存に失敗しました');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddPreset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!presetName.trim()) return;
    try {
      await api.createPreset({
        kind: presetKind,
        name: presetName.trim(),
        amount: presetAmountStr ? Number(presetAmountStr) : null,
        source: presetSource,
      });
      setPresetName('');
      setPresetAmountStr('');
      showToast('クイック入力プリセットを追加しました');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '追加に失敗しました');
    }
  };

  const handleDeletePreset = async (id: number) => {
    await api.deletePreset(id);
    onChanged();
  };

  const handleDeleteSettlement = async (id: number) => {
    if (!window.confirm('この精算記録を取り消しますか？（現金プールとカード拘束金が元に戻ります）')) {
      return;
    }
    await api.deleteSettlement(id);
    await loadLogs();
    onChanged();
  };

  const handleDeleteAdjustment = async (id: number) => {
    if (!window.confirm('この残高調整を取り消しますか？')) return;
    await api.deleteAdjustment(id);
    await loadLogs();
    onChanged();
  };

  return (
    <div className="space-y-4 pb-4">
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

      {/* 1. Balance Reconciliation */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-4 space-y-3">
        <div>
          <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-1.5">
            <Scale className="w-4 h-4 text-neutral-600" />
            残高合わせ（棚卸し）
          </h2>
          <p className="text-[11px] text-neutral-500 mt-0.5">
            手入力のズレが出たら、今の実際の残高（財布＋口座）を入れるだけで調整できます
          </p>
        </div>

        <form onSubmit={handleReconcile} className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-[#f6f7f9] p-3">
              <div className="text-neutral-500">アプリ上の現金プール</div>
              <div className="text-base font-bold tabular-nums text-neutral-900 mt-0.5">
                {formatYen(dashboard.cashPool)}
              </div>
            </div>
            <div className="rounded-xl bg-[#f6f7f9] p-3">
              <div className="text-neutral-500">差額（自動調整）</div>
              <div
                className={`text-base font-bold tabular-nums mt-0.5 ${
                  reconcileDelta === 0
                    ? 'text-neutral-400'
                    : reconcileDelta > 0
                      ? 'text-emerald-700'
                      : 'text-red-600'
                }`}
              >
                {formatYen(reconcileDelta, true)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs text-neutral-500 mb-1">現在の実際の残高（円）</label>
              <input
                type="number"
                inputMode="numeric"
                value={actualBalanceStr}
                onChange={(e) => setActualBalanceStr(e.target.value)}
                className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 focus:border-neutral-900 focus:bg-white px-3 py-2 text-sm font-bold tabular-nums text-neutral-900 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">メモ（任意）</label>
              <input
                type="text"
                value={reconcileNote}
                onChange={(e) => setReconcileNote(e.target.value)}
                placeholder="例: 口座残高確認"
                className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 focus:border-neutral-900 focus:bg-white px-3 py-2 text-sm text-neutral-900 outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={reconciling || reconcileDelta === 0}
            className="w-full py-2.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-xs transition disabled:opacity-35"
          >
            {reconciling ? '調整中...' : 'この残高に合わせる'}
          </button>
        </form>
      </section>

      {/* 2. Basic Settings */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-4 space-y-3">
        <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-1.5">
          <Settings2 className="w-4 h-4 text-neutral-600" />
          基本設定・ルール
        </h2>

        <form onSubmit={handleSaveSettings} className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs text-neutral-500 mb-1">開始時の初期残高（円）</label>
              <input
                type="number"
                inputMode="numeric"
                value={initialCashStr}
                onChange={(e) => setInitialCashStr(e.target.value)}
                className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-sm tabular-nums text-neutral-900 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">安全枠（余力から除外）</label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={safetyBufferStr}
                onChange={(e) => setSafetyBufferStr(e.target.value)}
                className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-sm tabular-nums text-neutral-900 outline-none"
              />
            </div>
          </div>

          <label className="flex items-center justify-between p-3 rounded-xl bg-[#f6f7f9] cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-neutral-800">
                引き落とし日にカードを自動精算
              </div>
              <div className="text-[11px] text-neutral-500">
                三井住友カード(26日)・JCBカード(10日)・ビューカード(4日)／土日祝は翌平日
              </div>
            </div>
            <input
              type="checkbox"
              checked={autoSettle}
              onChange={(e) => setAutoSettle(e.target.checked)}
              className="w-5 h-5 accent-neutral-900 rounded"
            />
          </label>

          <button
            type="submit"
            disabled={savingSettings}
            className="w-full py-2.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-40"
          >
            <Save className="w-3.5 h-3.5" />
            {savingSettings ? '保存中...' : '設定を保存'}
          </button>
        </form>
      </section>

      {/* 3. Quick Input Presets */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-4 space-y-3">
        <div>
          <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-neutral-600" />
            クイック入力プリセット
          </h2>
          <p className="text-[11px] text-neutral-500">
            入力画面にワンタップボタンとして並びます
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <div
              key={p.id}
              className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-neutral-100 text-xs text-neutral-800"
            >
              <span>
                {p.name}
                {p.amount ? ` ¥${p.amount.toLocaleString()}` : ''}
              </span>
              <span className="text-[10px] text-neutral-400">
                {p.kind === 'expense'
                  ? SOURCE_LABELS[p.source as ExpenseSource] ?? p.source
                  : p.source === 'salary'
                    ? '給料'
                    : '臨時'}
              </span>
              <button
                type="button"
                onClick={() => handleDeletePreset(p.id)}
                className="p-0.5 text-neutral-400 hover:text-red-600"
                aria-label="削除"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>

        <form onSubmit={handleAddPreset} className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          <select
            value={presetKind}
            onChange={(e) => {
              const k = e.target.value as 'expense' | 'income';
              setPresetKind(k);
              setPresetSource(k === 'expense' ? 'smbc' : 'salary');
            }}
            className="rounded-xl bg-[#f6f7f9] border border-neutral-200 px-2.5 py-2 text-xs text-neutral-900"
          >
            <option value="expense">支出</option>
            <option value="income">収入</option>
          </select>

          <select
            value={presetSource}
            onChange={(e) => setPresetSource(e.target.value)}
            className="rounded-xl bg-[#f6f7f9] border border-neutral-200 px-2.5 py-2 text-xs text-neutral-900"
          >
            {presetKind === 'expense' ? (
              EXPENSE_SOURCES.map((src) => (
                <option key={src} value={src}>
                  {SOURCE_LABELS[src]}
                </option>
              ))
            ) : (
              <>
                <option value="salary">給料枠</option>
                <option value="extra">臨時収入枠</option>
              </>
            )}
          </select>

          <input
            type="text"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="名前 (例: 学食)"
            className="rounded-xl bg-[#f6f7f9] border border-neutral-200 px-2.5 py-2 text-xs text-neutral-900 outline-none"
          />

          <div className="flex gap-1.5">
            <input
              type="number"
              inputMode="numeric"
              value={presetAmountStr}
              onChange={(e) => setPresetAmountStr(e.target.value)}
              placeholder="金額(任意)"
              className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-2.5 py-2 text-xs text-neutral-900 outline-none"
            />
            <button
              type="submit"
              className="px-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white transition"
              aria-label="プリセット追加"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </form>
      </section>

      {/* 4. Logs */}
      {(settlements.length > 0 || adjustments.length > 0) && (
        <section className="rounded-2xl bg-white border border-neutral-200 p-4 space-y-3">
          <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-1.5">
            <CreditCard className="w-4 h-4 text-neutral-600" />
            カード精算・残高調整ログ
          </h2>

          {settlements.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] text-neutral-500">カード精算履歴</div>
              {settlements.slice(0, 10).map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between text-xs bg-[#f6f7f9] rounded-xl px-3 py-2"
                >
                  <div>
                    <span className="text-neutral-800 font-medium">
                      {formatDateShort(s.settlementDate)} {SOURCE_LABELS[s.cardSource]}
                    </span>
                    <span className="text-[10px] text-neutral-400 ml-1.5">
                      {s.mode === 'auto' ? '自動' : s.mode === 'manual_full' ? '全額手動' : '金額指定'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold tabular-nums text-neutral-900">
                      {formatYen(s.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteSettlement(s.id)}
                      className="p-1 text-neutral-400 hover:text-red-600"
                      aria-label="精算を取り消す"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {adjustments.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] text-neutral-500">残高合わせ履歴</div>
              {adjustments.slice(0, 10).map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between text-xs bg-[#f6f7f9] rounded-xl px-3 py-2"
                >
                  <div>
                    <span className="text-neutral-800">
                      {formatDateShort(a.date)} {a.note || '残高合わせ'}
                    </span>
                    <span className="text-[10px] text-neutral-400 ml-1.5">
                      → {formatYen(a.actualBalance)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-bold tabular-nums ${
                        a.delta >= 0 ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {formatYen(a.delta, true)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteAdjustment(a.id)}
                      className="p-1 text-neutral-400 hover:text-red-600"
                      aria-label="調整を取り消す"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 5. Export */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-1.5">
            <Download className="w-4 h-4 text-neutral-600" />
            データバックアップ
          </h2>
          <p className="text-[11px] text-neutral-500">JSON / CSV形式で全データを書き出せます</p>
        </div>
        <div className="flex gap-2">
          <a
            href="/api/export?format=csv"
            className="px-3 py-2 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-xs font-semibold text-neutral-800"
          >
            CSV
          </a>
          <a
            href="/api/export?format=json"
            className="px-3 py-2 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-xs font-semibold text-neutral-800"
          >
            JSON
          </a>
        </div>
      </section>
    </div>
  );
};
