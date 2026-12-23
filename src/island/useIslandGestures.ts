import { useEffect } from 'react';
import type { IslandController } from './IslandController';

interface Pointer {
  x: number;
  y: number;
}

/** 手指按下后稍等再下笔，免得双指缩放时先捏出一个包 */
const TOUCH_DELAY = 90;
const TOUCH_SLOP = 6;

/**
 * 单指 / 左键：用当前工具（“看看”时转视角，没点在模型上也转视角）；
 * 右键拖动、双指：转视角；滚轮、捏合：缩放。
 */
export const useIslandGestures = (
  element: HTMLElement | null,
  controller: IslandController | null
) => {
  useEffect(() => {
    if (!element || !controller) return;
    const pointers = new Map<number, Pointer>();
    let action: 'none' | 'waiting' | 'stroke' | 'rotate' | 'pinch' = 'none';
    let pressed: Pointer = { x: 0, y: 0 };
    let timer = 0;

    const locate = (event: PointerEvent): Pointer => {
      const rect = element.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      };
    };
    const start = () => {
      clearTimeout(timer);
      action = controller.beginStroke(pressed.x, pressed.y)
        ? 'stroke'
        : 'rotate';
    };

    const handleDown = (event: PointerEvent) => {
      // 面板上的按钮和滑块自己处理
      if ((event.target as Element).closest('[data-panel]')) return;
      const position = locate(event);
      element.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, position);
      if (pointers.size === 2) {
        clearTimeout(timer);
        controller.endStroke();
        action = 'pinch';
        return;
      }
      if (pointers.size > 2) return;
      pressed = position;
      if (event.button !== 0 || controller.getState().tool === 'look') {
        action = 'rotate';
      } else if (event.pointerType === 'touch') {
        action = 'waiting';
        timer = window.setTimeout(start, TOUCH_DELAY);
      } else {
        start();
      }
    };

    const handleMove = (event: PointerEvent) => {
      const position = locate(event);
      const previous = pointers.get(event.pointerId);
      if (!previous) {
        if (event.pointerType === 'mouse') {
          const overPanel = (event.target as Element).closest('[data-panel]');
          controller.hover(overPanel ? null : position);
        }
        return;
      }
      if (action === 'pinch' && pointers.size === 2) {
        const before = spread();
        pointers.set(event.pointerId, position);
        const after = spread();
        controller.zoomBy(before.distance / after.distance);
        controller.rotateBy(after.x - before.x, after.y - before.y);
        return;
      }
      pointers.set(event.pointerId, position);
      if (
        action === 'waiting' &&
        Math.hypot(position.x - pressed.x, position.y - pressed.y) > TOUCH_SLOP
      ) {
        start();
      }
      if (action === 'stroke') controller.moveStroke(position.x, position.y);
      else if (action === 'rotate') {
        controller.rotateBy(position.x - previous.x, position.y - previous.y);
      }
    };

    const handleUp = (event: PointerEvent) => {
      if (!pointers.delete(event.pointerId)) return;
      // 很快点一下也算一笔
      if (action === 'waiting' && event.type === 'pointerup') start();
      if (action === 'stroke') controller.endStroke();
      clearTimeout(timer);
      // 双指松开一指后，剩下那指不再操作，免得误画
      action = 'none';
    };
    const handleLeave = () => controller.hover(null);
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const pixels = event.deltaMode === 1 ? event.deltaY * 30 : event.deltaY;
      controller.zoomBy(Math.exp(Math.max(-200, Math.min(200, pixels)) * 0.0015));
    };
    const preventMenu = (event: Event) => event.preventDefault();

    element.addEventListener('pointerdown', handleDown);
    element.addEventListener('pointermove', handleMove);
    element.addEventListener('pointerup', handleUp);
    element.addEventListener('pointercancel', handleUp);
    element.addEventListener('pointerleave', handleLeave);
    element.addEventListener('wheel', handleWheel, { passive: false });
    element.addEventListener('contextmenu', preventMenu);
    return () => {
      clearTimeout(timer);
      element.removeEventListener('pointerdown', handleDown);
      element.removeEventListener('pointermove', handleMove);
      element.removeEventListener('pointerup', handleUp);
      element.removeEventListener('pointercancel', handleUp);
      element.removeEventListener('pointerleave', handleLeave);
      element.removeEventListener('wheel', handleWheel);
      element.removeEventListener('contextmenu', preventMenu);
    };
  }, [element, controller]);
};
