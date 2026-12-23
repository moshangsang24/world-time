import { useCallback, useEffect, useRef, useState } from 'react';

type View = '2d' | '3d';

const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * 2D 地图与 3D 地球的挂载时机。
 *
 * 2D → 3D：地图留在画面上，等地球加载好、画出重合的第一帧后隐藏地图，卷完再卸载。
 * 3D → 2D：在地球下面先挂上（隐藏的）地图，摊平后卸载地球、露出地图。
 * 途中反悔时两者都还在，只需改变变形方向。
 */
export const useViewTransition = (view: View, failed: boolean) => {
  const [state, setState] = useState(() => ({
    mapMounted: view === '2d',
    globeMounted: view === '3d',
    /** 地球已画出，盖住了地图 */
    globeVisible: view === '3d',
    startFlat: false,
  }));

  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    setState(current => {
      if (view === '3d') {
        if (current.globeMounted) return current;
        const animate = !prefersReducedMotion();
        return {
          mapMounted: animate,
          globeMounted: true,
          globeVisible: !animate,
          startFlat: animate,
        };
      }

      const animate =
        current.globeVisible && !failed && !prefersReducedMotion();
      return animate
        ? { ...current, mapMounted: true }
        : {
            mapMounted: true,
            globeMounted: false,
            globeVisible: false,
            startFlat: false,
          };
    });
  }, [view, failed]);

  const handleShown = useCallback(
    () => setState(current => ({ ...current, globeVisible: true })),
    []
  );

  const handleMorphEnd = useCallback((shape: 'map' | 'globe') => {
    // 结束的瞬间用户可能刚好又点了切换，以当前目标为准
    if ((shape === 'globe') !== (viewRef.current === '3d')) return;
    setState(current =>
      shape === 'globe'
        ? { ...current, mapMounted: false }
        : {
            mapMounted: true,
            globeMounted: false,
            globeVisible: false,
            startFlat: false,
          }
    );
  }, []);

  return {
    ...state,
    /** 已经要切到 3D，但地球还没准备好 */
    pending: view === '3d' && state.startFlat && !state.globeVisible,
    handleShown,
    handleMorphEnd,
  };
};
