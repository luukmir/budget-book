import { useSyncExternalStore } from 'react';
import type {
  BalanceAdjustment,
  CardSettlement,
  PlannedSalary,
  Subscription,
} from '../../shared/types';
import { api, type TransactionsResponse } from './api';
import { shiftYearMonth } from './format';

export interface DataCacheSnapshot {
  transactions: Record<string, TransactionsResponse>;
  plannedSalaries: Record<string, PlannedSalary[]>;
  subscriptions: Subscription[] | null;
  settlements: CardSettlement[] | null;
  adjustments: BalanceAdjustment[] | null;
}

let snapshot: DataCacheSnapshot = {
  transactions: {},
  plannedSalaries: {},
  subscriptions: null,
  settlements: null,
  adjustments: null,
};

const listeners = new Set<() => void>();
const txEpoch = new Map<string, number>();
const salaryEpoch = new Map<string, number>();
let subscriptionsEpoch = -1;
let logsEpoch = -1;

const latestSeq = new Map<string, number>();
const inFlight = new Map<string, { epoch: number; promise: Promise<void> }>();

function emit(next: DataCacheSnapshot): void {
  snapshot = next;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): DataCacheSnapshot {
  return snapshot;
}

export function useDataCache(): DataCacheSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot);
}

function nextSeq(key: string): number {
  const seq = (latestSeq.get(key) ?? 0) + 1;
  latestSeq.set(key, seq);
  return seq;
}

export function ensureTransactionsMonth(
  ym: string,
  minEpoch: number,
  force = false
): Promise<void> {
  if (!force && (txEpoch.get(ym) ?? -1) >= minEpoch) {
    return Promise.resolve();
  }
  const key = `tx:${ym}`;
  const existing = inFlight.get(key);
  if (!force && existing && existing.epoch >= minEpoch) {
    return existing.promise;
  }

  const seq = nextSeq(key);
  const promise = api
    .getTransactions('monthly', `${ym}-01`)
    .then((res) => {
      if (latestSeq.get(key) !== seq) return;
      txEpoch.set(ym, Math.max(txEpoch.get(ym) ?? -1, minEpoch));
      emit({
        ...snapshot,
        transactions: { ...snapshot.transactions, [ym]: res },
      });
    })
    .finally(() => {
      if (inFlight.get(key)?.promise === promise) {
        inFlight.delete(key);
      }
    });

  inFlight.set(key, { epoch: minEpoch, promise });
  return promise;
}

export function ensureTransactionsWindow(
  centerYm: string,
  minEpoch: number,
  force = false
): Promise<void> {
  const prevYm = shiftYearMonth(centerYm, -1);
  const nextYm = shiftYearMonth(centerYm, 1);
  return Promise.allSettled([
    ensureTransactionsMonth(centerYm, minEpoch, force),
    ensureTransactionsMonth(prevYm, minEpoch, force),
    ensureTransactionsMonth(nextYm, minEpoch, force),
  ]).then(() => undefined);
}

export function ensurePlannedSalariesMonth(
  ym: string,
  minEpoch: number,
  force = false
): Promise<void> {
  if (!force && (salaryEpoch.get(ym) ?? -1) >= minEpoch) {
    return Promise.resolve();
  }
  const key = `salary:${ym}`;
  const existing = inFlight.get(key);
  if (!force && existing && existing.epoch >= minEpoch) {
    return existing.promise;
  }

  const seq = nextSeq(key);
  const promise = api
    .getPlannedSalaries(ym)
    .then((res) => {
      if (latestSeq.get(key) !== seq) return;
      salaryEpoch.set(ym, Math.max(salaryEpoch.get(ym) ?? -1, minEpoch));
      emit({
        ...snapshot,
        plannedSalaries: { ...snapshot.plannedSalaries, [ym]: res.plannedSalaries },
      });
    })
    .finally(() => {
      if (inFlight.get(key)?.promise === promise) {
        inFlight.delete(key);
      }
    });

  inFlight.set(key, { epoch: minEpoch, promise });
  return promise;
}

export function ensurePlannedSalariesWindow(
  centerYm: string,
  minEpoch: number,
  force = false
): Promise<void> {
  const prevYm = shiftYearMonth(centerYm, -1);
  const nextYm = shiftYearMonth(centerYm, 1);
  return Promise.allSettled([
    ensurePlannedSalariesMonth(centerYm, minEpoch, force),
    ensurePlannedSalariesMonth(prevYm, minEpoch, force),
    ensurePlannedSalariesMonth(nextYm, minEpoch, force),
  ]).then(() => undefined);
}

export function ensureSubscriptions(
  minEpoch: number,
  force = false
): Promise<void> {
  if (!force && subscriptionsEpoch >= minEpoch) {
    return Promise.resolve();
  }
  const key = 'subscriptions';
  const existing = inFlight.get(key);
  if (!force && existing && existing.epoch >= minEpoch) {
    return existing.promise;
  }

  const seq = nextSeq(key);
  const promise = api
    .getSubscriptions()
    .then((res) => {
      if (latestSeq.get(key) !== seq) return;
      subscriptionsEpoch = Math.max(subscriptionsEpoch, minEpoch);
      emit({
        ...snapshot,
        subscriptions: res.subscriptions,
      });
    })
    .finally(() => {
      if (inFlight.get(key)?.promise === promise) {
        inFlight.delete(key);
      }
    });

  inFlight.set(key, { epoch: minEpoch, promise });
  return promise;
}

export function setSubscriptionsCache(
  subs: Subscription[],
  epoch?: number
): void {
  const key = 'subscriptions';
  nextSeq(key);
  if (epoch !== undefined) {
    subscriptionsEpoch = Math.max(subscriptionsEpoch, epoch);
  }
  emit({
    ...snapshot,
    subscriptions: subs,
  });
}

export function ensureSettingsLogs(
  minEpoch: number,
  force = false
): Promise<void> {
  if (!force && logsEpoch >= minEpoch) {
    return Promise.resolve();
  }
  const key = 'settingsLogs';
  const existing = inFlight.get(key);
  if (!force && existing && existing.epoch >= minEpoch) {
    return existing.promise;
  }

  const seq = nextSeq(key);
  const promise = Promise.all([api.getSettlements(), api.getAdjustments()])
    .then(([sRes, aRes]) => {
      if (latestSeq.get(key) !== seq) return;
      logsEpoch = Math.max(logsEpoch, minEpoch);
      emit({
        ...snapshot,
        settlements: sRes.settlements,
        adjustments: aRes.adjustments,
      });
    })
    .finally(() => {
      if (inFlight.get(key)?.promise === promise) {
        inFlight.delete(key);
      }
    });

  inFlight.set(key, { epoch: minEpoch, promise });
  return promise;
}

export function prefetchAllTabs(
  currentYm: string,
  minEpoch: number
): Promise<void> {
  return Promise.allSettled([
    ensureTransactionsWindow(currentYm, minEpoch),
    ensurePlannedSalariesWindow(currentYm, minEpoch),
    ensureSubscriptions(minEpoch),
    ensureSettingsLogs(minEpoch),
  ]).then(() => undefined);
}
