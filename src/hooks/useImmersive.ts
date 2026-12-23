import { useCallback, useEffect } from 'react';
import { useVisualizationStore } from '@store/visualizationStore';

/** 多久没有操作就淡出控件（毫秒） */
const IDLE_DELAY = 3500;

// 旧版 Safari 只有带前缀的接口
type FullscreenRoot = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};
type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

const fullscreenElement = () =>
  document.fullscreenElement ??
  (document as FullscreenDocument).webkitFullscreenElement ??
  null;

/**
 * 沉浸模式：收起顶栏和侧栏，能全屏就同时全屏（iPhone 等不支持时只收起界面），
 * 静止几秒后淡出控件，并尽量保持屏幕常亮。只应在一处调用。
 */
export const useImmersive = () => {
  const immersive = useVisualizationStore(state => state.immersive);
  const setImmersive = useVisualizationStore(state => state.setImmersive);
  const setIdle = useVisualizationStore(state => state.setIdle);

  const enter = useCallback(async () => {
    setImmersive(true);
    const root = document.documentElement as FullscreenRoot;
    try {
      if (root.requestFullscreen) await root.requestFullscreen();
      else await root.webkitRequestFullscreen?.();
    } catch {
      // 浏览器拒绝全屏时仍保留沉浸布局
    }
  }, [setImmersive]);

  const exit = useCallback(async () => {
    setImmersive(false);
    if (!fullscreenElement()) return;
    try {
      if (document.exitFullscreen) await document.exitFullscreen();
      else await (document as FullscreenDocument).webkitExitFullscreen?.();
    } catch {
      // 已经不在全屏
    }
  }, [setImmersive]);

  const toggleImmersive = useCallback(() => {
    void (useVisualizationStore.getState().immersive ? exit() : enter());
  }, [enter, exit]);

  // 用浏览器自己的方式（Esc、手势）退出全屏时跟着退出
  useEffect(() => {
    const handleChange = () => {
      if (!fullscreenElement()) setImmersive(false);
    };
    document.addEventListener('fullscreenchange', handleChange);
    document.addEventListener('webkitfullscreenchange', handleChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleChange);
      document.removeEventListener('webkitfullscreenchange', handleChange);
    };
  }, [setImmersive]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) {
        return;
      }
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement
      ) {
        return;
      }
      if (event.code === 'KeyF') {
        event.preventDefault();
        toggleImmersive();
      } else if (
        event.key === 'Escape' &&
        useVisualizationStore.getState().immersive
      ) {
        void exit();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [toggleImmersive, exit]);

  // 静止一会儿后淡出控件，有任何操作立刻恢复
  useEffect(() => {
    if (!immersive) return;

    let timer = 0;
    const wake = () => {
      clearTimeout(timer);
      if (useVisualizationStore.getState().idle) setIdle(false);
      timer = window.setTimeout(() => setIdle(true), IDLE_DELAY);
    };
    const events = ['pointermove', 'pointerdown', 'wheel', 'keydown'] as const;
    events.forEach(name =>
      window.addEventListener(name, wake, { capture: true, passive: true })
    );
    wake();
    return () => {
      clearTimeout(timer);
      events.forEach(name =>
        window.removeEventListener(name, wake, { capture: true })
      );
    };
  }, [immersive, setIdle]);

  // 保持屏幕常亮；切到后台时系统会收回，回来后重新申请
  useEffect(() => {
    if (!immersive || !('wakeLock' in navigator)) return;

    let lock: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const acquire = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (cancelled) void next.release();
        else lock = next;
      } catch {
        // 省电模式等情况下会被拒绝，不影响使用
      }
    };
    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release();
    };
  }, [immersive]);

  return { immersive, toggleImmersive };
};
