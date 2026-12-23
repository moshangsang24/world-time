import React from 'react';
import { MoonPhaseIcon } from '@components/common/MoonPhaseIcon';
import { useMoon } from '@hooks/useMoon';
import { useSettingsStore } from '@store/settingsStore';
import { useTimeStore } from '@store/timeStore';

/** 沉浸模式下控件淡出后留在角落的时钟 */
export const ImmersiveClock: React.FC = () => {
  const baseTime = useTimeStore(state => state.baseTime);
  const showMoon = useSettingsStore(state => state.showMoon);
  const { moonPhase } = useMoon();
  const label = useTimeStore(state => state.baseZone.label);

  return (
    <div
      className="absolute left-6 bottom-5 md:left-10 md:bottom-8 z-10 text-white pointer-events-none
                 [text-shadow:0_1px_12px_rgba(0,0,0,.8)]"
    >
      <div className="flex items-center gap-4 text-5xl md:text-7xl font-light tabular-nums leading-none">
        {baseTime.toFormat('HH:mm')}
        {showMoon && (
          <MoonPhaseIcon
            elongation={moonPhase.elongation}
            className="w-7 h-7 md:w-10 md:h-10"
          />
        )}
      </div>
      <div className="mt-2 text-sm md:text-base text-white/80">
        {baseTime.toFormat('M月d日 cccc', { locale: 'zh' })} · {label}
        {showMoon && ` · ${moonPhase.name}`}
      </div>
    </div>
  );
};
