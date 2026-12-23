import React from 'react';
import { useTimeStore } from '@store/timeStore';

/** 沉浸模式下控件淡出后留在角落的时钟 */
export const ImmersiveClock: React.FC = () => {
  const baseTime = useTimeStore(state => state.baseTime);
  const label = useTimeStore(state => state.baseZone.label);

  return (
    <div
      className="absolute left-6 bottom-5 md:left-10 md:bottom-8 z-10 text-white pointer-events-none
                 [text-shadow:0_1px_12px_rgba(0,0,0,.8)]"
    >
      <div className="text-5xl md:text-7xl font-light tabular-nums leading-none">
        {baseTime.toFormat('HH:mm')}
      </div>
      <div className="mt-2 text-sm md:text-base text-white/80">
        {baseTime.toFormat('M月d日 cccc', { locale: 'zh' })} · {label}
      </div>
    </div>
  );
};
