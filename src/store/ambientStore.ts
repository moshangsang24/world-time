import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_PRESET,
  PRESETS,
  presetConfig,
  sanitizeConfig,
  type AmbientConfig,
  type PresetId,
} from '@components/ambient/config';

interface AmbientStore {
  /** 全屏静止一会儿后是否放锁屏动画 */
  enabled: boolean;
  style: PresetId | 'custom';
  /** 用户改过的配置，"我的风格" */
  custom: AmbientConfig | null;

  setEnabled: (enabled: boolean) => void;
  setStyle: (style: PresetId | 'custom') => void;
  /** 在当前风格的基础上改几项，结果存成"我的风格" */
  update: (changes: Partial<AmbientConfig>) => void;
  reset: () => void;
}

const initial = {
  enabled: true,
  style: DEFAULT_PRESET as PresetId | 'custom',
  custom: null as AmbientConfig | null,
};

export const activeConfig = ({
  style,
  custom,
}: Pick<AmbientStore, 'style' | 'custom'>): AmbientConfig =>
  style === 'custom'
    ? custom ?? presetConfig(DEFAULT_PRESET)
    : presetConfig(style);

export const useAmbientStore = create<AmbientStore>()(
  persist(
    set => ({
      ...initial,
      setEnabled: enabled => set({ enabled }),
      setStyle: style => set({ style }),
      update: changes =>
        set(state => ({
          style: 'custom',
          custom: sanitizeConfig({ ...activeConfig(state), ...changes }),
        })),
      reset: () => set(initial),
    }),
    {
      name: 'world-time-ambient',
      version: 1,
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<AmbientStore>;
        const custom = saved.custom ? sanitizeConfig(saved.custom) : null;
        const known = PRESETS.some(preset => preset.id === saved.style);
        return {
          ...current,
          enabled: saved.enabled !== false,
          custom,
          style:
            known || (saved.style === 'custom' && custom)
              ? saved.style!
              : current.style,
        };
      },
    }
  )
);
