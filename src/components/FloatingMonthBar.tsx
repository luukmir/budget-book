import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatYearMonth, shiftYearMonth } from '../lib/format';

interface FloatingMonthBarProps {
  yearMonth: string;
  currentYearMonth: string;
  onChangeYearMonth: (nextYm: string) => void;
}

export const FloatingMonthBar: React.FC<FloatingMonthBarProps> = ({
  yearMonth,
  currentYearMonth,
  onChangeYearMonth,
}) => {
  const selectMonth = (nextYm: string) => {
    onChangeYearMonth(nextYm);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const isCurrentMonth = yearMonth === currentYearMonth;

  return (
    <div
      className="fixed inset-x-0 z-30 pointer-events-none flex justify-center px-4"
      style={{ bottom: 'calc(max(env(safe-area-inset-bottom, 0px), 10px) + 72px)' }}
    >
      <div
        data-no-month-swipe="true"
        className="pointer-events-auto inline-flex items-center gap-1 rounded-full bg-white/90 backdrop-blur-xl px-1.5 py-1.5 shadow-[0_6px_24px_rgba(0,0,0,0.10),0_1px_3px_rgba(0,0,0,0.06),0_0_0_0.5px_rgba(0,0,0,0.07)]"
      >
        <button
          type="button"
          onClick={() => selectMonth(shiftYearMonth(yearMonth, -1))}
          className="w-9 h-9 rounded-full bg-[#F2F2F7]/90 active:bg-black/[0.1] flex items-center justify-center text-[#1C1C1E] transition"
          aria-label="前月"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        {isCurrentMonth ? (
          <div className="min-w-[116px] px-2 text-center">
            <div className="text-sm font-bold text-[#1C1C1E] tabular-nums leading-tight">
              {formatYearMonth(yearMonth)}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => selectMonth(currentYearMonth)}
            className="min-w-[116px] px-2 text-center active:opacity-70 transition"
          >
            <div className="text-sm font-bold text-[#1C1C1E] tabular-nums leading-tight">
              {formatYearMonth(yearMonth)}
            </div>
            <div className="text-[10px] font-medium text-[#8E8E93] leading-none mt-0.5">
              今月へ戻る
            </div>
          </button>
        )}

        <button
          type="button"
          onClick={() => selectMonth(shiftYearMonth(yearMonth, 1))}
          className="w-9 h-9 rounded-full bg-[#F2F2F7]/90 active:bg-black/[0.1] flex items-center justify-center text-[#1C1C1E] transition"
          aria-label="翌月"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
