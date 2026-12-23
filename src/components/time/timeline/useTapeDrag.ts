import { useEffect, useRef, type PointerEvent } from 'react';
import { useTimeStore } from '@store/timeStore';

const TAP_TOLERANCE = 4;
const GLIDE_DURATION = 320;

// 时间带的位置都换算成分钟。day 用相对锚点的偏移（受 ±24 小时限制），
// month 用绝对时刻（受前后半年限制）。
const TAPE_POSITION = {
  day: {
    read: () => useTimeStore.getState().timeOffset,
    write: (minutes: number) =>
      useTimeStore.getState().setTimeOffset(Math.round(minutes)),
  },
  month: {
    read: () => useTimeStore.getState().baseTime.toMillis() / 60_000,
    write: (minutes: number) =>
      useTimeStore.getState().moveToTime(minutes * 60_000),
  },
};

/**
 * 时间带的拖动：指针固定在正中，拖的是带子，所以向左拖时间前进。
 * 点一下某处则平滑移动到那个时刻。
 */
export const useTapeDrag = (
  width: number,
  hours: number,
  scale: 'day' | 'month' = 'day'
) => {
  const position = TAPE_POSITION[scale];
  const drag = useRef<{
    pointerId: number;
    startX: number;
    start: number;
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
    // 先停住实时走动，否则会被当成"途中被改动过"
    position.write(position.read());
    const start = position.read();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      position.write(target);
      return;
    }

    const startedAt = performance.now();
    let expected = start;
    const step = () => {
      // 途中被滚轮、按钮等改动过就让位
      if (position.read() !== expected) {
        glideHandle.current = null;
        return;
      }
      const t = Math.min(1, (performance.now() - startedAt) / GLIDE_DURATION);
      const eased = 1 - (1 - t) ** 3;
      position.write(start + (target - start) * eased);
      expected = position.read();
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
      start: position.read(),
      moved: false,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    if (!current.moved && Math.abs(dx) < TAP_TOLERANCE) return;
    current.moved = true;
    position.write(current.start - dx * minutesPerPixel);
  };

  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    if (current.moved || event.type === 'pointercancel') return;

    const rect = event.currentTarget.getBoundingClientRect();
    const fromCenter = event.clientX - rect.left - rect.width / 2;
    glideTo(position.read() + fromCenter * minutesPerPixel);
  };

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: onPointerUp,
  };
};
