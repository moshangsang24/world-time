import { useEffect, useRef, type PointerEvent } from 'react';
import { useTimeStore } from '@store/timeStore';

const TAP_TOLERANCE = 4;
const GLIDE_DURATION = 320;

/**
 * 时间带的拖动：指针固定在正中，拖的是带子，所以向左拖时间前进。
 * 点一下某处则平滑移动到那个时刻。
 */
export const useTapeDrag = (width: number, hours: number) => {
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startOffset: number;
    moved: boolean;
  } | null>(null);
  const glideHandle = useRef<number | null>(null);

  const stopGlide = () => {
    if (glideHandle.current !== null) {
      cancelAnimationFrame(glideHandle.current);
      glideHandle.current = null;
    }
  };
  useEffect(() => stopGlide, []);

  const minutesPerPixel = width > 0 ? (hours * 60) / width : 0;

  const glideTo = (target: number) => {
    const { timeOffset, setTimeOffset } = useTimeStore.getState();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTimeOffset(target);
      return;
    }

    const startedAt = performance.now();
    let expected = timeOffset;
    const step = () => {
      // 途中被滚轮、按钮等改动过就让位
      if (useTimeStore.getState().timeOffset !== expected) {
        glideHandle.current = null;
        return;
      }
      const t = Math.min(1, (performance.now() - startedAt) / GLIDE_DURATION);
      const eased = 1 - (1 - t) ** 3;
      setTimeOffset(Math.round(timeOffset + (target - timeOffset) * eased));
      expected = useTimeStore.getState().timeOffset;
      glideHandle.current = t < 1 ? requestAnimationFrame(step) : null;
    };
    glideHandle.current = requestAnimationFrame(step);
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || drag.current) return;
    stopGlide();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startOffset: useTimeStore.getState().timeOffset,
      moved: false,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    if (!current.moved && Math.abs(dx) < TAP_TOLERANCE) return;
    current.moved = true;
    useTimeStore
      .getState()
      .setTimeOffset(Math.round(current.startOffset - dx * minutesPerPixel));
  };

  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    if (current.moved || event.type === 'pointercancel') return;

    const rect = event.currentTarget.getBoundingClientRect();
    const fromCenter = event.clientX - rect.left - rect.width / 2;
    glideTo(
      Math.round(
        useTimeStore.getState().timeOffset + fromCenter * minutesPerPixel
      )
    );
  };

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: onPointerUp,
  };
};
