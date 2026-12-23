import { useEffect } from 'react';
import type { ChaosLab } from './ChaosLab';

/** 在画面上拖动：拖摆锤、推星星、移磁铁、转视角，由当前实验决定 */
export const useLabGestures = (root: HTMLElement, lab: ChaosLab) => {
  useEffect(() => {
    let active: number | null = null;
    const locate = (event: PointerEvent): [number, number] => {
      const rect = root.getBoundingClientRect();
      return [event.clientX - rect.left, event.clientY - rect.top];
    };
    const overPanel = (event: Event) =>
      Boolean((event.target as Element).closest('[data-panel]'));

    const handleDown = (event: PointerEvent) => {
      if (active !== null || event.button !== 0 || overPanel(event)) return;
      if (!lab.press(...locate(event))) return;
      active = event.pointerId;
      root.setPointerCapture(event.pointerId);
      root.style.cursor = 'grabbing';
    };
    const handleMove = (event: PointerEvent) => {
      if (event.pointerId === active) {
        lab.drag(...locate(event));
      } else if (active === null && event.pointerType === 'mouse') {
        const grabbable = !overPanel(event) && lab.isGrabbable(...locate(event));
        root.style.cursor = grabbable ? 'grab' : '';
      }
    };
    const handleUp = (event: PointerEvent) => {
      if (event.pointerId !== active) return;
      active = null;
      root.style.cursor = '';
      lab.release();
    };

    root.addEventListener('pointerdown', handleDown);
    root.addEventListener('pointermove', handleMove);
    root.addEventListener('pointerup', handleUp);
    root.addEventListener('pointercancel', handleUp);
    return () => {
      root.removeEventListener('pointerdown', handleDown);
      root.removeEventListener('pointermove', handleMove);
      root.removeEventListener('pointerup', handleUp);
      root.removeEventListener('pointercancel', handleUp);
      root.style.cursor = '';
    };
  }, [root, lab]);
};
