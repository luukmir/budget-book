import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronDown, Plus, Save, Trash2 } from 'lucide-react';
import {
  CARD_DEFINITIONS,
  CARD_SOURCES,
  EXPENSE_SOURCES,
  FUNDING_SOURCE_LABELS,
  isCardSource,
  SOURCE_LABELS,
  WALLET_LABELS,
  WALLET_SOURCES,
  type CardSchedules,
  type CardSource,
  type DashboardSummary,
  type ExpenseSource,
  type QuickPreset,
  type TransferFundingSource,
  type TransferTargetWallet,
  type WalletSource,
} from '../../shared/types';
import { calculateCardDueDate } from '../../shared/holidays';
import { api } from '../lib/api';
import { ensureSettingsLogs, useDataCache } from '../lib/dataCache';
import { formatDateShort, formatYen } from '../lib/format';
import { InfoButton } from './InfoButton';
import { IosSwitch } from './IosSwitch';

interface SettingsTabProps {
  dashboard: DashboardSummary;
  presets: QuickPreset[];
  refreshKey: number;
  onChanged: () => void;
}

const WALLET_DOT: Record<WalletSource, string> = {
  cash: 'bg-neutral-500',
  paypay: 'bg-rose-500',
  suica: 'bg-lime-600',
};

export const SettingsTab: React.FC<SettingsTabProps> = ({
  dashboard,
  presets,
  refreshKey,
  onChanged,
}) => {
  // 1. PayPay / Suica deposit (top of Settings tab)
  const [targetWallet, setTargetWallet] = useState<TransferTargetWallet>('paypay');
  const [fundingSource, setFundingSource] = useState<TransferFundingSource>('cash');
  const [transferAmountStr, setTransferAmountStr] = useState('');
  const [transferDate, setTransferDate] = useState(dashboard.today);
  const [transferMemo, setTransferMemo] = useState('');
  const [submittingTransfer, setSubmittingTransfer] = useState(false);

  // 2. Balance reconciliation (cash / paypay / suica)
  const [reconcileWallet, setReconcileWallet] = useState<WalletSource>('cash');
  const [actualBalanceStr, setActualBalanceStr] = useState(String(dashboard.cashPool));
  const [reconcileNote, setReconcileNote] = useState('');
  const [reconciling, setReconciling] = useState(false);

  // 3. Basic settings
  const [safetyBufferStr, setSafetyBufferStr] = useState(
    String(dashboard.settings.safetyBuffer)
  );
  const [autoSettle, setAutoSettle] = useState(dashboard.settings.autoSettleCards);
  const [cardSchedules, setCardSchedules] = useState<CardSchedules>(
    dashboard.settings.cardSchedules
  );
  const [savingSettings, setSavingSettings] = useState(false);

  // 4. Quick presets
  const [presetKind, setPresetKind] = useState<'expense' | 'income'>('expense');
  const [presetName, setPresetName] = useState('');
  const [presetAmountStr, setPresetAmountStr] = useState('');
  const [presetSource, setPresetSource] = useState<string>('smbc');

  // 5. Logs
  const { settlements: cachedSettlements, adjustments: cachedAdjustments } = useDataCache();
  const settlements = cachedSettlements ?? [];
  const adjustments = cachedAdjustments ?? [];
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const walletBalanceMap: Record<WalletSource, number> = {
    cash: dashboard.cashPool,
    paypay: dashboard.paypayBalance,
    suica: dashboard.suicaBalance,
  };

  const loadLogs = (force = false) => ensureSettingsLogs(refreshKey, force);

  useEffect(() => {
    setActualBalanceStr(String(walletBalanceMap[reconcileWallet]));
    setSafetyBufferStr(String(dashboard.settings.safetyBuffer));
    setAutoSettle(dashboard.settings.autoSettleCards);
    setCardSchedules(dashboard.settings.cardSchedules);
    loadLogs(false).catch(console.error);
  }, [dashboard, refreshKey]);

  const handleSelectReconcileWallet = (w: WalletSource) => {
    setReconcileWallet(w);
    setActualBalanceStr(String(walletBalanceMap[w]));
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setError(null);
    setTimeout(() => setToast(null), 3500);
  };

  const handleSelectTargetWallet = (wallet: TransferTargetWallet) => {
    setTargetWallet(wallet);
    setFundingSource(wallet === 'paypay' ? 'cash' : 'view');
  };

  const parsedTransferAmount = useMemo(() => {
    const cleaned = transferAmountStr.replace(/[^\d]/g, '');
    return cleaned ? Number(cleaned) : 0;
  }, [transferAmountStr]);

  const autoTransferDueDate = useMemo(() => {
    if (!isCardSource(fundingSource)) return null;
    return calculateCardDueDate(
      fundingSource,
      transferDate || dashboard.today,
      dashboard.settings.cardSchedules
    );
  }, [fundingSource, transferDate, dashboard.today, dashboard.settings.cardSchedules]);

  const fundingOptions: Array<{
    id: TransferFundingSource;
    label: string;
  }> =
    targetWallet === 'paypay'
      ? [
          { id: 'cash', label: '現金からチャージ' },
          { id: 'direct', label: '残高のみ追加' },
        ]
      : [
          { id: 'view', label: 'ビューカードからチャージ' },
          { id: 'direct', label: '残高のみ追加' },
        ];

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsedTransferAmount || parsedTransferAmount <= 0) {
      setError('入金額を1円以上で入力してください');
      return;
    }
    setSubmittingTransfer(true);
    setError(null);
    try {
      await api.createTransfer({
        targetWallet,
        fundingSource,
        amount: parsedTransferAmount,
        date: transferDate || dashboard.today,
        dueDate: isCardSource(fundingSource) ? autoTransferDueDate : null,
        memo: transferMemo.trim() || null,
      });
      const label = WALLET_LABELS[targetWallet];
      const msg =
        fundingSource === 'direct'
          ? `${label} に ${formatYen(parsedTransferAmount)} を追加しました（移動なし）`
          : `${FUNDING_SOURCE_LABELS[fundingSource]} → ${label} へ ${formatYen(parsedTransferAmount)} を入金しました`;
      setTransferAmountStr('');
      setTransferMemo('');
      showToast(msg);
      await loadLogs(true);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '入金の記録に失敗しました');
    } finally {
      setSubmittingTransfer(false);
    }
  };

  const currentReconcileExpected = walletBalanceMap[reconcileWallet];
  const parsedActual = Number(actualBalanceStr.replace(/[^\d-]/g, ''));
  const reconcileDelta = Number.isFinite(parsedActual)
    ? parsedActual - currentReconcileExpected
    : 0;

  const handleReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(parsedActual)) return;
    setReconciling(true);
    setError(null);
    try {
      const res = await api.reconcileBalance({
        wallet: reconcileWallet,
        actualBalance: parsedActual,
        note: reconcileNote.trim() || undefined,
      });
      setReconcileNote('');
      showToast(
        res.delta === 0
          ? `${WALLET_LABELS[reconcileWallet]}の残高はすでに一致しています`
          : `${WALLET_LABELS[reconcileWallet]}の残高を合わせました（調整額 ${formatYen(res.delta, true)}）`
      );
      await loadLogs(true);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '残高合わせに失敗しました');
    } finally {
      setReconciling(false);
    }
  };

  const updateCardSchedule = (
    card: CardSource,
    field: 'closingDay' | 'paymentDay',
    value: number
  ) => {
    setCardSchedules((prev) => ({
      ...prev,
      [card]: {
        ...prev[card],
        [field]: value,
      },
    }));
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setError(null);
    try {
      await api.updateSettings({
        safetyBuffer: Math.max(0, Number(safetyBufferStr) || 0),
        autoSettleCards: autoSettle,
        cardSchedules,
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
    if (!window.confirm('この精算記録を取り消しますか？（現金残高とカード拘束金が元に戻ります）')) {
      return;
    }
    await api.deleteSettlement(id);
    await loadLogs(true);
    onChanged();
  };

  const handleDeleteAdjustment = async (id: number) => {
    if (!window.confirm('この残高調整を取り消しますか？')) return;
    await api.deleteAdjustment(id);
    await loadLogs(true);
    onChanged();
  };

  return (
    <div className="space-y-4 pb-4">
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

      {/* 1. PayPay & Suica Charge / Deposit (Top of Settings) */}
      <section className="ios-card p-4 space-y-3.5">
        <h2 className="text-sm font-bold text-[#1C1C1E] flex items-center gap-1.5">
          <span>電子マネーチャージ</span>
          <InfoButton
            title="電子マネーチャージ"
            content="口座やビューカードからの残高移動、または割り勘受取・ポイントなどの単純な残高追加を記録できます。"
          />
        </h2>

        {/* Current 3-Wallet Balances Strip */}
        <div className="grid grid-cols-3 gap-2">
          {WALLET_SOURCES.map((w) => (
            <div key={w} className="ios-inset px-2.5 py-2">
              <div className="flex items-center gap-1 text-[10px] text-[#8E8E93]">
                <span className={`w-1.5 h-1.5 rounded-full ${WALLET_DOT[w]}`} />
                {WALLET_LABELS[w]}
              </div>
              <div className="text-xs font-bold tabular-nums text-[#1C1C1E] mt-0.5">
                {formatYen(walletBalanceMap[w])}
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleCreateTransfer} className="space-y-3">
          {/* Target Wallet Selector */}
          <div>
            <label className="block text-xs text-[#8E8E93] mb-1.5">入金先</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleSelectTargetWallet('paypay')}
                className={`py-2.5 px-3 rounded-[12px] border text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                  targetWallet === 'paypay'
                    ? 'bg-rose-50 text-rose-700 border-rose-400'
                    : 'bg-[#F2F2F7]/75 border-transparent text-[#636366]'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                PayPay に入金
              </button>
              <button
                type="button"
                onClick={() => handleSelectTargetWallet('suica')}
                className={`py-2.5 px-3 rounded-[12px] border text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                  targetWallet === 'suica'
                    ? 'bg-lime-50 text-lime-800 border-lime-500'
                    : 'bg-[#F2F2F7]/75 border-transparent text-[#636366]'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-lime-600" />
                Suica に入金
              </button>
            </div>
          </div>

          {/* Funding Source Selector */}
          <div>
            <label className="block text-xs text-[#8E8E93] mb-1.5">入金元</label>
            <div key={targetWallet} className="grid grid-cols-2 gap-2">
              {fundingOptions.map((opt) => {
                const active = fundingSource === opt.id;
                return (
                  <button
                    key={`${targetWallet}-${opt.id}`}
                    type="button"
                    onClick={() => setFundingSource(opt.id)}
                    className={`rounded-[12px] px-2 py-2.5 text-center text-xs font-semibold whitespace-nowrap transition ${
                      active
                        ? 'bg-[#1C1C1E] text-white'
                        : 'ios-inset text-[#1C1C1E] active:bg-black/[0.07]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date (top-left minimal picker) + Amount Input + Quick Pills */}
          <div>
            <div className="flex items-center mb-1.5">
              <label className="relative inline-flex items-center gap-1.5 py-0.5 text-xs text-neutral-600 hover:text-neutral-900 cursor-pointer select-none overflow-hidden">
                <Calendar className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                <span className="font-medium tabular-nums">{formatDateShort(transferDate)}</span>
                <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                <input
                  type="date"
                  value={transferDate}
                  onChange={(e) => {
                    if (e.target.value) setTransferDate(e.target.value);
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
            <div className="flex items-center bg-[#F2F2F7]/85 border border-transparent focus-within:border-[#1C1C1E] focus-within:bg-white rounded-[12px] px-3.5 py-2.5 transition">
              <span className="text-lg font-bold text-[#AEAEB2] mr-1.5">¥</span>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                enterKeyHint="done"
                value={transferAmountStr}
                onChange={(e) => setTransferAmountStr(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="0"
                className="w-full bg-transparent text-xl font-bold tabular-nums text-[#1C1C1E] outline-none placeholder:text-[#C7C7CC]"
              />
              {transferAmountStr && (
                <button
                  type="button"
                  onClick={() => setTransferAmountStr('')}
                  className="text-[11px] px-2.5 py-1 rounded-full bg-black/[0.06] text-[#636366] shrink-0"
                >
                  クリア
                </button>
              )}
            </div>
            <div className="flex gap-1.5 mt-2 overflow-x-auto no-scrollbar">
              {[1000, 3000, 5000, 10000, 20000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setTransferAmountStr(String(parsedTransferAmount + v))}
                  className="shrink-0 px-3 py-1 rounded-full bg-[#F2F2F7] active:bg-black/[0.08] text-xs text-[#3A3A3C] tabular-nums transition"
                >
                  +{v.toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          {/* Memo */}
          <div className="min-w-0">
            <label className="block text-xs text-[#8E8E93] mb-1">メモ（任意）</label>
            <input
              type="text"
              value={transferMemo}
              onChange={(e) => setTransferMemo(e.target.value)}
              placeholder={
                fundingSource === 'view'
                  ? '例: モバイルSuica オートチャージ'
                  : fundingSource === 'direct'
                    ? '例: 割り勘受取、ポイント還元'
                    : '例: 口座チャージ'
              }
              className="block w-full min-w-0 rounded-[12px] bg-[#F2F2F7]/85 border border-transparent focus:border-[#1C1C1E] focus:bg-white px-3 py-2 text-xs text-[#1C1C1E] placeholder:text-[#AEAEB2] outline-none"
            />
          </div>

          {/* Cashflow Preview */}
          {parsedTransferAmount > 0 && (
            <div className="ios-inset px-3 py-2.5 text-[11px] space-y-1 tabular-nums">
              {fundingSource === 'cash' && (
                <div className="flex items-center justify-between text-[#636366]">
                  <span>現金残高（移動元）</span>
                  <span className="font-semibold text-[#1C1C1E]">
                    {formatYen(dashboard.cashPool)} →{' '}
                    {formatYen(dashboard.cashPool - parsedTransferAmount)}
                  </span>
                </div>
              )}
              {isCardSource(fundingSource) && autoTransferDueDate && (
                <div className="flex items-center justify-between text-purple-800">
                  <span>
                    {FUNDING_SOURCE_LABELS[fundingSource]}（
                    {formatDateShort(autoTransferDueDate)} 引落）
                  </span>
                  <span className="font-semibold">+{formatYen(parsedTransferAmount)}</span>
                </div>
              )}
              <div className="flex items-center justify-between text-[#636366]">
                <span>
                  {WALLET_LABELS[targetWallet]}
                  {fundingSource === 'direct' ? '（直接増加・移動なし）' : '（入金先）'}
                </span>
                <span className="font-bold text-emerald-700">
                  {formatYen(walletBalanceMap[targetWallet])} →{' '}
                  {formatYen(walletBalanceMap[targetWallet] + parsedTransferAmount)}
                </span>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submittingTransfer || parsedTransferAmount <= 0}
            className="w-full py-3 rounded-[14px] bg-[#1C1C1E] active:opacity-80 text-white font-semibold text-xs transition disabled:opacity-35"
          >
            {submittingTransfer
              ? '記録中...'
              : parsedTransferAmount > 0
                ? `${WALLET_LABELS[targetWallet]}へ ${formatYen(parsedTransferAmount)} を入金する`
                : `${WALLET_LABELS[targetWallet]}へ入金する`}
          </button>
        </form>
      </section>

      {/* 2. Balance Reconciliation */}
      <section className="ios-card p-4 space-y-3">
        <h2 className="text-sm font-bold text-[#1C1C1E] flex items-center gap-1.5">
          <span>残高合わせ</span>
          <InfoButton
            title="残高合わせ"
            content="手入力のズレが出たら、現金残高・PayPay・Suicaそれぞれの今の実際の残高を入れるだけで差額を自動調整できます。"
          />
        </h2>

        {/* Wallet Selector for Reconciliation */}
        <div className="relative grid grid-cols-3 ios-segmented">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] rounded-[9px] ios-segmented-active transition-transform duration-250 ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform"
            style={{
              width: 'calc((100% - 6px) / 3)',
              transform: `translate3d(${WALLET_SOURCES.indexOf(reconcileWallet) * 100}%, 0, 0)`,
            }}
          />
          {WALLET_SOURCES.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => handleSelectReconcileWallet(w)}
              className={`relative z-10 py-1.5 rounded-[9px] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors duration-200 ${
                reconcileWallet === w
                  ? 'text-[#1C1C1E]'
                  : 'text-[#636366]'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${WALLET_DOT[w]}`} />
              {WALLET_LABELS[w]}
            </button>
          ))}
        </div>

        <form onSubmit={handleReconcile} className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="ios-inset p-3">
              <div className="text-[#8E8E93]">現在の記録</div>
              <div className="text-base font-bold tabular-nums text-[#1C1C1E] mt-0.5">
                {formatYen(currentReconcileExpected)}
              </div>
            </div>
            <div className="ios-inset p-3">
              <div className="text-[#8E8E93]">差額（自動調整）</div>
              <div
                className={`text-base font-bold tabular-nums mt-0.5 ${
                  reconcileDelta === 0
                    ? 'text-[#AEAEB2]'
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
              <label className="block text-xs text-[#8E8E93] mb-1">
                実際の残高（円）
              </label>
              <input
                type="number"
                inputMode="numeric"
                value={actualBalanceStr}
                onChange={(e) => setActualBalanceStr(e.target.value)}
                className="w-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent focus:border-[#1C1C1E] focus:bg-white px-3 py-2 text-base font-bold tabular-nums text-[#1C1C1E] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-[#8E8E93] mb-1">メモ（任意）</label>
              <input
                type="text"
                value={reconcileNote}
                onChange={(e) => setReconcileNote(e.target.value)}
                placeholder="例: 残高確認"
                className="w-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent focus:border-[#1C1C1E] focus:bg-white px-3 py-2 text-xs text-[#1C1C1E] placeholder:text-[#AEAEB2] outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={reconciling || reconcileDelta === 0}
            className="w-full py-3 rounded-[14px] bg-[#1C1C1E] active:opacity-80 text-white font-semibold text-xs transition disabled:opacity-35"
          >
            {reconciling ? '調整中...' : `${WALLET_LABELS[reconcileWallet]}をこの残高に合わせる`}
          </button>
        </form>
      </section>

      {/* 3. Basic Settings */}
      <section className="ios-card p-4 space-y-3">
        <h2 className="text-sm font-bold text-[#1C1C1E] flex items-center gap-1.5">
          <span>基本設定</span>
          <InfoButton
            title="基本設定"
            content="余力から除外する安全枠、カードの自動精算、および各カードの締め日・支払日を設定します。支払日が土日祝の場合は翌平日に自動調整され、変更内容は今後の新規登録や予定計算に反映されます。"
          />
        </h2>

        <form onSubmit={handleSaveSettings} className="space-y-3">
          <div>
            <label className="block text-xs text-[#8E8E93] mb-1">安全枠（余力から除外・円）</label>
            <input
              type="number"
              inputMode="numeric"
              min="0"
              value={safetyBufferStr}
              onChange={(e) => setSafetyBufferStr(e.target.value)}
              className="w-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent px-3 py-2 text-xs tabular-nums text-[#1C1C1E] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-[#8E8E93]">カードの締め日・支払日</label>
            <div className="ios-inset overflow-hidden divide-y divide-black/[0.05]">
              {CARD_SOURCES.map((card) => (
                <div
                  key={card}
                  className="px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: CARD_DEFINITIONS[card].color }}
                    />
                    <span className="text-xs font-medium text-[#1C1C1E] truncate">
                      {CARD_DEFINITIONS[card].label}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <label className="flex items-center gap-1 text-[10px] text-[#8E8E93]">
                      <span>締め日</span>
                      <select
                        value={cardSchedules[card].closingDay}
                        onChange={(e) =>
                          updateCardSchedule(card, 'closingDay', Number(e.target.value))
                        }
                        aria-label={`${CARD_DEFINITIONS[card].label}の締め日`}
                        className="rounded-[9px] bg-white border border-black/[0.08] px-1.5 py-1 text-xs tabular-nums text-[#1C1C1E] outline-none"
                      >
                        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                          <option key={d} value={d}>
                            {d === 31 ? '月末' : `${d}日`}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-1 text-[10px] text-[#8E8E93]">
                      <span>支払日</span>
                      <select
                        value={cardSchedules[card].paymentDay}
                        onChange={(e) =>
                          updateCardSchedule(card, 'paymentDay', Number(e.target.value))
                        }
                        aria-label={`${CARD_DEFINITIONS[card].label}の支払日`}
                        className="rounded-[9px] bg-white border border-black/[0.08] px-1.5 py-1 text-xs tabular-nums text-[#1C1C1E] outline-none"
                      >
                        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                          <option key={d} value={d}>
                            {d === 31 ? '月末' : `${d}日`}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between p-3 ios-inset">
            <span className="text-xs font-semibold text-[#1C1C1E]">
              引き落とし日にカードを自動精算
            </span>
            <IosSwitch
              checked={autoSettle}
              onChange={setAutoSettle}
              ariaLabel="引き落とし日にカードを自動精算"
            />
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="w-full py-3 rounded-[14px] bg-[#1C1C1E] active:opacity-80 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-40"
          >
            <Save className="w-3.5 h-3.5" />
            {savingSettings ? '保存中...' : '設定を保存'}
          </button>
        </form>
      </section>

      {/* 4. Quick Input Presets */}
      <section className="ios-card p-4 space-y-3">
        <h2 className="text-sm font-bold text-[#1C1C1E] flex items-center gap-1.5">
          <span>入力プリセット</span>
          <InfoButton
            title="入力プリセット"
            content="よく使う支出・収入を登録しておくと、入力画面にワンタップボタンとして並びます。"
          />
        </h2>

        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <div
              key={p.id}
              className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-[#F2F2F7] text-xs text-[#1C1C1E]"
            >
              <span>
                {p.name}
                {p.amount ? ` ¥${p.amount.toLocaleString()}` : ''}
              </span>
              <span className="text-[10px] text-[#8E8E93]">
                {p.kind === 'expense'
                  ? SOURCE_LABELS[p.source as ExpenseSource] ?? p.source
                  : p.source === 'salary'
                    ? '給料'
                    : '臨時'}
              </span>
              <button
                type="button"
                onClick={() => handleDeletePreset(p.id)}
                className="p-0.5 text-[#AEAEB2] active:text-red-600"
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
            className="rounded-[12px] bg-[#F2F2F7]/85 border border-transparent px-2.5 py-2 text-xs text-[#1C1C1E]"
          >
            <option value="expense">支出</option>
            <option value="income">収入</option>
          </select>

          <select
            value={presetSource}
            onChange={(e) => setPresetSource(e.target.value)}
            className="rounded-[12px] bg-[#F2F2F7]/85 border border-transparent px-2.5 py-2 text-xs text-[#1C1C1E]"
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
            className="rounded-[12px] bg-[#F2F2F7]/85 border border-transparent px-2.5 py-2 text-xs text-[#1C1C1E] placeholder:text-[#AEAEB2] outline-none"
          />

          <div className="flex gap-1.5">
            <input
              type="number"
              inputMode="numeric"
              value={presetAmountStr}
              onChange={(e) => setPresetAmountStr(e.target.value)}
              placeholder="金額"
              className="w-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent px-2.5 py-2 text-xs text-[#1C1C1E] placeholder:text-[#AEAEB2] outline-none"
            />
            <button
              type="submit"
              className="px-3 rounded-[12px] bg-[#1C1C1E] active:opacity-80 text-white transition shrink-0"
              aria-label="プリセット追加"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </form>
      </section>

      {/* 5. Logs */}
      {(settlements.length > 0 || adjustments.length > 0) && (
        <section className="ios-card p-4 space-y-3">
          <h2 className="text-sm font-bold text-[#1C1C1E] flex items-center gap-1.5">
            <span>操作履歴</span>
            <InfoButton
              title="操作履歴"
              content="カードの精算や残高合わせの最新履歴（各最大10件）を確認できます。ゴミ箱アイコンから各操作を取り消して元の残高に戻せます。"
            />
          </h2>

          {settlements.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] text-[#8E8E93]">カード精算</div>
              {settlements.slice(0, 10).map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between text-xs ios-inset px-3 py-2"
                >
                  <div>
                    <span className="text-[#1C1C1E] font-medium">
                      {formatDateShort(s.settlementDate)} {SOURCE_LABELS[s.cardSource]}
                    </span>
                    <span className="text-[10px] text-[#8E8E93] ml-1.5">
                      {s.mode === 'auto' ? '自動' : s.mode === 'manual_full' ? '全額手動' : '金額指定'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold tabular-nums text-[#1C1C1E]">
                      {formatYen(s.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteSettlement(s.id)}
                      className="p-1 text-[#AEAEB2] active:text-red-600"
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
              <div className="text-[11px] text-[#8E8E93]">残高合わせ</div>
              {adjustments.slice(0, 10).map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between gap-2 text-xs ios-inset px-3 py-2"
                >
                  <div className="min-w-0 flex items-center gap-1.5">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${WALLET_DOT[a.wallet]}`} />
                    <span className="text-[#1C1C1E] truncate">
                      {formatDateShort(a.date)} {WALLET_LABELS[a.wallet]} · {a.note || '残高合わせ'}
                    </span>
                    <span className="text-[10px] text-[#8E8E93] shrink-0">
                      → {formatYen(a.actualBalance)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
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
                      className="p-1 text-[#AEAEB2] active:text-red-600"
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

      {/* 6. Export */}
      <section className="ios-card p-4 flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-[#1C1C1E] flex items-center gap-1.5">
          <span>バックアップ</span>
          <InfoButton
            title="バックアップ"
            content="JSON または CSV 形式で全データをダウンロードしてバックアップできます。"
          />
        </h2>
        <div className="flex gap-2">
          <a
            href="/api/export?format=csv"
            className="px-3.5 py-2 rounded-full bg-[#F2F2F7] active:bg-black/[0.08] text-xs font-semibold text-[#1C1C1E] transition"
          >
            CSV
          </a>
          <a
            href="/api/export?format=json"
            className="px-3.5 py-2 rounded-full bg-[#F2F2F7] active:bg-black/[0.08] text-xs font-semibold text-[#1C1C1E] transition"
          >
            JSON
          </a>
        </div>
      </section>
    </div>
  );
};
