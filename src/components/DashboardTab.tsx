import React from 'react';
import {
  AlertTriangle,
  BellRing,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { SOURCE_LABELS, type CardHoldSummary, type DashboardSummary } from '../../shared/types';
import { formatDateShort, formatYearMonth, formatYen } from '../lib/format';
import { AssetSummarySection } from './AssetSummarySection';

interface DashboardTabProps {
  data: DashboardSummary;
  selectedYear: number;
  onChangeYear: (year: number) => void;
  onOpenSettle: (card: CardHoldSummary) => void;
  onGoSalaryTab: (yearMonth?: string) => void;
  onGoSubscriptionsTab: () => void;
  onGoHistoryTab: () => void;
  onGoReconcile: () => void;
}

export const DashboardTab: React.FC<DashboardTabProps> = ({
  data,
  selectedYear,
  onChangeYear,
  onOpenSettle,
  onGoSalaryTab,
  onGoSubscriptionsTab,
  onGoHistoryTab,
  onGoReconcile,
}) => {
  const statusConfig = {
    safe: {
      badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      text: 'text-neutral-500',
      label: '安全',
      Icon: ShieldCheck,
    },
    caution: {
      badge: 'bg-amber-50 text-amber-700 border-amber-200',
      text: 'text-amber-700',
      label: '注意',
      Icon: AlertTriangle,
    },
    danger: {
      badge: 'bg-red-50 text-red-700 border-red-200',
      text: 'text-red-600',
      label: '不足警告',
      Icon: ShieldAlert,
    },
  }[data.status];

  const StatusIcon = statusConfig.Icon;

  const totalResources = Math.max(1, data.totalLiquidBalance + data.plannedSalaryThisMonth);
  const holdRatio = Math.min(100, Math.max(0, (data.totalDebitHold / totalResources) * 100));
  const bufferRatio = Math.min(
    100 - holdRatio,
    Math.max(0, (data.settings.safetyBuffer / totalResources) * 100)
  );
  const freeRatio = Math.max(0, 100 - holdRatio - bufferRatio);

  const maxAnnualMonth = Math.max(
    1,
    ...data.annualIncome.monthlyBreakdown.map((m) => m.salary + m.extra)
  );

  return (
    <div className="space-y-4">
      {/* Notification Banner: 23日以降に未確定の予定給料がある場合の反映漏れ通知 */}
      {data.unconfirmedOverdueSalaries.length > 0 && (
        <section className="rounded-2xl bg-amber-50 border border-amber-200 p-4 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <BellRing className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-amber-900">
                給料の入金確定が未反映です（{data.unconfirmedOverdueSalaries.length}件）
              </div>
              <p className="text-[11px] text-amber-800/80 mt-0.5 leading-relaxed">
                毎月23日の入金見込日を過ぎた給料予定があります。「確定金額を反映」で現金残高へ反映してください。
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            {data.unconfirmedOverdueSalaries.map((ps) => (
              <div
                key={ps.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-white border border-amber-200/80 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-neutral-900 truncate">{ps.label}</div>
                  <div className="text-[11px] text-neutral-500 tabular-nums">
                    {formatYearMonth(ps.yearMonth)} / 概算 {formatYen(ps.estimatedAmount)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onGoSalaryTab(ps.yearMonth)}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-[11px] transition"
                >
                  入金確定へ
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Hero Card: 買付余力 */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-neutral-500">買付余力</span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusConfig.badge}`}
          >
            <StatusIcon className="w-3 h-3" />
            {statusConfig.label}
          </span>
        </div>

        <div
          className={`text-4xl font-bold tracking-tight tabular-nums mt-1.5 ${
            data.buyingPower < 0 ? 'text-red-600' : 'text-neutral-900'
          }`}
        >
          {formatYen(data.buyingPower)}
        </div>

        <p className={`text-xs mt-1 ${statusConfig.text}`}>{data.statusMessage}</p>

        {/* Allowance Guide */}
        <div className="grid grid-cols-2 gap-2.5 mt-4">
          <div className="rounded-xl bg-[#f6f7f9] px-3.5 py-2.5">
            <div className="text-[11px] text-neutral-500">
              1日目安（残り{data.remainingDaysInMonth}日）
            </div>
            <div
              className={`text-lg font-bold tabular-nums mt-0.5 ${
                data.dailyAllowance < 0 ? 'text-red-600' : 'text-neutral-900'
              }`}
            >
              {formatYen(data.dailyAllowance)}
              <span className="text-xs font-normal text-neutral-500"> /日</span>
            </div>
          </div>
          <div className="rounded-xl bg-[#f6f7f9] px-3.5 py-2.5">
            <div className="text-[11px] text-neutral-500">1週間あたり目安</div>
            <div
              className={`text-lg font-bold tabular-nums mt-0.5 ${
                data.weeklyAllowance < 0 ? 'text-red-600' : 'text-neutral-900'
              }`}
            >
              {formatYen(data.weeklyAllowance)}
              <span className="text-xs font-normal text-neutral-500"> /週</span>
            </div>
          </div>
        </div>

        {/* Simple Proportion Bar */}
        <div className="mt-4">
          <div className="h-2 w-full rounded-full bg-neutral-100 overflow-hidden flex">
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
          <div className="flex items-center justify-between text-[10px] text-neutral-500 mt-1.5">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              余力
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              引き落とし拘束 {Math.round(holdRatio)}%
            </span>
            {data.settings.safetyBuffer > 0 && (
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-neutral-400" />
                安全枠
              </span>
            )}
          </div>
        </div>

        {/* Wallet Balances Breakdown (現金残高 / PayPay / Suica) */}
        <div className="mt-3.5 pt-3 border-t border-neutral-100 space-y-1.5">
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={onGoReconcile}
              className="text-left rounded-xl bg-[#f6f7f9] hover:bg-neutral-100 px-2.5 py-2 transition"
            >
              <div className="flex items-center gap-1 text-[10px] font-medium text-neutral-500">
                <span className="w-1.5 h-1.5 rounded-full bg-neutral-500 shrink-0" />
                現金残高
              </div>
              <div className="font-bold tabular-nums text-[15px] leading-tight text-neutral-900 mt-1 truncate">
                {formatYen(data.cashPool)}
              </div>
            </button>

            <button
              type="button"
              onClick={onGoReconcile}
              className="text-left rounded-xl bg-[#f6f7f9] hover:bg-neutral-100 px-2.5 py-2 transition"
            >
              <div className="flex items-center gap-1 text-[10px] font-medium text-neutral-500">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                PayPay
              </div>
              <div className="font-bold tabular-nums text-[15px] leading-tight text-neutral-900 mt-1 truncate">
                {formatYen(data.paypayBalance)}
              </div>
            </button>

            <button
              type="button"
              onClick={onGoReconcile}
              className="text-left rounded-xl bg-[#f6f7f9] hover:bg-neutral-100 px-2.5 py-2 transition"
            >
              <div className="flex items-center gap-1 text-[10px] font-medium text-neutral-500">
                <span className="w-1.5 h-1.5 rounded-full bg-lime-600 shrink-0" />
                Suica
              </div>
              <div className="font-bold tabular-nums text-[15px] leading-tight text-neutral-900 mt-1 truncate">
                {formatYen(data.suicaBalance)}
              </div>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onGoSalaryTab()}
              className="rounded-xl bg-[#f6f7f9] hover:bg-neutral-100 px-3 py-2 transition flex items-center justify-between gap-2"
            >
              <span className="text-[11px] font-medium text-neutral-500">給料予定</span>
              <span className="font-bold tabular-nums text-sm text-emerald-700">
                {formatYen(data.plannedSalaryThisMonth, true)}
              </span>
            </button>

            <div className="rounded-xl bg-[#f6f7f9] px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-neutral-500">引落予定</span>
              <span className="font-bold tabular-nums text-sm text-amber-700">
                {data.totalDebitHold > 0 ? `-${formatYen(data.totalDebitHold)}` : formatYen(0)}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-2.5 pt-2 border-t border-neutral-100 flex items-center justify-between text-[11px] text-neutral-500">
          <span>
            手元余力（見込除く）:{' '}
            <strong
              className={`tabular-nums ${
                data.immediateBuyingPower < 0 ? 'text-red-600' : 'text-neutral-800'
              }`}
            >
              {formatYen(data.immediateBuyingPower)}
            </strong>
          </span>
          {data.settings.safetyBuffer > 0 && (
            <span className="tabular-nums">安全枠: -{formatYen(data.settings.safetyBuffer)}</span>
          )}
        </div>
      </section>

      {/* Quick Period Pulse */}
      <section className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={onGoHistoryTab}
          className="rounded-2xl bg-white border border-neutral-200 p-3 text-left hover:border-neutral-300 transition"
        >
          <div className="text-[10px] text-neutral-500">今日の支出</div>
          <div className="text-base font-bold tabular-nums text-neutral-900 mt-0.5">
            {formatYen(data.todayExpenseTotal)}
          </div>
        </button>
        <button
          type="button"
          onClick={onGoHistoryTab}
          className="rounded-2xl bg-white border border-neutral-200 p-3 text-left hover:border-neutral-300 transition"
        >
          <div className="text-[10px] text-neutral-500">今週</div>
          <div className="text-base font-bold tabular-nums text-neutral-900 mt-0.5">
            {formatYen(data.thisWeekExpenseTotal)}
          </div>
        </button>
        <button
          type="button"
          onClick={onGoHistoryTab}
          className="rounded-2xl bg-white border border-neutral-200 p-3 text-left hover:border-neutral-300 transition"
        >
          <div className="text-[10px] text-neutral-500">今月の支出</div>
          <div className="text-base font-bold tabular-nums text-neutral-900 mt-0.5">
            {formatYen(data.thisMonthExpenseTotal)}
          </div>
        </button>
      </section>

      {/* Credit Card & Cash Scheduled Debits */}
      <section className="rounded-2xl bg-white border border-neutral-200 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-neutral-100 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-neutral-900">引き落とし予定</h2>
            <p className="text-[11px] text-neutral-500">
              次回引落分を余力に計上・カードは土日祝→翌平日
            </p>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-neutral-400">拘束合計</div>
            <div className="text-sm font-bold tabular-nums text-neutral-900">
              {formatYen(data.totalDebitHold)}
            </div>
          </div>
        </div>

        <div className="divide-y divide-neutral-100">
          {data.cardSummaries.map((cs) => (
            <div key={cs.card.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: cs.card.color }}
                  />
                  <span className="text-sm font-semibold text-neutral-900">{cs.card.label}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-500">
                    毎月{cs.card.paymentDay}日
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-neutral-500">
                  <span>
                    次回引落:{' '}
                    <strong className="text-neutral-800 font-medium">
                      {formatDateShort(cs.nextPaymentDate)}
                    </strong>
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
                      cs.nextPaymentAmount > 0 ? 'text-neutral-900' : 'text-neutral-300'
                    }`}
                  >
                    {formatYen(cs.nextPaymentAmount)}
                  </div>
                  <div className="text-[10px] text-neutral-400">次回分</div>
                </div>
                <button
                  type="button"
                  disabled={cs.unsettledTotal <= 0}
                  onClick={() => onOpenSettle(cs)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-800 disabled:opacity-35 disabled:pointer-events-none transition"
                >
                  精算
                </button>
              </div>
            </div>
          ))}

          {/* Cash Scheduled Debits */}
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full shrink-0 bg-neutral-500" />
                <span className="text-sm font-semibold text-neutral-900">現金引き落とし</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-500">
                  {data.upcomingCashDebits.length > 0
                    ? `今月 ${data.upcomingCashDebits.length}件`
                    : '指定日'}
                </span>
              </div>
              {data.upcomingCashDebits.length > 0 ? (
                <div className="mt-1 space-y-0.5 text-[11px] text-neutral-500">
                  {data.upcomingCashDebits.map((item) => (
                    <div key={item.subscriptionId} className="flex items-center gap-2 min-w-0">
                      <span className="font-medium text-neutral-800 tabular-nums shrink-0">
                        {formatDateShort(item.debitDate)}
                      </span>
                      <span className="truncate">
                        {item.name}
                        {item.source !== 'cash' ? ` (${SOURCE_LABELS[item.source]})` : ''}
                      </span>
                      <span className="tabular-nums text-neutral-600 shrink-0">
                        {formatYen(item.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-1 text-[11px] text-neutral-400">
                  今月の未実行予定なし（サブスクで設定可）
                </div>
              )}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <div className="text-right">
                <div
                  className={`text-base font-bold tabular-nums ${
                    data.totalCashDebitHold > 0 ? 'text-neutral-900' : 'text-neutral-300'
                  }`}
                >
                  {formatYen(data.totalCashDebitHold)}
                </div>
                <div className="text-[10px] text-neutral-400">今月予定</div>
              </div>
              <button
                type="button"
                onClick={onGoSubscriptionsTab}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-800 transition"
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
      <section className="rounded-2xl bg-white border border-neutral-200 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-neutral-900">年間収入サマリー</h2>
          <div className="flex items-center gap-1 bg-neutral-100 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => onChangeYear(selectedYear - 1)}
              className="p-1 text-neutral-500 hover:text-neutral-900"
              aria-label="前年"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 text-xs font-semibold tabular-nums text-neutral-800">
              {selectedYear}年
            </span>
            <button
              type="button"
              onClick={() => onChangeYear(selectedYear + 1)}
              className="p-1 text-neutral-500 hover:text-neutral-900"
              aria-label="翌年"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl bg-[#f6f7f9] p-3">
            <div className="text-[11px] text-neutral-500">給料枠 年間合計</div>
            <div className="text-lg font-bold tabular-nums text-emerald-700 mt-0.5">
              {formatYen(data.annualIncome.salaryTotal)}
            </div>
          </div>
          <div className="rounded-xl bg-[#f6f7f9] p-3">
            <div className="text-[11px] text-neutral-500">臨時収入枠 年間合計</div>
            <div className="text-lg font-bold tabular-nums text-blue-700 mt-0.5">
              {formatYen(data.annualIncome.extraTotal)}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between px-0.5 text-xs text-neutral-500">
          <span>年間収入 総合計</span>
          <span className="font-bold tabular-nums text-neutral-900">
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
                    className="w-full rounded-t-sm overflow-hidden bg-neutral-100 flex flex-col justify-end"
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
                  <span className="text-[9px] text-neutral-400 mt-1 tabular-nums">{m.month}</span>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
