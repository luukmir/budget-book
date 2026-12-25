import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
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
  FUNDING_SOURCE_LABELS,
  isCardSource,
  SOURCE_LABELS,
  WALLET_LABELS,
  WALLET_SOURCES,
  type BalanceAdjustment,
  type CardSettlement,
  type DashboardSummary,
  type ExpenseSource,
  type QuickPreset,
  type TransferFundingSource,
  type TransferTargetWallet,
  type WalletSource,
  type WalletTransfer,
} from '../../shared/types';
import { calculateCardDueDate } from '../../shared/holidays';
import { api } from '../lib/api';
import { formatDateShort, formatYen } from '../lib/format';
import { InfoButton } from './InfoButton';

interface SettingsTabProps {
  dashboard: DashboardSummary;
  presets: QuickPreset[];
  onChanged: () => void;
}

const WALLET_DOT: Record<WalletSource, string> = {
  cash: 'bg-neutral-500',
  paypay: 'bg-rose-500',
  suica: 'bg-lime-600',
};

const WALLET_BADGE: Record<WalletSource, string> = {
  cash: 'bg-neutral-100 text-neutral-700 border-neutral-200',
  paypay: 'bg-rose-50 text-rose-700 border-rose-200',
  suica: 'bg-lime-50 text-lime-800 border-lime-200',
};

