import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { CardHoldSummary } from '../../shared/types';
import { formatDateShort, formatYen } from '../lib/format';
import { api } from '../lib/api';
import { useScrollLock } from '../lib/useScrollLock';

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
  useScrollLock(Boolean(cardSummary));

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
      className="animate-ios-fade fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-ios-sheet w-full max-w-md rounded-t-[28px] sm:rounded-[22px] bg-white p-5 pt-3 shadow-xl space-y-4 max-h-[calc(92dvh-env(safe-area-inset-top))] overflow-y-auto overscroll-contain safe-bottom">
        <div className="w-9 h-1 rounded-full bg-black/15 mx-auto mb-2 sm:hidden" />
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#1C1C1E]">
              {cardSummary.card.label} を精算
            </h2>
            <p className="text-xs text-[#8E8E93] mt-0.5">
              現金残高から精算します（支払余力は変わりません）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-black/[0.05] active:bg-black/[0.1] flex items-center justify-center text-[#8E8E93] shrink-0 transition"
            aria-label="閉じる"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 ios-inset flex items-center justify-between text-xs">
          <div>
            <div className="text-[#8E8E93]">未引落残高合計</div>
            <div className="text-lg font-bold tabular-nums text-[#1C1C1E]">
              {formatYen(cardSummary.unsettledTotal)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[#8E8E93]">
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
                className="px-3 py-1.5 rounded-full bg-amber-500/10 text-xs text-amber-800 font-medium"
              >
                次回引落分 ({formatYen(cardSummary.nextPaymentAmount)})
              </button>
            )}
          <button
            type="button"
            onClick={() => setAmountStr(String(cardSummary.unsettledTotal))}
            className="px-3 py-1.5 rounded-full bg-[#F2F2F7] text-xs text-[#1C1C1E] font-medium"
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
            <label className="block text-xs text-[#8E8E93] mb-1">精算金額（金額指定可）</label>
            <div className="flex items-center bg-[#F2F2F7]/85 border border-transparent focus-within:border-[#1C1C1E] focus-within:bg-white rounded-[12px] px-3.5 py-2.5 transition">
              <span className="text-lg font-bold text-[#AEAEB2] mr-1.5">¥</span>
              <input
                type="text"
                inputMode="numeric"
                enterKeyHint="done"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value.replace(/[^\d]/g, ''))}
                className="w-full bg-transparent text-xl font-bold tabular-nums text-[#1C1C1E] outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="min-w-0">
              <label className="block text-xs text-[#8E8E93] mb-1">引き落とし日</label>
              <input
                type="date"
                value={settlementDate}
                onChange={(e) => setSettlementDate(e.target.value)}
                className="block w-full min-w-0 max-w-full rounded-[12px] bg-[#F2F2F7]/85 border border-transparent px-3 py-2 text-xs text-[#1C1C1E]"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-xs text-[#8E8E93] mb-1">メモ（任意）</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="例: 12月分引き落とし"
                className="block w-full min-w-0 rounded-[12px] bg-[#F2F2F7]/85 border border-transparent px-3 py-2 text-xs text-[#1C1C1E] placeholder:text-[#AEAEB2] outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 rounded-[14px] bg-[#1C1C1E] active:opacity-80 text-white font-semibold text-sm transition disabled:opacity-40"
          >
            {submitting ? '精算処理中...' : `${formatYen(parsedAmount)} を精算する`}
          </button>
        </form>
      </div>
    </div>
  );
};
