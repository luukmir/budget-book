import React, { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import type { CardHoldSummary } from '../../shared/types';
import { formatDateShort, formatYen } from '../lib/format';
import { api } from '../lib/api';

interface SettleModalProps {
  cardSummary: CardHoldSummary | null;
  today: string;
  onClose: () => void;
  onSettled: () => void;
}

export const SettleModal: React.FC<SettleModalProps> = ({
  cardSummary,
  today,
  onClose,
  onSettled,
}) => {
  const [amountStr, setAmountStr] = useState('');
  const [settlementDate, setSettlementDate] = useState(today);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!cardSummary) return;
    setError(null);
    const defaultAmt =
      cardSummary.nextPaymentAmount > 0
        ? cardSummary.nextPaymentAmount
        : cardSummary.unsettledTotal;
    setAmountStr(String(defaultAmt));
    setSettlementDate(today);
    setNote('');
  }, [cardSummary, today]);

  if (!cardSummary) return null;

  const parsedAmount = Number(amountStr.replace(/[^\d]/g, '')) || 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedAmount <= 0) {
      setError('精算金額を入力してください');
      return;
    }
    if (parsedAmount > cardSummary.unsettledTotal) {
      setError(`未引落残高（${formatYen(cardSummary.unsettledTotal)}）以下で入力してください`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api.createSettlement({
        cardSource: cardSummary.card.id,
        amount: parsedAmount,
        settlementDate,
        note: note.trim() || undefined,
      });
      onSettled();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '精算に失敗しました');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-neutral-200 p-5 shadow-xl space-y-4 max-h-[calc(92dvh-env(safe-area-inset-top))] overflow-y-auto overscroll-contain safe-bottom">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-neutral-900">
              {cardSummary.card.label} を精算
            </h2>
            <p className="text-xs text-neutral-500">
              現金プールからカード利用分を精算します（次回引落分の精算では買付余力は変わりません）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-neutral-100 text-neutral-500 hover:text-neutral-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 rounded-xl bg-[#f6f7f9] border border-neutral-200 flex items-center justify-between text-xs">
          <div>
            <div className="text-neutral-500">未引落残高合計</div>
            <div className="text-lg font-bold tabular-nums text-neutral-900">
              {formatYen(cardSummary.unsettledTotal)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-neutral-500">
              次回引落 ({formatDateShort(cardSummary.nextPaymentDate)})
            </div>
            <div className="text-sm font-semibold tabular-nums text-amber-700">
              {formatYen(cardSummary.nextPaymentAmount)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {cardSummary.nextPaymentAmount > 0 &&
            cardSummary.nextPaymentAmount !== cardSummary.unsettledTotal && (
              <button
                type="button"
                onClick={() => setAmountStr(String(cardSummary.nextPaymentAmount))}
                className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 font-medium"
              >
                次回引落分 ({formatYen(cardSummary.nextPaymentAmount)})
              </button>
            )}
          <button
            type="button"
            onClick={() => setAmountStr(String(cardSummary.unsettledTotal))}
            className="px-3 py-1.5 rounded-lg bg-neutral-100 border border-neutral-200 text-xs text-neutral-800 font-medium"
          >
            未引落を全額精算 ({formatYen(cardSummary.unsettledTotal)})
          </button>
        </div>

        {error && (
          <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs text-neutral-500 mb-1">精算金額（金額指定可）</label>
            <div className="flex items-center bg-[#f6f7f9] border border-neutral-200 focus-within:border-neutral-900 focus-within:bg-white rounded-xl px-3.5 py-2.5">
              <span className="text-lg font-bold text-neutral-400 mr-1.5">¥</span>
              <input
                type="text"
                inputMode="numeric"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value.replace(/[^\d]/g, ''))}
                className="w-full bg-transparent text-xl font-bold tabular-nums text-neutral-900 outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="min-w-0">
              <label className="block text-xs text-neutral-500 mb-1">引き落とし日</label>
              <input
                type="date"
                value={settlementDate}
                onChange={(e) => setSettlementDate(e.target.value)}
                className="block w-full min-w-0 max-w-full rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-xs text-neutral-900"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-xs text-neutral-500 mb-1">メモ（任意）</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="例: 12月分引き落とし"
                className="block w-full min-w-0 rounded-xl bg-[#f6f7f9] border border-neutral-200 px-3 py-2 text-xs text-neutral-900"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-40"
          >
            <CheckCircle2 className="w-4 h-4" />
            {submitting ? '精算処理中...' : `${formatYen(parsedAmount)} を精算する`}
          </button>
        </form>
      </div>
    </div>
  );
};
