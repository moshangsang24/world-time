import { create } from 'zustand';

/** earth：地球不动、太阳绕着走；space：太阳固定、地球绕倾斜的地轴自转 */
export type GlobeMode = 'earth' | 'space';

interface VisualizationStore {
  /** 当前选中的城市，地图、地球和侧栏共用 */
  selectedCity: string | null;
  globeMode: GlobeMode;

  setSelectedCity: (cityId: string | null) => void;
  setGlobeMode: (mode: GlobeMode) => void;
}

export const useVisualizationStore = create<VisualizationStore>()(set => ({
  selectedCity: null,
  globeMode: 'earth',

  setSelectedCity: cityId => set({ selectedCity: cityId }),
  setGlobeMode: mode => set({ globeMode: mode }),
}));
