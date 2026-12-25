import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { shiftYearMonth } from '../lib/format';
import { isScrollLocked } from '../lib/useScrollLock';

interface MonthSwipeDeckProps {
  yearMonth: string;
  enabled?: boolean;
  onChangeYearMonth: (nextYm: string) => void;
  renderMonth: (ym: string, isCurrent: boolean) => React.ReactNode;
}

interface DragState {
  startX: number;
  startY: number;
  startTime: number;
  axis: 'x' | 'y' | null;
  lastDx: number;
  width: number;
}

const SWIPE_ANIM_MS = 260;

function isSwipeBlockedTarget(target: EventTarget | null): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el) {
    if (el.dataset.noMonthSwipe === 'true') {
      return true;
    }
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'NAV') {
      return true;
    }
    if (el.getAttribute('role') === 'dialog') {
      return true;
    }
    const style = window.getComputedStyle(el);
    if (
      (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
      el.scrollWidth > el.clientWidth + 2
    ) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

export const MonthSwipeDeck: React.FC<MonthSwipeDeckProps> = ({
  yearMonth,
  enabled = true,
  onChangeYearMonth,
  renderMonth,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const timerRef = useRef<number | null>(null);

  const [dragX, setDragX] = useState(0);
  const [swiping, setSwiping] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [sidePaneOffsetY, setSidePaneOffsetY] = useState(0);
  const pendingResetScrollRef = useRef(false);
  const isSwiping = swiping || transitioning;

  const yearMonthRef = useRef(yearMonth);
  const enabledRef = useRef(enabled);
  const transitioningRef = useRef(transitioning);
  const onChangeRef = useRef(onChangeYearMonth);

  yearMonthRef.current = yearMonth;
  enabledRef.current = enabled;
  transitioningRef.current = transitioning;
  onChangeRef.current = onChangeYearMonth;

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    if (!enabled) {
      dragRef.current = null;
      if (!transitioningRef.current) {
        setDragX(0);
        setSwiping(false);
        setSidePaneOffsetY(0);
      }
    }
  }, [enabled]);

  useLayoutEffect(() => {
    if (pendingResetScrollRef.current) {
      pendingResetScrollRef.current = false;
      window.scrollTo(0, 0);
    }
  }, [yearMonth]);

  useEffect(() => {
    const handleTouchStart = (e: TouchEvent) => {
      if (!enabledRef.current || transitioningRef.current || isScrollLocked() || e.touches.length !== 1) {
        dragRef.current = null;
        return;
      }
      const touch = e.touches[0];
      // Preserve iOS edge back/forward gestures
      if (touch.clientX < 24 || touch.clientX > window.innerWidth - 24) {
        dragRef.current = null;
        return;
      }
      if (isSwipeBlockedTarget(e.target)) {
        dragRef.current = null;
        return;
      }
      const width = viewportRef.current?.getBoundingClientRect().width || window.innerWidth;
      dragRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        axis: null,
        lastDx: 0,
        width,
      };
    };

    const handleTouchMove = (e: TouchEvent) => {
      const st = dragRef.current;
      if (!st || !enabledRef.current || transitioningRef.current || e.touches.length !== 1) return;

      const touch = e.touches[0];
      const dx = touch.clientX - st.startX;
      const dy = touch.clientY - st.startY;

      if (st.axis === null) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.15) {
          st.axis = 'x';
          setSwiping(true);
          setSidePaneOffsetY(Math.max(0, Math.round(window.scrollY)));
        } else {
          st.axis = 'y';
          return;
        }
      }

      if (st.axis !== 'x') return;

      if (e.cancelable) {
        e.preventDefault();
      }
      const clamped = Math.max(-st.width, Math.min(st.width, dx));
      st.lastDx = clamped;
      setDragX(clamped);
    };

    const finishDrag = () => {
      const st = dragRef.current;
      dragRef.current = null;
      if (!st || st.axis !== 'x') return;

      const dx = st.lastDx;
      const dt = Math.max(1, Date.now() - st.startTime);
      const velocity = Math.abs(dx) / dt;
      const shouldCommit =
        Math.abs(dx) > st.width * 0.22 || (Math.abs(dx) > 36 && velocity > 0.35);

      clearTimer();
      setTransitioning(true);

      if (shouldCommit) {
        const dir: -1 | 1 = dx < 0 ? 1 : -1;
        const targetYm = shiftYearMonth(yearMonthRef.current, dir);
        setDragX(dir === 1 ? -st.width : st.width);
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          pendingResetScrollRef.current = true;
          setTransitioning(false);
          setSwiping(false);
          setDragX(0);
          setSidePaneOffsetY(0);
          onChangeRef.current(targetYm);
        }, SWIPE_ANIM_MS);
      } else {
        setDragX(0);
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          setTransitioning(false);
          setSwiping(false);
          setSidePaneOffsetY(0);
        }, 240);
      }
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('touchend', finishDrag, { passive: true });
    window.addEventListener('touchcancel', finishDrag, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', finishDrag);
      window.removeEventListener('touchcancel', finishDrag);
      clearTimer();
      dragRef.current = null;
    };
  }, []);

  const prevYm = shiftYearMonth(yearMonth, -1);
  const nextYm = shiftYearMonth(yearMonth, 1);

  return (
    <div
      ref={viewportRef}
      className="-mx-4 overflow-x-clip"
      style={{ touchAction: 'pan-y' }}
    >
      <div
        className="relative w-full will-change-transform"
        style={{
          transform: `translate3d(${dragX}px, 0, 0)`,
          transition: transitioning
            ? `transform ${SWIPE_ANIM_MS}ms cubic-bezier(0.32, 0.72, 0, 1)`
            : 'none',
        }}
      >
        {/* Previous Month Pane */}
        <div
          aria-hidden="true"
          className={`absolute right-full w-full px-4 pointer-events-none select-none overflow-hidden ${
            isSwiping ? 'max-h-dvh' : 'h-0'
          }`}
          style={{ top: isSwiping ? `${sidePaneOffsetY}px` : '0px' }}
        >
          {renderMonth(prevYm, false)}
        </div>

        {/* Current Month Pane (defines deck height) */}
        <div className="w-full px-4">{renderMonth(yearMonth, true)}</div>

        {/* Next Month Pane */}
        <div
          aria-hidden="true"
          className={`absolute left-full w-full px-4 pointer-events-none select-none overflow-hidden ${
            isSwiping ? 'max-h-dvh' : 'h-0'
          }`}
          style={{ top: isSwiping ? `${sidePaneOffsetY}px` : '0px' }}
        >
          {renderMonth(nextYm, false)}
        </div>
      </div>
    </div>
  );
};