export const SettingsTab: React.FC<SettingsTabProps> = ({
  dashboard,
  presets,
  onChanged,
}) => {
  // 1. PayPay / Suica deposit (top of Settings tab)
  const [targetWallet, setTargetWallet] = useState<TransferTargetWallet>('paypay');
  const [fundingSource, setFundingSource] = useState<TransferFundingSource>('cash');
  const [transferAmountStr, setTransferAmountStr] = useState('');
  const [transferDate, setTransferDate] = useState(dashboard.today);
  const [transferDueDate, setTransferDueDate] = useState('');
  const [transferMemo, setTransferMemo] = useState('');
  const [submittingTransfer, setSubmittingTransfer] = useState(false);

  // 2. Balance reconciliation (cash / paypay / suica)
  const [reconcileWallet, setReconcileWallet] = useState<WalletSource>('cash');
  const [actualBalanceStr, setActualBalanceStr] = useState(String(dashboard.cashPool));
  const [reconcileNote, setReconcileNote] = useState('');
  const [reconciling, setReconciling] = useState(false);

  // 3. Basic settings
  const [initialCashStr, setInitialCashStr] = useState(
    String(dashboard.settings.initialCashPool)
  );
  const [initialPaypayStr, setInitialPaypayStr] = useState(
    String(dashboard.settings.initialPaypayBalance)
  );
  const [initialSuicaStr, setInitialSuicaStr] = useState(
    String(dashboard.settings.initialSuicaBalance)
  );
  const [safetyBufferStr, setSafetyBufferStr] = useState(
    String(dashboard.settings.safetyBuffer)
  );
  const [autoSettle, setAutoSettle] = useState(dashboard.settings.autoSettleCards);
  const [savingSettings, setSavingSettings] = useState(false);

  // 4. Quick presets
  const [presetKind, setPresetKind] = useState<'expense' | 'income'>('expense');
  const [presetName, setPresetName] = useState('');
  const [presetAmountStr, setPresetAmountStr] = useState('');
  const [presetSource, setPresetSource] = useState<string>('smbc');

  // 5. Logs
  const [transfers, setTransfers] = useState<WalletTransfer[]>([]);
  const [settlements, setSettlements] = useState<CardSettlement[]>([]);
  const [adjustments, setAdjustments] = useState<BalanceAdjustment[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const walletBalanceMap: Record<WalletSource, number> = {
    cash: dashboard.cashPool,
    paypay: dashboard.paypayBalance,
    suica: dashboard.suicaBalance,
  };

  const loadLogs = async () => {
    const [tRes, sRes, aRes] = await Promise.all([
      api.getTransfers(),
      api.getSettlements(),
      api.getAdjustments(),
    ]);
    setTransfers(tRes.transfers);
    setSettlements(sRes.settlements);
    setAdjustments(aRes.adjustments);
  };

  useEffect(() => {
    setActualBalanceStr(String(walletBalanceMap[reconcileWallet]));
    setInitialCashStr(String(dashboard.settings.initialCashPool));
    setInitialPaypayStr(String(dashboard.settings.initialPaypayBalance));
    setInitialSuicaStr(String(dashboard.settings.initialSuicaBalance));
    setSafetyBufferStr(String(dashboard.settings.safetyBuffer));
    setAutoSettle(dashboard.settings.autoSettleCards);
    loadLogs().catch(console.error);
  }, [dashboard, reconcileWallet]);

  const showToast = (msg: string) => {
    setToast(msg);
    setError(null);
    setTimeout(() => setToast(null), 3500);
  };

  const handleSelectTargetWallet = (wallet: TransferTargetWallet) => {
    setTargetWallet(wallet);
    setFundingSource(wallet === 'paypay' ? 'cash' : 'view');
    setTransferDueDate('');
  };

  const parsedTransferAmount = useMemo(() => {
    const cleaned = transferAmountStr.replace(/[^\d]/g, '');
    return cleaned ? Number(cleaned) : 0;
  }, [transferAmountStr]);

  const autoTransferDueDate = useMemo(() => {
    if (!isCardSource(fundingSource)) return null;
    return calculateCardDueDate(fundingSource, transferDate || dashboard.today);
  }, [fundingSource, transferDate, dashboard.today]);

  const effectiveTransferDueDate = transferDueDate || autoTransferDueDate;

  const fundingOptions: Array<{
    id: TransferFundingSource;
    label: string;
    sub: string;
  }> =
    targetWallet === 'paypay'
      ? [
          { id: 'cash', label: '現金残高から移動', sub: '口座・手元からチャージ（標準）' },
          { id: 'direct', label: '残高のみ増加', sub: '移動なし（受取・ポイント等）' },
        ]
      : [
          { id: 'view', label: 'ビューカードから移動', sub: 'ビューカード引落に計上（標準）' },
          { id: 'cash', label: '現金残高から移動', sub: '現金・口座からチャージ' },
          { id: 'direct', label: '残高のみ増加', sub: '移動なし（ポイント等）' },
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
        dueDate: isCardSource(fundingSource) ? effectiveTransferDueDate : null,
        memo: transferMemo.trim() || null,
      });
      const label = WALLET_LABELS[targetWallet];
      const msg =
        fundingSource === 'direct'
          ? `${label} に ${formatYen(parsedTransferAmount)} を追加しました（移動なし）`
          : `${FUNDING_SOURCE_LABELS[fundingSource]} → ${label} へ ${formatYen(parsedTransferAmount)} を入金しました`;
      setTransferAmountStr('');
      setTransferMemo('');
      setTransferDueDate('');
      showToast(msg);
      await loadLogs();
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
        initialPaypayBalance: Number(initialPaypayStr) || 0,
        initialSuicaBalance: Number(initialSuicaStr) || 0,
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

  const handleDeleteTransfer = async (t: WalletTransfer) => {
    const label =
      t.fundingSource === 'direct'
        ? `${WALLET_LABELS[t.targetWallet]} への直接加算 (${formatYen(t.amount)})`
        : `${FUNDING_SOURCE_LABELS[t.fundingSource]} → ${WALLET_LABELS[t.targetWallet]} (${formatYen(t.amount)})`;
    if (!window.confirm(`${label} の記録を取り消しますか？`)) {
      return;
    }
    await api.deleteTransfer(t.id);
    await loadLogs();
    onChanged();
  };

  const handleDeleteSettlement = async (id: number) => {
    if (!window.confirm('この精算記録を取り消しますか？（現金残高とカード拘束金が元に戻ります）')) {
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

      {/* 1. PayPay & Suica Charge / Deposit (Top of Settings) */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-4 space-y-3.5">
        <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-1.5">
          <ArrowLeftRight className="w-4 h-4 text-neutral-600" />
          <span>PayPay・Suica 入金（チャージ）</span>
          <InfoButton
            title="PayPay・Suica 入金（チャージ）"
            content="口座やビューカードからの残高移動、または割り勘受取・ポイントなどの単純な残高追加を記録できます。"
          />
        </h2>

        {/* Current 3-Wallet Balances Strip */}
        <div className="grid grid-cols-3 gap-2">
          {WALLET_SOURCES.map((w) => (
            <div key={w} className="rounded-xl bg-[#f6f7f9] px-2.5 py-2">
              <div className="flex items-center gap-1 text-[10px] text-neutral-500">
                <span className={`w-1.5 h-1.5 rounded-full ${WALLET_DOT[w]}`} />
                {WALLET_LABELS[w]}
              </div>
              <div className="text-xs font-bold tabular-nums text-neutral-900 mt-0.5">
                {formatYen(walletBalanceMap[w])}
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleCreateTransfer} className="space-y-3">
          {/* Target Wallet Selector */}
          <div>
            <label className="block text-xs text-neutral-500 mb-1.5">入金先</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleSelectTargetWallet('paypay')}
                className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                  targetWallet === 'paypay'
                    ? 'bg-rose-50 text-rose-700 border-rose-400'
                    : 'bg-white border-neutral-200 text-neutral-600 hover:border-neutral-300'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                PayPay に入金
              </button>
              <button
                type="button"
                onClick={() => handleSelectTargetWallet('suica')}
                className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                  targetWallet === 'suica'
                    ? 'bg-lime-50 text-lime-800 border-lime-500'
                    : 'bg-white border-neutral-200 text-neutral-600 hover:border-neutral-300'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-lime-600" />
                Suica に入金
              </button>
            </div>
          </div>

          {/* Funding Source Selector */}
          <div>
            <label className="block text-xs text-neutral-500 mb-1.5">入金元・方法</label>
            <div key={targetWallet} className="grid grid-cols-1 gap-2">
              {fundingOptions.map((opt) => {
                const active = fundingSource === opt.id;
                return (
                  <button
                    key={`${targetWallet}-${opt.id}`}
                    type="button"
                    onClick={() => {
                      setFundingSource(opt.id);
                      setTransferDueDate('');
                    }}
                    className={`rounded-xl border px-3 py-2 text-left ${
                      active
                        ? 'bg-neutral-900 border-neutral-900 text-white'
                        : 'bg-[#f6f7f9] border-neutral-200 text-neutral-800 hover:border-neutral-300'
                    }`}
                  >
                    <div className="text-xs font-semibold">{opt.label}</div>
                    <div
                      className={`text-[10px] mt-0.5 ${
                        active ? 'text-neutral-300' : 'text-neutral-500'
                      }`}
                    >
                      {opt.sub}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Amount Input + Quick Pills */}
          <div>
            <label className="block text-xs text-neutral-500 mb-1">金額（円）</label>
            <div className="flex items-center bg-[#f6f7f9] border border-neutral-200 focus-within:border-neutral-900 focus-within:bg-white rounded-xl px-3.5 py-2.5 transition">
              <span className="text-lg font-bold text-neutral-400 mr-1.5">¥</span>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={transferAmountStr}
                onChange={(e) => setTransferAmountStr(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="0"
                className="w-full bg-transparent text-xl font-bold tabular-nums text-neutral-900 outline-none placeholder:text-neutral-300"
              />
              {transferAmountStr && (
                <button
                  type="button"
                  onClick={() => setTransferAmountStr('')}
                  className="text-[11px] px-2 py-0.5 rounded bg-neutral-200 text-neutral-600 hover:text-neutral-900"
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
                  className="shrink-0 px-2.5 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-xs text-neutral-700 tabular-nums"
                >
                  +{v.toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          {/* Date, Optional Card Due Date, Memo */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="min-w-0">
              <label className="block text-xs text-neutral-500 mb-1">日付</label>
              <input
                type="date"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="block w-full min-w-0 max-w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 focus:border-neutral-900 focus:bg-white px-3 py-2 text-xs text-neutral-900 outline-none"
              />
            </div>
            {isCardSource(fundingSource) ? (
              <div className="min-w-0">
                <label className="block text-xs text-neutral-500 mb-1">
                  カード引き落とし日（変更可）
                </label>
                <input
                  type="date"
                  value={effectiveTransferDueDate ?? ''}
                  onChange={(e) => setTransferDueDate(e.target.value)}
                  className="block w-full min-w-0 max-w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 focus:border-neutral-900 focus:bg-white px-3 py-2 text-xs text-neutral-900 outline-none"
                />
              </div>
            ) : (
              <div className="min-w-0">
                <label className="block text-xs text-neutral-500 mb-1">メモ（任意）</label>
                <input
                  type="text"
                  value={transferMemo}
                  onChange={(e) => setTransferMemo(e.target.value)}
                  placeholder={
                    fundingSource === 'direct'
                      ? '例: 割り勘受取、ポイント還元'
                      : '例: 口座チャージ'
                  }
                  className="block w-full min-w-0 rounded-xl bg-[#f6f7f9] border border-neutral-200 focus:border-neutral-900 focus:bg-white px-3 py-2 text-xs text-neutral-900 outline-none"
                />
              </div>
            )}
          </div>

          {isCardSource(fundingSource) && (
            <div className="min-w-0">
              <label className="block text-xs text-neutral-500 mb-1">メモ（任意）</label>
              <input
                type="text"
                value={transferMemo}
                onChange={(e) => setTransferMemo(e.target.value)}
                placeholder="例: モバイルSuica オートチャージ"
                className="block w-full min-w-0 rounded-xl bg-[#f6f7f9] border border-neutral-200 focus:border-neutral-900 focus:bg-white px-3 py-2 text-xs text-neutral-900 outline-none"
              />
            </div>
          )}

          {/* Cashflow Preview */}
          {parsedTransferAmount > 0 && (
            <div className="rounded-xl bg-[#f6f7f9] border border-neutral-200/80 px-3 py-2.5 text-[11px] space-y-1 tabular-nums">
              {fundingSource === 'cash' && (
                <div className="flex items-center justify-between text-neutral-600">
                  <span>現金残高（移動元）</span>
                  <span className="font-semibold text-neutral-900">
                    {formatYen(dashboard.cashPool)} →{' '}
                    {formatYen(dashboard.cashPool - parsedTransferAmount)}
                  </span>
                </div>
              )}
              {isCardSource(fundingSource) && effectiveTransferDueDate && (
                <div className="flex items-center justify-between text-purple-800">
                  <span>
                    {FUNDING_SOURCE_LABELS[fundingSource]}（
                    {formatDateShort(effectiveTransferDueDate)} 引落）
                  </span>
                  <span className="font-semibold">+{formatYen(parsedTransferAmount)}</span>
                </div>
              )}
              <div className="flex items-center justify-between text-neutral-600">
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
            className="w-full py-2.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-xs transition disabled:opacity-35"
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
      <section className="rounded-2xl bg-white border border-neutral-200 p-4 space-y-3">
        <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-1.5">
          <Scale className="w-4 h-4 text-neutral-600" />
          <span>残高合わせ</span>
          <InfoButton
            title="残高合わせ"
            content="手入力のズレが出たら、現金残高・PayPay・Suicaそれぞれの今の実際の残高を入れるだけで差額を自動調整できます。"
          />
        </h2>

        {/* Wallet Selector for Reconciliation */}
        <div className="grid grid-cols-3 bg-neutral-100 p-1 rounded-xl">
          {WALLET_SOURCES.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setReconcileWallet(w)}
              className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                reconcileWallet === w
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-500 hover:text-neutral-800'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${WALLET_DOT[w]}`} />
              {WALLET_LABELS[w]}
            </button>
          ))}
        </div>

        <form onSubmit={handleReconcile} className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-[#f6f7f9] p-3">
              <div className="text-neutral-500">アプリ上の{WALLET_LABELS[reconcileWallet]}</div>
              <div className="text-base font-bold tabular-nums text-neutral-900 mt-0.5">
                {formatYen(currentReconcileExpected)}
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
              <label className="block text-xs text-neutral-500 mb-1">
                現在の実際の{WALLET_LABELS[reconcileWallet]}（円）
              </label>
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
                placeholder="例: 残高確認"
                className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 focus:border-neutral-900 focus:bg-white px-3 py-2 text-sm text-neutral-900 outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={reconciling || reconcileDelta === 0}
            className="w-full py-2.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-xs transition disabled:opacity-35"
          >
            {reconciling ? '調整中...' : `${WALLET_LABELS[reconcileWallet]}をこの残高に合わせる`}
          </button>
        </form>
      </section>

      {/* 3. Basic Settings */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-4 space-y-3">
        <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-1.5">
          <Settings2 className="w-4 h-4 text-neutral-600" />
          <span>基本設定・ルール</span>
          <InfoButton
            title="基本設定・ルール"
            content="開始時の各残高・余力から除外する安全枠・カードの自動精算を設定します。引き落とし日は三井住友カード(26日)・JCBカード(10日)・ビューカード(4日)で、土日祝は翌平日に調整されます。"
          />
        </h2>

        <form onSubmit={handleSaveSettings} className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">初期 現金残高</label>
              <input
                type="number"
                inputMode="numeric"
                value={initialCashStr}
                onChange={(e) => setInitialCashStr(e.target.value)}
                className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-2.5 py-2 text-xs tabular-nums text-neutral-900 outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">初期 PayPay</label>
              <input
                type="number"
                inputMode="numeric"
                value={initialPaypayStr}
                onChange={(e) => setInitialPaypayStr(e.target.value)}
                className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-2.5 py-2 text-xs tabular-nums text-neutral-900 outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">初期 Suica</label>
              <input
                type="number"
                inputMode="numeric"
                value={initialSuicaStr}
                onChange={(e) => setInitialSuicaStr(e.target.value)}
                className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-2.5 py-2 text-xs tabular-nums text-neutral-900 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-neutral-500 mb-1">安全枠（余力から除外・円）</label>
            <input
              type="number"
              inputMode="numeric"
              min="0"
              value={safetyBufferStr}
              onChange={(e) => setSafetyBufferStr(e.target.value)}
              className="w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-sm tabular-nums text-neutral-900 outline-none"
            />
          </div>

          <label className="flex items-center justify-between p-3 rounded-xl bg-[#f6f7f9] cursor-pointer">
            <div className="text-xs font-semibold text-neutral-800">
              引き落とし日にカードを自動精算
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

      {/* 4. Quick Input Presets */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-4 space-y-3">
        <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-neutral-600" />
          <span>クイック入力プリセット</span>
          <InfoButton
            title="クイック入力プリセット"
            content="よく使う支出・収入を登録しておくと、入力画面にワンタップボタンとして並びます。"
          />
        </h2>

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

      {/* 5. Logs */}
      {(transfers.length > 0 || settlements.length > 0 || adjustments.length > 0) && (
        <section className="rounded-2xl bg-white border border-neutral-200 p-4 space-y-3">
          <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-1.5">
            <CreditCard className="w-4 h-4 text-neutral-600" />
            チャージ・精算・残高調整ログ
          </h2>

          {transfers.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] text-neutral-500">PayPay・Suica 入金履歴</div>
              {transfers.slice(0, 10).map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 text-xs bg-[#f6f7f9] rounded-xl px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="text-neutral-800 font-medium truncate">
                      {formatDateShort(t.date)}{' '}
                      {t.fundingSource === 'direct'
                        ? `${WALLET_LABELS[t.targetWallet]} 直接加算`
                        : `${FUNDING_SOURCE_LABELS[t.fundingSource]} → ${WALLET_LABELS[t.targetWallet]}`}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-neutral-400">
                      {t.dueDate && (
                        <span>
                          {t.isSettled
                            ? `精算済 (${formatDateShort(t.dueDate)})`
                            : `引落 ${formatDateShort(t.dueDate)}`}
                        </span>
                      )}
                      {t.memo && <span className="truncate max-w-[160px]">{t.memo}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`font-bold tabular-nums ${
                        t.fundingSource === 'direct' ? 'text-emerald-700' : 'text-neutral-900'
                      }`}
                    >
                      {t.fundingSource === 'direct' ? formatYen(t.amount, true) : formatYen(t.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteTransfer(t)}
                      className="p-1 text-neutral-400 hover:text-red-600"
                      aria-label="入金を取り消す"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {settlements.length > 0 && (
            <div className="space-y-1.5 pt-1">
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
                  className="flex items-center justify-between gap-2 text-xs bg-[#f6f7f9] rounded-xl px-3 py-2"
                >
                  <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${WALLET_BADGE[a.wallet]}`}
                    >
                      {WALLET_LABELS[a.wallet]}
                    </span>
                    <span className="text-neutral-800 truncate">
                      {formatDateShort(a.date)} {a.note || '残高合わせ'}
                    </span>
                    <span className="text-[10px] text-neutral-400">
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

      {/* 6. Export */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-4 flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-1.5">
          <Download className="w-4 h-4 text-neutral-600" />
          <span>データバックアップ</span>
          <InfoButton
            title="データバックアップ"
            content="JSON または CSV 形式で全データをダウンロードしてバックアップできます。"
          />
        </h2>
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
