import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, TrendingDown, TrendingUp } from 'lucide-react';
import type { AssetHoldingType, AssetOverview } from '../../shared/types';
import { formatDateShort, formatYen } from '../lib/format';
import { InfoButton } from './InfoButton';

interface AssetSummarySectionProps {
  assets: AssetOverview;
}

type RangeKey = '1M' | '3M' | '1Y' | 'ALL';

interface SegmentItem {
  key: 'cashPool' | 'paypayBalance' | 'suicaBalance' | 'mutualFund' | 'jpStock' | 'usStock';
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
    badgeClass: 'bg-blue-500/10 text-blue-700',
  },
  jp_stock: {
    label: '国内株式',
    badgeClass: 'bg-amber-500/10 text-amber-700',
  },
  us_stock: {
    label: '米国株式',
    badgeClass: 'bg-violet-500/10 text-violet-700',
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

const NICE_Y_STEPS = [
  10_000, 20_000, 50_000, 100_000, 200_000, 250_000, 500_000, 1_000_000,
  2_000_000, 2_500_000, 5_000_000, 10_000_000, 20_000_000, 50_000_000,
  100_000_000,
];

function computeNiceYAxis(rawMin: number, rawMax: number): {
  minVal: number;
  maxVal: number;
  ticks: number[];
} {
  let min = rawMin;
  let max = rawMax;
  if (min === max) {
    const pad = Math.max(50_000, Math.round(Math.abs(max) * 0.1));
    min = min >= 0 ? Math.max(0, min - pad) : min - pad;
    max = max + pad;
  }

  const rawSpan = Math.max(1, max - min);
  const rawStep = rawSpan / 4;
  let stepIdx = NICE_Y_STEPS.findIndex((s) => s >= rawStep);
  if (stepIdx === -1) stepIdx = NICE_Y_STEPS.length - 1;

  const minFloor = min >= 0 ? 0 : -Infinity;
  let step = NICE_Y_STEPS[stepIdx];
  let minVal = Math.max(minFloor, Math.floor(min / step) * step);
  let maxVal = Math.ceil(max / step) * step;
  if (maxVal === minVal) {
    maxVal = minVal + step;
  }

  while ((maxVal - minVal) / step > 4 && stepIdx < NICE_Y_STEPS.length - 1) {
    stepIdx += 1;
    step = NICE_Y_STEPS[stepIdx];
    minVal = Math.max(minFloor, Math.floor(min / step) * step);
    maxVal = Math.ceil(max / step) * step;
  }

  const ticks: number[] = [];
  for (let v = minVal; v <= maxVal; v += step) {
    ticks.push(v);
  }
  return { minVal, maxVal, ticks };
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
  const [showTotalLine, setShowTotalLine] = useState(true);
  const [showCashLine, setShowCashLine] = useState(true);
  const [showInvestLine, setShowInvestLine] = useState(true);
  const [activeHistoryDate, setActiveHistoryDate] = useState<string | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const isScrubbingRef = useRef(false);
  const donutSectionRef = useRef<HTMLDivElement | null>(null);
  const donutSvgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (activeSegKey === null) return;
    const handleOutside = (e: PointerEvent) => {
      if (
        donutSectionRef.current &&
        !donutSectionRef.current.contains(e.target as Node)
      ) {
        setActiveSegKey(null);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [activeSegKey]);

  useEffect(() => {
    if (activeHistoryDate === null) return;
    const handleOutside = (e: PointerEvent) => {
      if (
        chartContainerRef.current &&
        !chartContainerRef.current.contains(e.target as Node)
      ) {
        setActiveHistoryDate(null);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [activeHistoryDate]);

  const toggleSeries = (series: 'total' | 'cash' | 'invest') => {
    const activeCount =
      Number(showTotalLine) + Number(showCashLine) + Number(showInvestLine);
    if (series === 'total') {
      if (showTotalLine && activeCount === 1) return;
      setShowTotalLine((v) => !v);
    } else if (series === 'cash') {
      if (showCashLine && activeCount === 1) return;
      setShowCashLine((v) => !v);
    } else {
      if (showInvestLine && activeCount === 1) return;
      setShowInvestLine((v) => !v);
    }
  };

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
    ],
    [assets]
  );

  const positiveTotal = useMemo(
    () => segments.reduce((sum, s) => sum + Math.max(0, s.amount), 0),
    [segments]
  );

  const combinedInvestmentTotal = assets.investmentTotal + assets.brokerageCash;
  const summaryTotal = Math.max(0, assets.liquidTotal) + Math.max(0, combinedInvestmentTotal);
  const liquidRatio =
    summaryTotal > 0 ? (Math.max(0, assets.liquidTotal) / summaryTotal) * 100 : 0;
  const investmentRatio =
    summaryTotal > 0 ? (Math.max(0, combinedInvestmentTotal) / summaryTotal) * 100 : 0;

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
        const startRatio = accRatio;
        const endRatio = accRatio + ratio;
        accRatio = endRatio;
        return {
          ...s,
          ratio,
          length,
          offset,
          startRatio,
          endRatio,
        };
      });
  }, [segments, positiveTotal, circumference]);

  const handleDonutClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = donutSvgRef.current;
    if (!svg || donutSlices.length === 0) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((e.clientX - rect.left) / rect.width) * 132 - 66;
    const y = ((e.clientY - rect.top) / rect.height) * 132 - 66;
    const dist = Math.hypot(x, y);
    if (dist < 30) {
      setActiveSegKey(null);
      return;
    }
    if (dist > 66) return;
    const rad = (Math.atan2(y, x) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2);
    const fraction = rad / (Math.PI * 2);
    const hit =
      donutSlices.find((s) => fraction >= s.startRatio && fraction < s.endRatio) ??
      donutSlices[donutSlices.length - 1];
    setActiveSegKey((prev) => (prev === hit.key ? null : hit.key));
  };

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
      const investWithCash = p.investmentTotal + p.brokerageCash;
      if (showTotalLine) values.push(p.totalAssets);
      if (showCashLine) values.push(p.cashPool);
      if (showInvestLine) values.push(investWithCash);
    }
    if (values.length === 0) {
      for (const p of filteredHistory) {
        values.push(p.totalAssets);
      }
    }

    const { minVal, maxVal, ticks } = computeNiceYAxis(
      Math.min(...values),
      Math.max(...values)
    );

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
      yInvest: getY(p.investmentTotal + p.brokerageCash),
    }));

    const buildPath = (key: 'yTotal' | 'yCash' | 'yInvest') =>
      points
        .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt[key].toFixed(1)}`)
        .join(' ');

    const yTicks = ticks
      .slice()
      .reverse()
      .map((val) => ({ y: getY(val), label: formatCompactYen(val) }));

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
      innerW,
      innerH,
      points,
      totalPath: buildPath('yTotal'),
      cashPath: buildPath('yCash'),
      investPath: buildPath('yInvest'),
      yTicks,
      xLabelIndices,
    };
  }, [filteredHistory, showTotalLine, showCashLine, showInvestLine]);

  const activePoint = useMemo(() => {
    if (!activeHistoryDate || !chartData) return null;
    return chartData.points.find((p) => p.date === activeHistoryDate) ?? null;
  }, [activeHistoryDate, chartData]);

  const selectPointByClientX = (clientX: number) => {
    if (!chartData || !svgRef.current || chartData.points.length === 0) return;
    if (chartData.points.length === 1) {
      setActiveHistoryDate(chartData.points[0].date);
      return;
    }
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * chartData.width;
    const ratio = Math.max(0, Math.min(1, (svgX - chartData.padLeft) / chartData.innerW));
    const idx = Math.round(ratio * (chartData.points.length - 1));
    setActiveHistoryDate(chartData.points[idx].date);
  };

  const updatedLabel = formatUpdatedAt(assets.sourceGeneratedAt, assets.latestDate);

  return (
    <div className="space-y-4">
      {/* Asset Portfolio Card */}
      <section className="ios-card p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-bold text-[#1C1C1E]">資産管理</h2>
            <InfoButton
              title="資産管理"
              content="現金・PayPay・Suica の残高と、NISA・証券口座の投資資産（証券余力を含む）を合算した総資産と構成比です。円グラフや項目をタップすると内訳の詳細を確認できます。"
            />
          </div>
          {assets.hasData ? (
            <span className="text-[11px] text-[#8E8E93] tabular-nums">
              NISA {updatedLabel} 更新
            </span>
          ) : (
            <span className="text-[11px] text-[#8E8E93]">NISA未同期</span>
          )}
        </div>

        {/* Total Assets Hero */}
        <div className="flex items-end justify-between gap-2 flex-wrap">
          <div>
            <div className="text-[11px] text-[#8E8E93]">総資産</div>
            <div className="text-2xl font-bold tracking-tight tabular-nums text-[#1C1C1E] mt-0.5">
              {formatYen(assets.totalAssets)}
            </div>
          </div>

          {assets.hasData && assets.dayPnl !== null && (
            <div className="text-right">
              <div className="text-[10px] text-[#8E8E93]">証券口座 前日比</div>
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
            <div className="ios-inset px-3 py-2.5">
              <div className="flex items-center justify-between text-[11px] text-[#8E8E93]">
                <span>現金・電子マネー</span>
                <span className="tabular-nums font-medium">{liquidRatio.toFixed(1)}%</span>
              </div>
              <div className="text-base font-bold tabular-nums text-emerald-700 mt-0.5">
                {formatYen(assets.liquidTotal)}
              </div>
            </div>

            <div className="ios-inset px-3 py-2.5">
              <div className="flex items-center justify-between text-[11px] text-[#8E8E93]">
                <span>投資資産</span>
                <span className="tabular-nums font-medium">{investmentRatio.toFixed(1)}%</span>
              </div>
              <div className="text-base font-bold tabular-nums text-blue-700 mt-0.5">
                {formatYen(combinedInvestmentTotal)}
              </div>
            </div>
          </div>

          {assets.hasData && assets.unrealizedPnl !== null && (
            <div className="ios-inset px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[#8E8E93] shrink-0">評価損益</span>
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
        <div ref={donutSectionRef} className="flex flex-col sm:flex-row items-center gap-4 pt-1">
          <div className="relative w-36 h-36 shrink-0">
            <svg
              ref={donutSvgRef}
              viewBox="0 0 132 132"
              className="w-full h-full -rotate-90 cursor-pointer"
              onClick={handleDonutClick}
            >
              <circle
                cx="66"
                cy="66"
                r={radius}
                fill="none"
                stroke="#f1f5f9"
                strokeWidth="18"
                pointerEvents="none"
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
                    pointerEvents="none"
                    className="transition-all duration-200"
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
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${meta.badgeClass}`}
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
      <section className="ios-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-bold text-[#1C1C1E]">総資産推移</h2>
            <InfoButton
              title="総資産推移"
              content="毎朝の NISA レポート実行時に 1 日 1 回スナップショットが記録され、2 日目以降から推移線が描画されます。"
            />
          </div>
          <div className="flex items-center gap-0.5 ios-segmented">
            {(['1M', '3M', '1Y', 'ALL'] as RangeKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setRange(key);
                  setActiveHistoryDate(null);
                }}
                className={`px-2 py-0.5 rounded-[8px] text-[11px] font-semibold transition ${
                  range === key
                    ? 'ios-segmented-active'
                    : 'text-[#636366] active:opacity-70'
                }`}
              >
                {key === 'ALL' ? '全期間' : key}
              </button>
            ))}
          </div>
        </div>

        {/* Series Legend / Toggles */}
        <div className="flex items-center gap-2 flex-wrap text-[11px]">
          <button
            type="button"
            onClick={() => toggleSeries('total')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full transition ${
              showTotalLine
                ? 'bg-orange-500/10 text-orange-700 font-semibold'
                : 'bg-[#F2F2F7] text-[#8E8E93]'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-orange-500" />
            総資産
          </button>
          <button
            type="button"
            onClick={() => toggleSeries('cash')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full transition ${
              showCashLine
                ? 'bg-emerald-500/10 text-emerald-700 font-semibold'
                : 'bg-[#F2F2F7] text-[#8E8E93]'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            現金・電子マネー
          </button>
          <button
            type="button"
            onClick={() => toggleSeries('invest')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full transition ${
              showInvestLine
                ? 'bg-blue-500/10 text-blue-700 font-semibold'
                : 'bg-[#F2F2F7] text-[#8E8E93]'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-blue-500" />
            投資資産
          </button>
        </div>

        {chartData ? (
          <div
            ref={chartContainerRef}
            className="relative w-full"
            onTouchStart={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
          >
            {/* Floating Popup shown only when tapping/dragging the chart */}
            {activePoint && (
              <div
                className="absolute bottom-full mb-1.5 z-20 pointer-events-none bg-white/95 backdrop-blur-sm border border-neutral-200 rounded-xl px-3 py-2 shadow-lg min-w-[172px] space-y-1 text-[11px] tabular-nums"
                style={(() => {
                  const xPct = (activePoint.x / chartData.width) * 100;
                  if (xPct < 30) return { left: '4px' };
                  if (xPct > 70) return { right: '4px' };
                  return { left: `${xPct}%`, transform: 'translateX(-50%)' };
                })()}
              >
                <div className="font-bold text-neutral-900">
                  {formatDateShort(activePoint.date)}
                </div>
                {showTotalLine && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 text-neutral-600">
                      <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
                      総資産
                    </span>
                    <span className="font-bold text-neutral-900">
                      {formatYen(activePoint.totalAssets)}
                    </span>
                  </div>
                )}
                {showCashLine && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 text-neutral-600">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                      現金等
                    </span>
                    <span className="font-bold text-emerald-700">
                      {formatYen(activePoint.cashPool)}
                    </span>
                  </div>
                )}
                {showInvestLine && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 text-neutral-600">
                      <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                      投資資産
                    </span>
                    <span className="font-bold text-blue-700">
                      {formatYen(activePoint.investmentTotal + activePoint.brokerageCash)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* SVG Line Chart */}
            <svg
              ref={svgRef}
              viewBox={`0 0 ${chartData.width} ${chartData.height}`}
              className="w-full h-auto select-none cursor-crosshair"
              style={{ touchAction: 'none' }}
              role="img"
              aria-label="総資産推移グラフ"
              onPointerDown={(e) => {
                e.stopPropagation();
                isScrubbingRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                selectPointByClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                if (!isScrubbingRef.current) return;
                e.stopPropagation();
                selectPointByClientX(e.clientX);
              }}
              onPointerUp={(e) => {
                isScrubbingRef.current = false;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
              onPointerCancel={(e) => {
                isScrubbingRef.current = false;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
            >
              {/* Horizontal Grid & Y Labels */}
              {chartData.yTicks.map((tick, idx) => (
                <g key={idx}>
                  <line
                    x1={chartData.padLeft}
                    x2={chartData.width - chartData.padRight}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="#e5e7eb"
                    strokeDasharray={idx === chartData.yTicks.length - 1 ? undefined : '3 3'}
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

              {/* Vertical guide line for active point */}
              {activePoint && (
                <line
                  x1={activePoint.x}
                  x2={activePoint.x}
                  y1={chartData.padTop}
                  y2={chartData.padTop + chartData.innerH}
                  stroke="#d4d4d8"
                  strokeDasharray="2 2"
                  strokeWidth="1"
                />
              )}

              {/* Equal-weight colored lines for all 3 series */}
              {showCashLine && chartData.points.length >= 2 && (
                <path
                  d={chartData.cashPath}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {showInvestLine && chartData.points.length >= 2 && (
                <path
                  d={chartData.investPath}
                  fill="none"
                  stroke="#3b82f6"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {showTotalLine && chartData.points.length >= 2 && (
                <path
                  d={chartData.totalPath}
                  fill="none"
                  stroke="#f97316"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Uniform Data Point Dots */}
              {chartData.points.map((pt) => {
                const isActive = activePoint?.date === pt.date;
                const r = isActive ? 4 : chartData.points.length <= 12 ? 2.5 : 0;
                if (r === 0) return null;
                return (
                  <g key={pt.date}>
                    {showCashLine && (
                      <circle
                        cx={pt.x}
                        cy={pt.yCash}
                        r={r}
                        fill="#10b981"
                        stroke={isActive ? '#ffffff' : undefined}
                        strokeWidth={isActive ? '1.5' : undefined}
                      />
                    )}
                    {showInvestLine && (
                      <circle
                        cx={pt.x}
                        cy={pt.yInvest}
                        r={r}
                        fill="#3b82f6"
                        stroke={isActive ? '#ffffff' : undefined}
                        strokeWidth={isActive ? '1.5' : undefined}
                      />
                    )}
                    {showTotalLine && (
                      <circle
                        cx={pt.x}
                        cy={pt.yTotal}
                        r={r}
                        fill="#f97316"
                        stroke={isActive ? '#ffffff' : undefined}
                        strokeWidth={isActive ? '1.5' : undefined}
                      />
                    )}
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
        ) : (
          <div className="rounded-xl bg-[#f6f7f9] px-4 py-6 text-center text-xs text-neutral-400">
            まだ日次資産ログがありません。毎朝の NISA レポート実行時に自動で記録されます。
          </div>
        )}
      </section>
    </div>
  );
};
