import { useEffect } from 'react';
import type { WindowScene } from './WindowScene';

/** 在玻璃上擦、写字。支持几根手指一起 */
export const useWiping = (
  glass: HTMLElement | null,
  scene: WindowScene | null,
  onWipe: () => void
) => {
  useEffect(() => {
    if (!glass || !scene) return;
    const fingers = new Map<number, { x: number; y: number; radius: number }>();

    const positionOf = (event: PointerEvent) => {
      const box = glass.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };
    const handleDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      glass.setPointerCapture(event.pointerId);
      const { x, y } = positionOf(event);
      const size = Math.min(glass.clientWidth, glass.clientHeight * 1.4);
      const radius = Math.max(8, size * 0.0105);
      fingers.set(event.pointerId, { x, y, radius });
      scene.wipe(x, y, x, y, radius);
      onWipe();
    };
    const handleMove = (event: PointerEvent) => {
      const finger = fingers.get(event.pointerId);
      if (!finger) return;
      // 动得快时浏览器会合并事件，展开后笔画才圆滑
      const events = event.getCoalescedEvents?.() ?? [];
      for (const item of events.length > 0 ? events : [event]) {
        const { x, y } = positionOf(item);
        if (Math.hypot(x - finger.x, y - finger.y) < 1.5) continue;
        scene.wipe(finger.x, finger.y, x, y, finger.radius);
        finger.x = x;
        finger.y = y;
      }
    };
    const handleUp = (event: PointerEvent) => {
      const finger = fingers.get(event.pointerId);
      if (!finger) return;
      fingers.delete(event.pointerId);
      scene.endWipe(finger.x, finger.y, finger.radius);
    };

    glass.addEventListener('pointerdown', handleDown);
    glass.addEventListener('pointermove', handleMove);
    glass.addEventListener('pointerup', handleUp);
    glass.addEventListener('pointercancel', handleUp);
    return () => {
      glass.removeEventListener('pointerdown', handleDown);
      glass.removeEventListener('pointermove', handleMove);
      glass.removeEventListener('pointerup', handleUp);
      glass.removeEventListener('pointercancel', handleUp);
    };
  }, [glass, scene, onWipe]);
};
