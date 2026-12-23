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

  setSelectedCity: (cityId: string | null) => void;
  setGlobeMode: (mode: GlobeMode) => void;
  setImmersive: (immersive: boolean) => void;
  setIdle: (idle: boolean) => void;
}

export const useVisualizationStore = create<VisualizationStore>()(set => ({
  selectedCity: null,
  globeMode: 'earth',
  immersive: false,
  idle: false,

  setSelectedCity: cityId => set({ selectedCity: cityId }),
  setGlobeMode: mode => set({ globeMode: mode }),
  setImmersive: immersive => set({ immersive, idle: false }),
  setIdle: idle => set({ idle }),
}));
