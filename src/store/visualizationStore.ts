import { create } from 'zustand';

/**
 * earth：地球不动、太阳绕着走；space：太阳固定、地球绕倾斜的地轴自转；
 * moon：绕着月球看月球；from-moon：从月球看地球
 */
export type GlobeMode = 'earth' | 'space' | 'moon' | 'from-moon';

interface VisualizationStore {
  /** 当前选中的城市，地图、地球和侧栏共用 */
  selectedCity: string | null;
  globeMode: GlobeMode;

  /** 沉浸模式：只留地球 / 地图和时间条，能全屏时同时全屏 */
  immersive: boolean;
  /** 沉浸模式下几秒没有操作，控件已淡出 */
  idle: boolean;
  /** 从设置面板直接进锁屏，不用再等 */
  lockRequested: boolean;
  /** 锁屏动画正在放 */
  ambient: boolean;

  setSelectedCity: (cityId: string | null) => void;
  setGlobeMode: (mode: GlobeMode) => void;
  setImmersive: (immersive: boolean) => void;
  setIdle: (idle: boolean) => void;
  /** 进入全屏并马上开始放锁屏动画 */
  requestLock: () => void;
  setAmbient: (ambient: boolean) => void;
}

export const useVisualizationStore = create<VisualizationStore>()(set => ({
  selectedCity: null,
  globeMode: 'earth',
  immersive: false,
  idle: false,
  lockRequested: false,
  ambient: false,

  setSelectedCity: cityId => set({ selectedCity: cityId }),
  setGlobeMode: mode => set({ globeMode: mode }),
  setImmersive: immersive =>
    set({ immersive, idle: false, lockRequested: false }),
  setIdle: idle =>
    set(idle ? { idle } : { idle, lockRequested: false }),
  requestLock: () =>
    set({ immersive: true, idle: true, lockRequested: true }),
  setAmbient: ambient => set({ ambient }),
}));
