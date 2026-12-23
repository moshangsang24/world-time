import React, { useMemo } from 'react';
import { useMoon } from '@hooks/useMoon';
import { useTimeStore } from '@store/timeStore';
import { useVisualizationStore } from '@store/visualizationStore';
import { MoonCalculator } from '@utils/moonCalculations';

/** 朔望月的平均长度（天） */
const SYNODIC_MONTH = 29.53;

/** "看月亮"视角的说明：月相、月龄、距离和接下来的新月满月 */
export const MoonInfo: React.FC = () => {
  const baseTime = useTimeStore(state => state.baseTime);
  const immersive = useVisualizationStore(state => state.immersive);
  const idle = useVisualizationStore(state => state.idle);
  const { moonPosition, moonPhase } = useMoon();

  // 按小时更新就够，不必每秒查找
  const hour = baseTime.startOf('hour').toMillis();
  const upcoming = useMemo(
    () => MoonCalculator.findPhases(baseTime, 31).slice(0, 2),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hour, baseTime.zoneName]
  );

  return (
    <div
      className={`absolute left-3 z-10 rounded-lg bg-slate-900/75 px-3 py-2.5 text-xs text-slate-300
                  pointer-events-none transition-opacity duration-300 ${
                    immersive ? 'top-1/2 -translate-y-1/2' : 'bottom-3'
                  } ${idle ? 'opacity-0' : ''}`}
    >
      <div className="text-sm font-semibold text-white">
        {moonPhase.name}
        <span className="ml-2 font-normal text-slate-300 tabular-nums">
          亮面 {(moonPhase.fraction * 100).toFixed(1)}%
        </span>
      </div>
      <div className="mt-1 tabular-nums">
        月龄约 {((moonPhase.elongation / 360) * SYNODIC_MONTH).toFixed(1)} 天 ·
        距离 {(moonPosition.distanceKm / 10000).toFixed(1)} 万公里
      </div>
      {upcoming.map(({ id, label, time }, index) => (
        <div
          key={id}
          // 窄屏只留最近的一次，少挡一点月亮
          className={`tabular-nums ${index > 0 ? 'hidden md:block' : ''}`}
        >
          下次{label} {time.toFormat('M月d日 HH:mm')}
        </div>
      ))}
      <div className="hidden md:block short:hidden mt-1 text-slate-500">
        正面是从地球看到的样子，北在上
      </div>
    </div>
  );
};
