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
  const touchStartYRef = useRef<number | null>(null);
  const pullingRef = useRef(false);

  // Modals
  const [entryOpen, setEntryOpen] = useState(false);
  const [entryInitialTab, setEntryInitialTab] = useState<'expense' | 'income'>('expense');
  const [editTarget, setEditTarget] = useState<EntryEditTarget>(null);
  const [settleTarget, setSettleTarget] = useState<CardHoldSummary | null>(null);

  const loadAll = useCallback(async (year: number) => {
    try {
      const [dash, presetRes] = await Promise.all([api.getDashboard(year), api.getPresets()]);
      setDashboard(dash);
      setPresets(presetRes.presets);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'サーバーに接続できません');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll(selectedYear);
  }, [selectedYear, refreshKey, loadAll]);

  const triggerRefresh = () => setRefreshKey((k) => k + 1);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (entryOpen || settleTarget || refreshing) return;
    if (window.scrollY <= 0 && e.touches.length === 1) {
      touchStartYRef.current = e.touches[0].clientY;
      pullingRef.current = true;
    } else {
      touchStartYRef.current = null;
      pullingRef.current = false;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!pullingRef.current || touchStartYRef.current === null || refreshing) return;
    if (window.scrollY > 0) {
      pullingRef.current = false;
      setPullDistance(0);
      return;
    }
    const deltaY = e.touches[0].clientY - touchStartYRef.current;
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
    touchStartYRef.current = null;

    if (pullDistance >= PULL_THRESHOLD && !refreshing) {
      setRefreshing(true);
      setPullDistance(48);
      setRefreshKey((k) => k + 1);
      await Promise.all([
        loadAll(selectedYear),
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
      className="min-h-dvh bg-[#f6f7f9] text-neutral-900 pb-28 safe-top"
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
          className="w-8 h-8 rounded-full bg-white border border-neutral-200 shadow-xs flex items-center justify-center text-neutral-700"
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
                onEdit={openEdit}
                onChanged={triggerRefresh}
              />
            )}
            {activeTab === 'recurring' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 bg-neutral-200/70 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setRecurringSubTab('salary')}
                    className={`py-2 rounded-lg text-xs font-semibold transition ${
                      recurringSubTab === 'salary'
                        ? 'bg-white text-neutral-900 shadow-xs'
                        : 'text-neutral-600 hover:text-neutral-900'
                    }`}
                  >
                    給料見込
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecurringSubTab('subscriptions')}
                    className={`py-2 rounded-lg text-xs font-semibold transition ${
                      recurringSubTab === 'subscriptions'
                        ? 'bg-white text-neutral-900 shadow-xs'
                        : 'text-neutral-600 hover:text-neutral-900'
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
                    onChanged={triggerRefresh}
                  />
                ) : (
                  <SubscriptionsTab
                    today={dashboard.today}
                    defaultExpenseSource={dashboard.settings.defaultExpenseSource}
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
                onChanged={triggerRefresh}
              />
            )}
          </>
        ) : null}
      </main>

      {/* Clean White Bottom Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-neutral-200 safe-bottom transform-gpu">
        <div className="max-w-xl mx-auto px-2 h-15 grid grid-cols-5 items-center">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 transition ${
              activeTab === 'dashboard' ? 'text-neutral-900' : 'text-neutral-400 hover:text-neutral-700'
            }`}
          >
            <LayoutDashboard className="w-5 h-5" />
            <span className="text-[10px] font-semibold">余力</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 transition ${
              activeTab === 'history' ? 'text-neutral-900' : 'text-neutral-400 hover:text-neutral-700'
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
              className="w-12 h-12 rounded-full bg-neutral-900 hover:bg-neutral-800 text-white shadow-sm flex items-center justify-center active:scale-95 transition"
              aria-label="収支を記録"
            >
              <Plus className="w-6 h-6 stroke-[2.4]" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('recurring')}
            className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 transition ${
              activeTab === 'recurring' ? 'text-neutral-900' : 'text-neutral-400 hover:text-neutral-700'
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
            onClick={() => setActiveTab('settings')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 transition ${
              activeTab === 'settings' ? 'text-neutral-900' : 'text-neutral-400 hover:text-neutral-700'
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
