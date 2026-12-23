import { useEffect, type RefObject } from 'react';
import type { GlobeScene } from './GlobeScene';

interface GlobeGestureOptions {
  containerRef: RefObject<HTMLElement>;
  sceneRef: RefObject<GlobeScene | null>;
  /** 点在城市上返回其 id，点在空白处返回 null */
  onTap: (cityId: string | null) => void;
  enabled: boolean;
}

/** 移动超过这么多像素算拖动，不算点击 */
const TAP_TOLERANCE = 6;
const HIT_RADIUS = 18;
const DOUBLE_TAP_INTERVAL = 320;

/**
 * 拖动旋转、双指捏合、Ctrl + 滚轮缩放、点击选城市、双击空白回正。
 * 不带 Ctrl 的滚轮用来调时间，由 useScrollControl 处理。
 */
export const useGlobeGestures = ({
  containerRef,
  sceneRef,
  onTap,
  enabled,
}: GlobeGestureOptions) => {
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !enabled) return;

    const pointers = new Map<number, { x: number; y: number }>();
    let travelled = 0;
    let pinched = false;
    let velocity = { x: 0, y: 0 };
    let lastMoveAt = 0;
    let lastBlankTapAt = 0;
    let pressedCity: string | null = null;

    const pinchDistance = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target as HTMLElement;
      if (target.closest('[data-globe-control]')) return;

      if (pointers.size === 0) {
        travelled = 0;
        pinched = false;
        velocity = { x: 0, y: 0 };
        pressedCity =
          target.closest<HTMLElement>('[data-city-id]')?.dataset.cityId ?? null;
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size > 1) pinched = true;
      container.setPointerCapture(event.pointerId);
      sceneRef.current?.settle();
    };

    const handlePointerMove = (event: PointerEvent) => {
      const previous = pointers.get(event.pointerId);
      if (!previous) return;

      const dx = event.clientX - previous.x;
      const dy = event.clientY - previous.y;

      if (pointers.size >= 2) {
        const before = pinchDistance();
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const after = pinchDistance();
        if (before > 0 && after > 0) sceneRef.current?.zoomBy(before / after);
        return;
      }

      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      travelled += Math.hypot(dx, dy);
      if (travelled < TAP_TOLERANCE || pinched) return;

      sceneRef.current?.dragBy(dx, dy);
      const now = performance.now();
      const elapsed = Math.max(1, now - lastMoveAt);
      velocity = { x: dx / elapsed, y: dy / elapsed };
      lastMoveAt = now;
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (!pointers.delete(event.pointerId) || pointers.size > 0) return;
      if (pinched || event.type === 'pointercancel') return;

      const now = performance.now();
      if (travelled >= TAP_TOLERANCE) {
        // 松手前停顿过就不再滑行
        if (now - lastMoveAt < 60) {
          sceneRef.current?.release(velocity.x, velocity.y);
        }
        return;
      }

      const rect = container.getBoundingClientRect();
      const cityId =
        pressedCity ??
        sceneRef.current?.markerAt(
          event.clientX - rect.left,
          event.clientY - rect.top,
          HIT_RADIUS
        ) ??
        null;

      if (cityId === null) {
        if (now - lastBlankTapAt < DOUBLE_TAP_INTERVAL) {
          sceneRef.current?.flyHome();
          lastBlankTapAt = 0;
          return;
        }
        lastBlankTapAt = now;
      }
      onTap(cityId);
    };

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      // 鼠标滚轮一格 deltaY 约 100，触控板捏合每次只有几
      const delta = Math.max(-40, Math.min(40, event.deltaY));
      sceneRef.current?.zoomBy(Math.exp(delta * 0.006));
    };

    container.addEventListener('pointerdown', handlePointerDown);
    container.addEventListener('pointermove', handlePointerMove);
    container.addEventListener('pointerup', handlePointerUp);
    container.addEventListener('pointercancel', handlePointerUp);
    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      container.removeEventListener('pointerdown', handlePointerDown);
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerup', handlePointerUp);
      container.removeEventListener('pointercancel', handlePointerUp);
      container.removeEventListener('wheel', handleWheel);
    };
  }, [containerRef, sceneRef, onTap, enabled]);
};
