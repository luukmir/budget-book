import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { SOURCE_LABELS, type CardHoldSummary, type DashboardSummary } from '../../shared/types';
import { formatDateShort, formatMonthOnly, formatYearMonth, formatYen } from '../lib/format';
import { AssetSummarySection } from './AssetSummarySection';
import { InfoButton } from './InfoButton';

interface DashboardTabProps {
  data: DashboardSummary;
  selectedYear: number;
  onChangeYear: (year: number) => void;
  onOpenSettle: (card: CardHoldSummary) => void;
  onGoSalaryTab: (yearMonth?: string) => void;
  onGoSubscriptionsTab: () => void;
  onGoReconcile: () => void;
}

export const DashboardTab: React.FC<DashboardTabProps> = ({
  data,
  selectedYear,
  onChangeYear,
  onOpenSettle,
  onGoSalaryTab,
  onGoSubscriptionsTab,
  onGoReconcile,
}) => {
  const totalResources = Math.max(1, data.totalLiquidBalance + data.plannedSalaryIncluded);
  const holdRatio = Math.min(100, Math.max(0, (data.totalDebitHold / totalResources) * 100));
  const bufferRatio = Math.min(
    100 - holdRatio,
    Math.max(0, (data.settings.safetyBuffer / totalResources) * 100)
  );
  const freeRatio = Math.max(0, 100 - holdRatio - bufferRatio);

  const debitPeriodLabel = `${formatMonthOnly(data.debitHoldBreakdown[0].yearMonth)}〜${formatMonthOnly(data.debitHoldBreakdown[1].yearMonth)}`;
  const cashCheck = data.nextPaydayCashCheck;

  const maxAnnualMonth = Math.max(
    1,
    ...data.annualIncome.monthlyBreakdown.map((m) => m.salary + m.extra)
  );

  return (
    <div className="space-y-4">
      {/* Notification Banner: 23日以降に未確定の予定給料がある場合の反映漏れ通知 */}
      {data.unconfirmedOverdueSalaries.length > 0 && (
        <section className="rounded-[18px] bg-amber-500/[0.09] ring-1 ring-amber-500/20 p-4 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0 mt-1.5" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-amber-900">
                給料の入金確定が未反映です（{data.unconfirmedOverdueSalaries.length}件）
              </div>
              <p className="text-[11px] text-amber-900/75 mt-0.5 leading-relaxed">
                毎月23日の入金見込日を過ぎた給料見込があります。「確定」から現金残高へ反映してください。
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            {data.unconfirmedOverdueSalaries.map((ps) => (
              <div
                key={ps.id}
                className="flex items-center justify-between gap-2 rounded-[14px] bg-white px-3 py-2 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#1C1C1E] truncate">{ps.label}</div>
                  <div className="text-[11px] text-[#8E8E93] tabular-nums">
                    {formatYearMonth(ps.yearMonth)} · 概算 {formatYen(ps.estimatedAmount)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onGoSalaryTab(ps.yearMonth)}
                  className="shrink-0 px-3 py-1.5 rounded-full bg-[#1C1C1E] active:opacity-75 text-white font-semibold text-[11px] transition"
                >
                  入金確定へ
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Hero Card */}
      <section className="ios-card p-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-xs font-medium text-[#8E8E93]">支払余力</div>
            <div
              className={`text-[36px] leading-[1.08] font-bold tracking-[-0.03em] tabular-nums mt-1 ${
                data.buyingPower < 0 ? 'text-red-600' : 'text-[#1C1C1E]'
              }`}
            >
              {formatYen(data.buyingPower)}
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[10px] text-[#8E8E93]">最低保証口座残高</div>
            <div className="text-sm font-bold tabular-nums text-[#1C1C1E] mt-0.5">
              {formatYen(cashCheck.scheduledDebitTotal)}
            </div>
            {cashCheck.isSufficient ? (
              <div className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 mt-0.5">
                <CheckCircle2 className="w-3 h-3" />
                残高OK
              </div>
            ) : (
              <div className="inline-flex items-center gap-0.5 text-[10px] font-bold text-red-600 tabular-nums mt-0.5">
                <AlertCircle className="w-3 h-3" />
                不足 {formatYen(cashCheck.shortfall)}
              </div>
            )}
          </div>
        </div>

        {/* Allowance Guide */}
        <div className="grid grid-cols-2 gap-2.5 mt-4">
          <div className="ios-inset px-3 py-2.5">
            <div className="text-[11px] text-[#8E8E93]">1日あたり</div>
            <div
              className={`text-lg font-bold tabular-nums mt-0.5 ${
                data.dailyAllowance < 0 ? 'text-red-600' : 'text-[#1C1C1E]'
              }`}
            >
              {formatYen(data.dailyAllowance)}
              <span className="text-xs font-normal text-[#8E8E93]"> /日</span>
            </div>
          </div>
          <div className="ios-inset px-3 py-2.5">
            <div className="text-[11px] text-[#8E8E93]">1週間あたり</div>
            <div
              className={`text-lg font-bold tabular-nums mt-0.5 ${
                data.weeklyAllowance < 0 ? 'text-red-600' : 'text-[#1C1C1E]'
              }`}
            >
              {formatYen(data.weeklyAllowance)}
              <span className="text-xs font-normal text-[#8E8E93]"> /週</span>
            </div>
          </div>
        </div>

        {/* Simple Proportion Bar */}
        <div className="mt-4">
          <div className="h-1.5 w-full rounded-full bg-black/[0.06] overflow-hidden flex">
            <div
              style={{ width: `${freeRatio}%` }}
              className="bg-emerald-500 transition-all duration-300"
            />
            <div
              style={{ width: `${holdRatio}%` }}
              className="bg-amber-400 transition-all duration-300"
            />
            {bufferRatio > 0 && (
              <div
                style={{ width: `${bufferRatio}%` }}
                className="bg-neutral-400 transition-all duration-300"
              />
            )}
          </div>
          <div className="flex items-center justify-between text-[10px] text-[#8E8E93] mt-1.5">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              余力
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              次回引落分 {Math.round(holdRatio)}%
            </span>
            {data.settings.safetyBuffer > 0 && (
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-neutral-400" />
                安全枠
              </span>
            )}
          </div>
        </div>

        {/* Wallet Balances Breakdown (現金 / PayPay / Suica) */}
        <div className="mt-3.5 pt-3 border-t border-black/[0.05] space-y-1.5">
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={onGoReconcile}
              className="text-left ios-inset active:bg-black/[0.07] px-2.5 py-2 transition"
            >
              <div className="flex items-center gap-1 text-[10px] font-medium text-[#8E8E93]">
                <span className="w-1.5 h-1.5 rounded-full bg-neutral-500 shrink-0" />
                現金
              </div>
              <div className="font-bold tabular-nums text-[15px] leading-tight text-[#1C1C1E] mt-1 truncate">
                {formatYen(data.cashPool)}
              </div>
            </button>

            <button
              type="button"
              onClick={onGoReconcile}
              className="text-left ios-inset active:bg-black/[0.07] px-2.5 py-2 transition"
            >
              <div className="flex items-center gap-1 text-[10px] font-medium text-[#8E8E93]">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                PayPay
              </div>
              <div className="font-bold tabular-nums text-[15px] leading-tight text-[#1C1C1E] mt-1 truncate">
                {formatYen(data.paypayBalance)}
              </div>
            </button>

            <button
              type="button"
              onClick={onGoReconcile}
              className="text-left ios-inset active:bg-black/[0.07] px-2.5 py-2 transition"
            >
              <div className="flex items-center gap-1 text-[10px] font-medium text-[#8E8E93]">
                <span className="w-1.5 h-1.5 rounded-full bg-lime-600 shrink-0" />
                Suica
              </div>
              <div className="font-bold tabular-nums text-[15px] leading-tight text-[#1C1C1E] mt-1 truncate">
                {formatYen(data.suicaBalance)}
              </div>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <div className="ios-inset px-3 py-2.5">
              <div className="text-[11px] font-medium text-[#8E8E93]">給料見込</div>
              <div className="mt-1.5 space-y-1">
                {data.plannedSalaryBreakdown.map((item) => (
                  <button
                    key={item.yearMonth}
                    type="button"
                    onClick={() => onGoSalaryTab(item.yearMonth)}
                    className="w-full flex items-baseline justify-between gap-1 rounded-md -mx-1 px-1 py-0.5 active:bg-black/[0.07] transition text-left"
                  >
                    <span className="text-[11px] font-medium text-[#8E8E93] shrink-0 tabular-nums">
                      {formatMonthOnly(item.yearMonth)}
                    </span>
                    <span
                      className={`font-bold tabular-nums text-[13px] leading-tight truncate ${
                        item.amount > 0 ? 'text-emerald-700' : 'text-[#AEAEB2]'
                      }`}
                    >
                      {formatYen(item.amount, true)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="ios-inset px-3 py-2.5">
              <div className="text-[11px] font-medium text-[#8E8E93]">引落予定</div>
              <div className="mt-1.5 space-y-1">
                {data.debitHoldBreakdown.map((item) => (
                  <div
                    key={item.yearMonth}
                    className="flex items-baseline justify-between gap-1 py-0.5"
                  >
                    <span className="text-[11px] font-medium text-[#8E8E93] shrink-0 tabular-nums">
                      {formatMonthOnly(item.yearMonth)}
                      {item.includesLater ? '以降' : ''}
                    </span>
                    <span
                      className={`font-bold tabular-nums text-[13px] leading-tight truncate ${
                        item.amount > 0 ? 'text-amber-700' : 'text-[#AEAEB2]'
                      }`}
                    >
                      {item.amount > 0 ? `-${formatYen(item.amount)}` : formatYen(0)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

      </section>

      {/* Credit Card & Cash Scheduled Debits */}
      <section className="ios-card overflow-hidden">
        <div className="px-4 py-3 border-b border-black/[0.05] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-bold text-[#1C1C1E]">引き落とし予定</h2>
            <InfoButton
              title="引き落とし予定"
              content="未引落残高を支払余力から差し引いて計上しています。カード払いは土日祝の場合、翌平日に自動調整されます。"
            />
          </div>
          <div className="flex items-baseline gap-1.5 shrink-0">
            <span className="text-[11px] text-[#8E8E93]">合計金額</span>
            <span className="text-sm font-bold tabular-nums text-[#1C1C1E]">
              {formatYen(data.totalDebitHold)}
            </span>
          </div>
        </div>

        <div className="divide-y divide-black/[0.05]">
          {data.cardSummaries.map((cs) => (
            <div key={cs.card.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0 self-center"
                    style={{ backgroundColor: cs.card.color }}
                  />
                  <span className="text-sm font-semibold text-[#1C1C1E] truncate">{cs.card.label}</span>
                  <span className="text-[11px] text-[#8E8E93] shrink-0">
                    {cs.card.paymentDay === 31 ? '毎月月末' : `毎月${cs.card.paymentDay}日`}
                  </span>
                </div>
                <div className="mt-1 pl-4 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#8E8E93]">
                  <span>
                    次回{' '}
                    <strong className="text-[#3A3A3C] font-medium">
                      {formatDateShort(cs.nextPaymentDate)}
                    </strong>
                    {cs.nextPaymentAmount > 0 && (
                      <span className="ml-1 tabular-nums text-[#3A3A3C] font-medium">
                        {formatYen(cs.nextPaymentAmount)}
                      </span>
                    )}
                  </span>
                  {cs.laterPaymentAmount > 0 && (
                    <span className="tabular-nums">翌月以降 {formatYen(cs.laterPaymentAmount)}</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <div className="text-right">
                  <div
                    className={`text-base font-bold tabular-nums ${
                      cs.unsettledTotal > 0 ? 'text-[#1C1C1E]' : 'text-[#C7C7CC]'
                    }`}
                  >
                    {formatYen(cs.unsettledTotal)}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={cs.unsettledTotal <= 0}
                  onClick={() => onOpenSettle(cs)}
                  className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#F2F2F7] active:bg-black/[0.1] text-[#1C1C1E] disabled:opacity-35 disabled:pointer-events-none transition"
                >
                  精算
                </button>
              </div>
            </div>
          ))}

          {/* Cash Scheduled Debits */}
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full shrink-0 self-center bg-neutral-500" />
                <span className="text-sm font-semibold text-[#1C1C1E]">口座引き落とし</span>
                <span className="text-[11px] text-[#8E8E93] shrink-0">
                  {data.upcomingCashDebits.length > 0
                    ? `${debitPeriodLabel} ${data.upcomingCashDebits.length}件`
                    : '指定日'}
                </span>
              </div>
              {data.upcomingCashDebits.length > 0 ? (
                <div className="mt-1 pl-4 space-y-0.5 text-[11px] text-[#8E8E93]">
                  {data.upcomingCashDebits.map((item) => (
                    <div
                      key={`${item.subscriptionId}-${item.debitDate}`}
                      className="flex items-center gap-2 min-w-0"
                    >
                      <span className="font-medium text-[#3A3A3C] tabular-nums shrink-0">
                        {formatDateShort(item.debitDate)}
                      </span>
                      <span className="truncate">
                        {item.name}
                        {item.source !== 'cash' ? ` (${SOURCE_LABELS[item.source]})` : ''}
                      </span>
                      <span className="tabular-nums text-[#636366] shrink-0">
                        {formatYen(item.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-1 pl-4 text-[11px] text-[#AEAEB2]">
                  {debitPeriodLabel}の未実行予定なし（定額支払で設定）
                </div>
              )}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <div className="text-right">
                <div
                  className={`text-base font-bold tabular-nums ${
                    data.totalCashDebitHold > 0 ? 'text-[#1C1C1E]' : 'text-[#C7C7CC]'
                  }`}
                >
                  {formatYen(data.totalCashDebitHold)}
                </div>
              </div>
              <button
                type="button"
                onClick={onGoSubscriptionsTab}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#F2F2F7] active:bg-black/[0.1] text-[#1C1C1E] transition"
              >
                管理
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Asset Portfolio & Daily Net Worth Trend */}
      <AssetSummarySection assets={data.assets} />

      {/* Annual Income Tracker */}
      <section className="ios-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-bold text-[#1C1C1E]">年間収入サマリー</h2>
            <InfoButton
              title="年間収入サマリー"
              content="1月から12月までの収入を「給料枠」と「臨時収入枠」に分けて集計しています。どちらも同じ現金残高に加算され、年を切り替えて過去の推移も確認できます。"
            />
          </div>
          <div className="flex items-center gap-0.5 bg-[#F2F2F7] rounded-full p-0.5">
            <button
              type="button"
              onClick={() => onChangeYear(selectedYear - 1)}
              className="p-1.5 rounded-full text-[#636366] active:bg-black/[0.08] transition"
              aria-label="前年"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 text-xs font-semibold tabular-nums text-[#1C1C1E]">
              {selectedYear}年
            </span>
            <button
              type="button"
              onClick={() => onChangeYear(selectedYear + 1)}
              className="p-1.5 rounded-full text-[#636366] active:bg-black/[0.08] transition"
              aria-label="翌年"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="ios-inset p-3">
            <div className="text-[11px] text-[#8E8E93]">給料枠 年間合計</div>
            <div className="text-lg font-bold tabular-nums text-emerald-700 mt-0.5">
              {formatYen(data.annualIncome.salaryTotal)}
            </div>
          </div>
          <div className="ios-inset p-3">
            <div className="text-[11px] text-[#8E8E93]">臨時収入枠 年間合計</div>
            <div className="text-lg font-bold tabular-nums text-blue-700 mt-0.5">
              {formatYen(data.annualIncome.extraTotal)}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between px-0.5 text-xs text-[#8E8E93]">
          <span>年間収入 総合計</span>
          <span className="font-bold tabular-nums text-[#1C1C1E]">
            {formatYen(data.annualIncome.combinedTotal)}
          </span>
        </div>

        {/* 12-Month Mini Bar Chart */}
        <div className="pt-1">
          <div className="grid grid-cols-12 gap-1 items-end h-14">
            {data.annualIncome.monthlyBreakdown.map((m) => {
              const total = m.salary + m.extra;
              const hTotal = total > 0 ? Math.max(8, (total / maxAnnualMonth) * 100) : 0;
              const hSalary = total > 0 ? (m.salary / total) * 100 : 0;
              const hExtra = 100 - hSalary;
              return (
                <div key={m.month} className="flex flex-col items-center h-full justify-end">
                  <div
                    className="w-full rounded-t-[3px] overflow-hidden bg-black/[0.06] flex flex-col justify-end"
                    style={{ height: `${hTotal || 6}%` }}
                    title={`${m.month}月: 給料 ${formatYen(m.salary)} / 臨時 ${formatYen(m.extra)}`}
                  >
                    {total > 0 && (
                      <>
                        <div className="w-full bg-blue-400" style={{ height: `${hExtra}%` }} />
                        <div className="w-full bg-emerald-500" style={{ height: `${hSalary}%` }} />
                      </>
                    )}
                  </div>
                  <span className="text-[9px] text-[#AEAEB2] mt-1 tabular-nums">{m.month}</span>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
