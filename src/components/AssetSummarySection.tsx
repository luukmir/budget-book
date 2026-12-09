import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, PieChart, TrendingDown, TrendingUp } from 'lucide-react';
import type { AssetHoldingType, AssetOverview } from '../../shared/types';
import { formatDateShort, formatYen } from '../lib/format';

interface AssetSummarySectionProps {
  assets: AssetOverview;
}

type RangeKey = '1M' | '3M' | '1Y' | 'ALL';

interface SegmentItem {
  key: 'cashPool' | 'paypayBalance' | 'suicaBalance' | 'mutualFund' | 'jpStock' | 'usStock' | 'brokerageCash';
  label: string;
  amount: number;
  color: string;
  dotClass: string;
}

const HOLDING_TYPE_META: Record<
  AssetHoldingType,
  { label: string; badgeClass: string }
> = {
  mutual_fund: {
    label: '投信',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200/80',
  },
  jp_stock: {
    label: '国内株式',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200/80',
  },
  us_stock: {
    label: '米国株式',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200/80',
  },
};

function formatCompactYen(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 100_000_000) {
    return `${sign}¥${(abs / 100_000_000).toFixed(1)}億`;
  }
  if (abs >= 10_000) {
    const man = abs / 10_000;
    return `${sign}¥${man >= 100 ? Math.round(man) : Number(man.toFixed(1))}万`;
  }
  return `${sign}¥${Math.round(abs).toLocaleString('ja-JP')}`;
}

