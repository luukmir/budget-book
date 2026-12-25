import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarDays,
  Clock,
  LayoutDashboard,
  Plus,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import type { CardHoldSummary, DashboardSummary, QuickPreset } from '../shared/types';
import { api } from './lib/api';
import { prefetchAllTabs } from './lib/dataCache';
import { DashboardTab } from './components/DashboardTab';
import { HistoryTab } from './components/HistoryTab';
import { SalaryTab } from './components/SalaryTab';
import { SubscriptionsTab } from './components/SubscriptionsTab';
import { SettingsTab } from './components/SettingsTab';
import { QuickEntryModal, type EntryEditTarget } from './components/QuickEntryModal';
import { SettleModal } from './components/SettleModal';

type TabId = 'dashboard' | 'history' | 'recurring' | 'settings';
type RecurringSubTab = 'salary' | 'subscriptions';

const PULL_THRESHOLD = 56;
const MAX_PULL = 84;

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [recurringSubTab, setRecurringSubTab] = useState<RecurringSubTab>('salary');
  const [salaryTarget, setSalaryTarget] = useState<{ yearMonth: string; seq: number } | null>(null);
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [presets, setPresets] = useState<QuickPreset[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Pull-to-refresh state
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const pullingRef = useRef(false);
  const lastLoadedRef = useRef<{ year: number; key: number } | null>(null);

  // Modals
  const [entryOpen, setEntryOpen] = useState(false);
  const [entryInitialTab, setEntryInitialTab] = useState<'expense' | 'income'>('expense');
  const [editTarget, setEditTarget] = useState<EntryEditTarget>(null);
  const [settleTarget, setSettleTarget] = useState<CardHoldSummary | null>(null);

  const loadAll = useCallback(async (year: number, epoch: number) => {
    try {
      const [dash, presetRes] = await Promise.all([api.getDashboard(year), api.getPresets()]);
      setDashboard(dash);
      setPresets(presetRes.presets);
      setError(null);
      void prefetchAllTabs(dash.today.slice(0, 7), epoch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'サーバーに接続できません');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (
      lastLoadedRef.current?.year === selectedYear &&
      lastLoadedRef.current?.key === refreshKey
    ) {
      return;
    }
    lastLoadedRef.current = { year: selectedYear, key: refreshKey };
    loadAll(selectedYear, refreshKey);
  }, [selectedYear, refreshKey, loadAll]);

  const triggerRefresh = () => setRefreshKey((k) => k + 1);

  const handleSelectTab = (tab: TabId) => {
    if (activeTab === tab) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setSalaryTarget(null);
    setActiveTab(tab);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (entryOpen || settleTarget || refreshing) return;
    if (window.scrollY <= 0 && e.touches.length === 1) {
      touchStartXRef.current = e.touches[0].clientX;
      touchStartYRef.current = e.touches[0].clientY;
      pullingRef.current = true;
    } else {
      touchStartXRef.current = null;
      touchStartYRef.current = null;
      pullingRef.current = false;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!pullingRef.current || touchStartYRef.current === null || touchStartXRef.current === null || refreshing) return;
    if (window.scrollY > 0) {
      pullingRef.current = false;
      setPullDistance(0);
      return;
    }
    const deltaX = e.touches[0].clientX - touchStartXRef.current;
    const deltaY = e.touches[0].clientY - touchStartYRef.current;
    if (Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > 6) {
      pullingRef.current = false;
      setPullDistance(0);
      return;
    }
    if (deltaY > 6) {
      const damped = Math.min(MAX_PULL, (deltaY - 6) * 0.45);
      setPullDistance(damped);
    } else {
      setPullDistance(0);
    }
  };

  const handleTouchEnd = async () => {
    if (!pullingRef.current) return;
    pullingRef.current = false;
    touchStartXRef.current = null;
    touchStartYRef.current = null;

    if (pullDistance >= PULL_THRESHOLD && !refreshing) {
      const nextKey = refreshKey + 1;
      setRefreshing(true);
      setPullDistance(48);
      lastLoadedRef.current = { year: selectedYear, key: nextKey };
      setRefreshKey(nextKey);
      await Promise.all([
        loadAll(selectedYear, nextKey),
        new Promise((resolve) => setTimeout(resolve, 350)),
      ]);
      setRefreshing(false);
    }
    setPullDistance(0);
  };

  const openQuickNew = (kind: 'expense' | 'income' = 'expense') => {
    setEditTarget(null);
    setEntryInitialTab(kind);
    setEntryOpen(true);
  };

  const openEdit = (target: EntryEditTarget) => {
    setEditTarget(target);
    setEntryOpen(true);
  };

  const indicatorProgress = Math.min(1, pullDistance / PULL_THRESHOLD);

  return (
    <div
      className="min-h-dvh bg-[#F2F2F7] text-[#1C1C1E] pb-28 safe-top"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {/* Pull-to-refresh Indicator (X / Twitter style) */}
      <div
        className="overflow-hidden flex items-center justify-center transition-[height] duration-200 ease-out"
        style={{
          height: `${pullDistance}px`,
          transitionDuration: pullingRef.current ? '0ms' : '200ms',
        }}
        aria-hidden={pullDistance === 0}
      >
        <div
          className="w-8 h-8 rounded-full bg-white shadow-sm ring-1 ring-black/[0.06] flex items-center justify-center text-[#1C1C1E]"
          style={{
            opacity: refreshing ? 1 : indicatorProgress,
            transform: `scale(${refreshing ? 1 : 0.65 + 0.35 * indicatorProgress})`,
          }}
        >
          <RefreshCw
            className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
            style={
              refreshing
                ? undefined
                : { transform: `rotate(${Math.round(indicatorProgress * 220)}deg)` }
            }
          />
        </div>
      </div>

      {/* Main Content Container */}
      <main className="max-w-xl mx-auto px-4 pt-1">
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
            {error}
          </div>
        )}

        {loading && !dashboard ? (
          <div className="py-20 text-center text-sm text-neutral-400">読み込み中...</div>
        ) : dashboard ? (
          <>
            {activeTab === 'dashboard' && (
              <DashboardTab
                data={dashboard}
                selectedYear={selectedYear}
                onChangeYear={setSelectedYear}
                onOpenSettle={(card) => setSettleTarget(card)}
                onGoSalaryTab={(ym?: string) => {
                  if (ym) {
                    setSalaryTarget((prev) => ({ yearMonth: ym, seq: (prev?.seq ?? 0) + 1 }));
                  }
                  setRecurringSubTab('salary');
                  setActiveTab('recurring');
                }}
                onGoSubscriptionsTab={() => {
                  setRecurringSubTab('subscriptions');
                  setActiveTab('recurring');
                }}
                onGoReconcile={() => setActiveTab('settings')}
              />
            )}
            {activeTab === 'history' && (
              <HistoryTab
                today={dashboard.today}
                refreshKey={refreshKey}
                cardSchedules={dashboard.settings.cardSchedules}
                swipeEnabled={!entryOpen && !settleTarget}
                onEdit={openEdit}
                onChanged={triggerRefresh}
              />
            )}
            {activeTab === 'recurring' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 ios-segmented">
                  <button
                    type="button"
                    onClick={() => setRecurringSubTab('salary')}
                    className={`py-2 rounded-[9px] text-xs font-semibold transition ${
                      recurringSubTab === 'salary'
                        ? 'ios-segmented-active'
                        : 'text-[#636366] active:opacity-70'
                    }`}
                  >
                    給料見込
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecurringSubTab('subscriptions')}
                    className={`py-2 rounded-[9px] text-xs font-semibold transition ${
                      recurringSubTab === 'subscriptions'
                        ? 'ios-segmented-active'
                        : 'text-[#636366] active:opacity-70'
                    }`}
                  >
                    定額支払
                  </button>
                </div>

                {recurringSubTab === 'salary' ? (
                  <SalaryTab
                    today={dashboard.today}
                    initialYearMonth={salaryTarget?.yearMonth}
                    targetSeq={salaryTarget?.seq}
                    refreshKey={refreshKey}
                    swipeEnabled={!entryOpen && !settleTarget}
                    onChanged={triggerRefresh}
                  />
                ) : (
                  <SubscriptionsTab
                    today={dashboard.today}
                    defaultExpenseSource={dashboard.settings.defaultExpenseSource}
                    cardSchedules={dashboard.settings.cardSchedules}
                    refreshKey={refreshKey}
                    onChanged={triggerRefresh}
                  />
                )}
              </div>
            )}
            {activeTab === 'settings' && (
              <SettingsTab
                dashboard={dashboard}
                presets={presets}
                refreshKey={refreshKey}
                onChanged={triggerRefresh}
              />
            )}
          </>
        ) : null}
      </main>

      {/* Clean White Bottom Navigation Bar */}
      <nav
        data-no-month-swipe="true"
        className="fixed bottom-0 inset-x-0 z-40 bg-white/85 backdrop-blur-xl border-t border-black/[0.07] safe-bottom transform-gpu"
      >
        <div className="max-w-xl mx-auto px-2 h-15 grid grid-cols-5 items-center">
          <button
            type="button"
            onClick={() => handleSelectTab('dashboard')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 active:opacity-60 transition ${
              activeTab === 'dashboard' ? 'text-[#1C1C1E]' : 'text-[#8E8E93]'
            }`}
          >
            <LayoutDashboard className="w-5 h-5" />
            <span className="text-[10px] font-semibold">余力</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab('history')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 active:opacity-60 transition ${
              activeTab === 'history' ? 'text-[#1C1C1E]' : 'text-[#8E8E93]'
            }`}
          >
            <CalendarDays className="w-5 h-5" />
            <span className="text-[10px] font-semibold">履歴</span>
          </button>

          {/* Center + Button */}
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => openQuickNew('expense')}
              className="w-11 h-11 rounded-full bg-[#1C1C1E] hover:bg-neutral-800 text-white shadow-[0_2px_8px_rgba(0,0,0,0.18)] flex items-center justify-center active:scale-95 transition"
              aria-label="収支を記録"
            >
              <Plus className="w-5 h-5 stroke-[2.4]" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleSelectTab('recurring')}
            className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 active:opacity-60 transition ${
              activeTab === 'recurring' ? 'text-[#1C1C1E]' : 'text-[#8E8E93]'
            }`}
          >
            <div className="relative">
              <Clock className="w-5 h-5" />
              {dashboard && dashboard.unconfirmedOverdueSalaries.length > 0 && (
                <span className="absolute -top-1 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {dashboard.unconfirmedOverdueSalaries.length}
                </span>
              )}
            </div>
            <span className="text-[10px] font-semibold">定額</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab('settings')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 active:opacity-60 transition ${
              activeTab === 'settings' ? 'text-[#1C1C1E]' : 'text-[#8E8E93]'
            }`}
          >
            <SlidersHorizontal className="w-5 h-5" />
            <span className="text-[10px] font-semibold">設定</span>
          </button>
        </div>
      </nav>

      {/* Quick Entry / Edit Bottom Sheet */}
      {dashboard && (
        <QuickEntryModal
          open={entryOpen}
          onClose={() => {
            setEntryOpen(false);
            setEditTarget(null);
          }}
          onSaved={triggerRefresh}
          today={dashboard.today}
          defaultExpenseSource={dashboard.settings.defaultExpenseSource}
          cardSchedules={dashboard.settings.cardSchedules}
          presets={presets}
          unconfirmedPlannedSalaries={dashboard.unconfirmedPlannedSalaries}
          initialTab={entryInitialTab}
          editTarget={editTarget}
        />
      )}

      {/* Card Settlement Modal */}
      {dashboard && (
        <SettleModal
          cardSummary={settleTarget}
          today={dashboard.today}
          onClose={() => setSettleTarget(null)}
          onSettled={triggerRefresh}
        />
      )}
    </div>
  );
};