function formatUpdatedAt(iso: string | null, fallbackDate: string | null): string {
  if (iso) {
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) {
      const m = d.getMonth() + 1;
      const day = d.getDate();
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${m}/${day} ${hh}:${mm}`;
    }
  }
  if (fallbackDate) {
    return formatDateShort(fallbackDate);
  }
  return '';
}

function formatShortMD(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3) return dateStr;
  return `${parts[1]}/${parts[2]}`;
}

function formatPct(pct: number | null, showPlus = false): string {
  if (pct === null || !Number.isFinite(pct)) return '';
  const sign = showPlus && pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

export const AssetSummarySection: React.FC<AssetSummarySectionProps> = ({ assets }) => {
  const [activeSegKey, setActiveSegKey] = useState<SegmentItem['key'] | null>(null);
  const [holdingsOpen, setHoldingsOpen] = useState(false);
  const [range, setRange] = useState<RangeKey>('1M');
  const [showCashLine, setShowCashLine] = useState(true);
  const [showInvestLine, setShowInvestLine] = useState(true);
  const [selectedHistoryDate, setSelectedHistoryDate] = useState<string | null>(null);

  const segments: SegmentItem[] = useMemo(
    () => [
      {
        key: 'cashPool',
        label: '現金残高',
        amount: assets.cashPool,
        color: '#10b981',
        dotClass: 'bg-emerald-500',
      },
      {
        key: 'paypayBalance',
        label: 'PayPay',
        amount: assets.paypayBalance,
        color: '#f43f5e',
        dotClass: 'bg-rose-500',
      },
      {
        key: 'suicaBalance',
        label: 'Suica',
        amount: assets.suicaBalance,
        color: '#84cc16',
        dotClass: 'bg-lime-500',
      },
      {
        key: 'mutualFund',
        label: '投資信託',
        amount: assets.mutualFund,
        color: '#3b82f6',
        dotClass: 'bg-blue-500',
      },
      {
        key: 'jpStock',
        label: '国内株式',
        amount: assets.jpStock,
        color: '#f59e0b',
        dotClass: 'bg-amber-500',
      },
      {
        key: 'usStock',
        label: '米国株式',
        amount: assets.usStock,
        color: '#8b5cf6',
        dotClass: 'bg-violet-500',
      },
      {
        key: 'brokerageCash',
        label: '証券余力',
        amount: assets.brokerageCash,
        color: '#06b6d4',
        dotClass: 'bg-cyan-500',
      },
    ],
    [assets]
  );

  const positiveTotal = useMemo(
    () => segments.reduce((sum, s) => sum + Math.max(0, s.amount), 0),
    [segments]
  );

  const investmentRatio =
    positiveTotal > 0 ? (Math.max(0, assets.investmentTotal) / positiveTotal) * 100 : 0;

  // Donut chart geometry
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const donutSlices = useMemo(() => {
    if (positiveTotal <= 0) return [];
    let accRatio = 0;
    return segments
      .filter((s) => s.amount > 0)
      .map((s) => {
        const ratio = s.amount / positiveTotal;
        const length = ratio * circumference;
        const offset = -accRatio * circumference;
        accRatio += ratio;
        return {
          ...s,
          ratio,
          length,
          offset,
        };
      });
  }, [segments, positiveTotal, circumference]);

  const activeSegment = activeSegKey
    ? segments.find((s) => s.key === activeSegKey) ?? null
    : null;

  // Filtered daily history for trend line chart
  const filteredHistory = useMemo(() => {
    if (assets.history.length === 0) return [];
    if (range === 'ALL') return assets.history;
    const daysMap: Record<Exclude<RangeKey, 'ALL'>, number> = {
      '1M': 31,
      '3M': 93,
      '1Y': 366,
    };
    const latestDateStr = assets.history[assets.history.length - 1].date;
    const latestTs = Date.parse(`${latestDateStr}T00:00:00Z`);
    const cutoffTs = latestTs - daysMap[range] * 86_400_000;
    return assets.history.filter((p) => Date.parse(`${p.date}T00:00:00Z`) >= cutoffTs);
  }, [assets.history, range]);

  const selectedPoint = useMemo(() => {
    if (filteredHistory.length === 0) return null;
    if (selectedHistoryDate) {
      const found = filteredHistory.find((p) => p.date === selectedHistoryDate);
      if (found) return found;
    }
    return filteredHistory[filteredHistory.length - 1];
  }, [filteredHistory, selectedHistoryDate]);

  // Line chart geometry
  const chartData = useMemo(() => {
    if (filteredHistory.length === 0) return null;
    const width = 360;
    const height = 148;
    const padLeft = 46;
    const padRight = 12;
    const padTop = 14;
    const padBottom = 24;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;

    const values: number[] = [];
    for (const p of filteredHistory) {
      values.push(p.totalAssets);
      if (showCashLine) values.push(p.cashPool);
      if (showInvestLine) values.push(p.investmentTotal);
    }

    let minVal = Math.min(...values);
    let maxVal = Math.max(...values);
    if (minVal === maxVal) {
      const margin = Math.max(10_000, Math.round(Math.abs(maxVal) * 0.1));
      minVal = Math.max(0, minVal - margin);
      maxVal = maxVal + margin;
    } else {
      const span = maxVal - minVal;
      minVal = Math.max(0, minVal - span * 0.12);
      maxVal = maxVal + span * 0.12;
    }

    const span = Math.max(1, maxVal - minVal);
    const getX = (idx: number) =>
      filteredHistory.length === 1
        ? padLeft + innerW / 2
        : padLeft + (idx / (filteredHistory.length - 1)) * innerW;
    const getY = (val: number) => padTop + (1 - (val - minVal) / span) * innerH;

    const points = filteredHistory.map((p, idx) => ({
      ...p,
      x: getX(idx),
      yTotal: getY(p.totalAssets),
      yCash: getY(p.cashPool),
      yInvest: getY(p.investmentTotal),
    }));

    const buildPath = (key: 'yTotal' | 'yCash' | 'yInvest') =>
      points
        .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt[key].toFixed(1)}`)
        .join(' ');

    const totalPath = buildPath('yTotal');
    const areaPath =
      points.length >= 2
        ? `${totalPath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`
        : '';

    const yTicks = [0, 0.5, 1].map((t) => {
      const val = minVal + span * (1 - t);
      return { y: padTop + innerH * t, label: formatCompactYen(val) };
    });

    const xLabelIndices =
      points.length <= 1
        ? [0]
        : points.length === 2
          ? [0, 1]
          : [0, Math.floor((points.length - 1) / 2), points.length - 1];

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      innerH,
      points,
      totalPath,
      areaPath,
      cashPath: buildPath('yCash'),
      investPath: buildPath('yInvest'),
      yTicks,
      xLabelIndices,
    };
  }, [filteredHistory, showCashLine, showInvestLine]);

  const updatedLabel = formatUpdatedAt(assets.sourceGeneratedAt, assets.latestDate);

  return (
    <div className="space-y-4">
      {/* Asset Portfolio Card */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <PieChart className="w-4 h-4 text-neutral-700" />
            <h2 className="text-sm font-bold text-neutral-900">資産管理</h2>
          </div>
          {assets.hasData ? (
            <span className="text-[11px] text-neutral-400 tabular-nums">
              NISA {updatedLabel} 更新
            </span>
          ) : (
            <span className="text-[11px] text-neutral-400">NISA未同期</span>
          )}
        </div>

        {/* Total Assets Hero */}
        <div className="flex items-end justify-between gap-2 flex-wrap">
          <div>
            <div className="text-[11px] text-neutral-500">総資産（現金・電子マネー＋証券口座）</div>
            <div className="text-2xl font-bold tracking-tight tabular-nums text-neutral-950 mt-0.5">
              {formatYen(assets.totalAssets)}
            </div>
          </div>

          {assets.hasData && assets.dayPnl !== null && (
            <div className="text-right">
              <div className="text-[10px] text-neutral-400">証券口座 前日比</div>
              <div
                className={`inline-flex items-center gap-0.5 text-xs font-bold tabular-nums ${
                  assets.dayPnl >= 0 ? 'text-emerald-600' : 'text-red-600'
                }`}
              >
                {assets.dayPnl >= 0 ? (
                  <TrendingUp className="w-3.5 h-3.5" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5" />
                )}
                <span>{formatYen(assets.dayPnl, true)}</span>
                {assets.dayPnlPct !== null && (
                  <span className="font-semibold">({formatPct(assets.dayPnlPct, true)})</span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Sub Summary: Liquid vs Investment + Unrealized PnL Strip */}
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-[#f6f7f9] px-3 py-2.5">
              <div className="flex items-center justify-between text-[11px] text-neutral-500">
                <span>現金・電子マネー</span>
                <span className="tabular-nums font-medium">
                  {positiveTotal > 0
                    ? `${((Math.max(0, assets.liquidTotal) / positiveTotal) * 100).toFixed(1)}%`
                    : '0.0%'}
                </span>
              </div>
              <div className="text-base font-bold tabular-nums text-emerald-700 mt-0.5">
                {formatYen(assets.liquidTotal)}
              </div>
            </div>

            <div className="rounded-xl bg-[#f6f7f9] px-3 py-2.5">
              <div className="flex items-center justify-between text-[11px] text-neutral-500">
                <span>投資資産</span>
                <span className="tabular-nums font-medium">{investmentRatio.toFixed(1)}%</span>
              </div>
              <div className="text-base font-bold tabular-nums text-blue-700 mt-0.5">
                {formatYen(assets.investmentTotal)}
              </div>
            </div>
          </div>

          {assets.hasData && assets.unrealizedPnl !== null && (
            <div className="rounded-xl bg-[#f6f7f9] px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-neutral-500 shrink-0">評価損益</span>
              <span
                className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                  assets.unrealizedPnl >= 0 ? 'text-emerald-600' : 'text-red-600'
                }`}
              >
                {formatYen(assets.unrealizedPnl, true)}
                {assets.unrealizedPnlPct !== null
                  ? ` (${formatPct(assets.unrealizedPnlPct, true)})`
                  : ''}
              </span>
            </div>
          )}
        </div>

        {/* Donut Chart + 5-Category Allocation */}
        <div className="flex flex-col sm:flex-row items-center gap-4 pt-1">
          <div className="relative w-36 h-36 shrink-0">
            <svg viewBox="0 0 132 132" className="w-full h-full -rotate-90">
              <circle
                cx="66"
                cy="66"
                r={radius}
                fill="none"
                stroke="#f1f5f9"
                strokeWidth="18"
              />
              {donutSlices.map((slice) => {
                const isSelected = activeSegKey === slice.key;
                const isDimmed = activeSegKey !== null && !isSelected;
                return (
                  <circle
                    key={slice.key}
                    cx="66"
                    cy="66"
                    r={radius}
                    fill="none"
                    stroke={slice.color}
                    strokeWidth={isSelected ? 21 : 18}
                    strokeDasharray={`${slice.length} ${circumference}`}
                    strokeDashoffset={slice.offset}
                    opacity={isDimmed ? 0.35 : 1}
                    className="transition-all duration-200 cursor-pointer"
                    onMouseEnter={() => setActiveSegKey(slice.key)}
                    onMouseLeave={() => setActiveSegKey(null)}
                    onClick={() =>
                      setActiveSegKey((prev) => (prev === slice.key ? null : slice.key))
                    }
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
              {activeSegment ? (
                <>
                  <span className="text-[10px] text-neutral-500 font-medium truncate max-w-full">
                    {activeSegment.label}
                  </span>
                  <span className="text-xs font-bold tabular-nums text-neutral-900 mt-0.5">
                    {formatCompactYen(activeSegment.amount)}
                  </span>
                  <span className="text-[10px] font-semibold tabular-nums text-neutral-500">
                    {positiveTotal > 0
                      ? `${((Math.max(0, activeSegment.amount) / positiveTotal) * 100).toFixed(1)}%`
                      : '0.0%'}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[10px] text-neutral-400">投資比率</span>
                  <span className="text-base font-bold tabular-nums text-neutral-900">
                    {investmentRatio.toFixed(1)}%
                  </span>
                  <span className="text-[10px] text-neutral-400 tabular-nums">
                    {formatCompactYen(assets.totalAssets)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="w-full flex-1 space-y-1.5">
            {segments.map((seg) => {
              const pct =
                positiveTotal > 0 ? (Math.max(0, seg.amount) / positiveTotal) * 100 : 0;
              const isSelected = activeSegKey === seg.key;
              return (
                <button
                  key={seg.key}
                  type="button"
                  onMouseEnter={() => setActiveSegKey(seg.key)}
                  onMouseLeave={() => setActiveSegKey(null)}
                  onClick={() =>
                    setActiveSegKey((prev) => (prev === seg.key ? null : seg.key))
                  }
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition ${
                    isSelected ? 'bg-neutral-100' : 'hover:bg-neutral-50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${seg.dotClass}`} />
                    <span className="text-xs font-medium text-neutral-700 truncate">
                      {seg.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                    <span className="text-[11px] text-neutral-400 w-10 text-right">
                      {pct.toFixed(1)}%
                    </span>
                    <span className="text-xs font-bold text-neutral-900 min-w-[74px] text-right">
                      {formatYen(seg.amount)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Holdings Breakdown */}
        {assets.holdings.length > 0 && (
          <div className="border-t border-neutral-100 pt-3">
            <button
              type="button"
              onClick={() => setHoldingsOpen((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-semibold text-neutral-700 hover:text-neutral-950 transition py-0.5"
            >
              <span>保有銘柄ごとの評価額（{assets.holdings.length}銘柄）</span>
              {holdingsOpen ? (
                <ChevronUp className="w-4 h-4 text-neutral-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-neutral-400" />
              )}
            </button>

            {holdingsOpen && (
              <div className="mt-2.5 divide-y divide-neutral-100 rounded-xl border border-neutral-100 bg-[#fafbfc]">
                {assets.holdings.map((h) => {
                  const meta = HOLDING_TYPE_META[h.type];
                  return (
                    <div
                      key={`${h.type}-${h.code || h.name}`}
                      className="px-3 py-2.5 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          {h.account && (
                            <span className="text-[10px] text-neutral-400">{h.account}</span>
                          )}
                          {h.weightPct !== null && (
                            <span className="text-[10px] text-neutral-400 tabular-nums">
                              NISA内 {h.weightPct.toFixed(1)}%
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-semibold text-neutral-900 mt-1 break-words">
                          {h.name}
                        </div>
                      </div>

                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-xs font-bold text-neutral-900">
                          {formatYen(h.valueJpy)}
                        </div>
                        <div
                          className={`text-[10px] font-medium mt-0.5 ${
                            h.dayPnlJpy >= 0 ? 'text-emerald-600' : 'text-red-600'
                          }`}
                        >
                          前日比 {formatYen(h.dayPnlJpy, true)}
                        </div>
                        {h.unrealizedPnlJpy !== null && (
                          <div
                            className={`text-[10px] whitespace-nowrap ${
                              h.unrealizedPnlJpy >= 0 ? 'text-emerald-600/90' : 'text-red-600/90'
                            }`}
                          >
                            損益 {formatYen(h.unrealizedPnlJpy, true)}
                            {h.unrealizedPnlPct !== null
                              ? ` (${formatPct(h.unrealizedPnlPct, true)})`
                              : ''}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Daily Total Assets Trend Line Chart */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-sm font-bold text-neutral-900">総資産推移（日次ログ）</h2>
          <div className="flex items-center gap-0.5 bg-neutral-100 rounded-lg p-0.5">
            {(['1M', '3M', '1Y', 'ALL'] as RangeKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setRange(key);
                  setSelectedHistoryDate(null);
                }}
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition ${
                  range === key
                    ? 'bg-white text-neutral-900 shadow-xs'
                    : 'text-neutral-500 hover:text-neutral-800'
                }`}
              >
                {key === 'ALL' ? '全期間' : key}
              </button>
            ))}
          </div>
        </div>

        {/* Series Legend / Toggles */}
        <div className="flex items-center gap-2 flex-wrap text-[11px]">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-800 font-semibold">
            <span className="w-2 h-2 rounded-full bg-neutral-900" />
            総資産
          </span>
          <button
            type="button"
            onClick={() => setShowCashLine((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border transition ${
              showCashLine
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700 font-semibold'
                : 'bg-white border-neutral-200 text-neutral-400'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            現金・電子マネー
          </button>
          <button
            type="button"
            onClick={() => setShowInvestLine((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border transition ${
              showInvestLine
                ? 'bg-blue-50 border-blue-200 text-blue-700 font-semibold'
                : 'bg-white border-neutral-200 text-neutral-400'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-blue-500" />
            投資資産
          </button>
        </div>

        {selectedPoint && chartData ? (
          <>
            {/* Selected Day Summary Strip */}
            <div className="rounded-xl bg-[#f6f7f9] px-3 py-2 flex items-center justify-between gap-2 flex-wrap text-[11px] tabular-nums">
              <span className="font-bold text-neutral-800">
                {formatDateShort(selectedPoint.date)}
              </span>
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-neutral-900 font-bold">
                  総資産 {formatYen(selectedPoint.totalAssets)}
                </span>
                <span className="text-emerald-700">
                  現金等 {formatYen(selectedPoint.cashPool)}
                </span>
                <span className="text-blue-700">
                  投資 {formatYen(selectedPoint.investmentTotal)}
                </span>
                {selectedPoint.brokerageCash > 0 && (
                  <span className="text-cyan-700">
                    証券余力 {formatYen(selectedPoint.brokerageCash)}
                  </span>
                )}
              </div>
            </div>

            {/* SVG Line Chart */}
            <div className="w-full overflow-hidden">
              <svg
                viewBox={`0 0 ${chartData.width} ${chartData.height}`}
                className="w-full h-auto select-none"
                role="img"
                aria-label="総資産推移グラフ"
              >
                <defs>
                  <linearGradient id="totalAssetsAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#171717" stopOpacity="0.12" />
                    <stop offset="100%" stopColor="#171717" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Horizontal Grid & Y Labels */}
                {chartData.yTicks.map((tick, idx) => (
                  <g key={idx}>
                    <line
                      x1={chartData.padLeft}
                      x2={chartData.width - chartData.padRight}
                      y1={tick.y}
                      y2={tick.y}
                      stroke="#e5e7eb"
                      strokeDasharray={idx === 2 ? undefined : '3 3'}
                      strokeWidth="1"
                    />
                    <text
                      x={chartData.padLeft - 6}
                      y={tick.y + 3}
                      textAnchor="end"
                      fontSize="9"
                      fill="#9ca3af"
                    >
                      {tick.label}
                    </text>
                  </g>
                ))}

                {/* Area fill under total assets */}
                {chartData.areaPath && (
                  <path d={chartData.areaPath} fill="url(#totalAssetsAreaGrad)" />
                )}

                {/* Cash Pool Line */}
                {showCashLine && chartData.points.length >= 2 && (
                  <path
                    d={chartData.cashPath}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity="0.85"
                  />
                )}

                {/* Investment Line */}
                {showInvestLine && chartData.points.length >= 2 && (
                  <path
                    d={chartData.investPath}
                    fill="none"
                    stroke="#3b82f6"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity="0.85"
                  />
                )}

                {/* Total Assets Main Line */}
                {chartData.points.length >= 2 && (
                  <path
                    d={chartData.totalPath}
                    fill="none"
                    stroke="#171717"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Interactive Data Points */}
                {chartData.points.map((pt) => {
                  const isSelected = selectedPoint.date === pt.date;
                  return (
                    <g
                      key={pt.date}
                      className="cursor-pointer"
                      onMouseEnter={() => setSelectedHistoryDate(pt.date)}
                      onClick={() => setSelectedHistoryDate(pt.date)}
                    >
                      {isSelected && (
                        <line
                          x1={pt.x}
                          x2={pt.x}
                          y1={chartData.padTop}
                          y2={chartData.padTop + chartData.innerH}
                          stroke="#d4d4d8"
                          strokeDasharray="2 2"
                          strokeWidth="1"
                        />
                      )}
                      {showCashLine && (
                        <circle
                          cx={pt.x}
                          cy={pt.yCash}
                          r={isSelected || chartData.points.length <= 12 ? 2.5 : 0}
                          fill="#10b981"
                        />
                      )}
                      {showInvestLine && (
                        <circle
                          cx={pt.x}
                          cy={pt.yInvest}
                          r={isSelected || chartData.points.length <= 12 ? 2.5 : 0}
                          fill="#3b82f6"
                        />
                      )}
                      <circle
                        cx={pt.x}
                        cy={pt.yTotal}
                        r={isSelected ? 4 : chartData.points.length <= 14 ? 2.8 : 0}
                        fill={isSelected ? '#171717' : '#ffffff'}
                        stroke="#171717"
                        strokeWidth="2"
                      />
                      {/* Invisible wider hit target for touch/mouse */}
                      <rect
                        x={pt.x - 10}
                        y={chartData.padTop}
                        width={20}
                        height={chartData.innerH}
                        fill="transparent"
                      />
                    </g>
                  );
                })}

                {/* X-Axis Labels */}
                {chartData.xLabelIndices.map((idx) => {
                  const pt = chartData.points[idx];
                  if (!pt) return null;
                  const anchor =
                    chartData.points.length === 1
                      ? 'middle'
                      : idx === 0
                        ? 'start'
                        : idx === chartData.points.length - 1
                          ? 'end'
                          : 'middle';
                  return (
                    <text
                      key={`x-${idx}`}
                      x={pt.x}
                      y={chartData.height - 6}
                      textAnchor={anchor}
                      fontSize="9"
                      fill="#9ca3af"
                    >
                      {formatShortMD(pt.date)}
                    </text>
                  );
                })}
              </svg>
            </div>

            {filteredHistory.length === 1 && (
              <p className="text-[11px] text-neutral-400 text-center">
                毎朝の NISA レポート実行時に 1 日 1 回記録され、2 日目以降から推移線が描画されます。
              </p>
            )}
          </>
        ) : (
          <div className="rounded-xl bg-[#f6f7f9] px-4 py-6 text-center text-xs text-neutral-400">
            まだ日次資産ログがありません。毎朝の NISA レポート実行時に自動で記録されます。
          </div>
        )}
      </section>
    </div>
  );
};
