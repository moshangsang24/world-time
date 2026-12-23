import { useMemo } from 'react';
import { useTimeStore } from '@store/timeStore';
import { MoonCalculator } from '@utils/moonCalculations';

/** 当前展示时刻的月球位置和月相 */
export const useMoon = () => {
  const baseTime = useTimeStore(state => state.baseTime);
  return useMemo(
    () => ({
      moonPosition: MoonCalculator.calculateMoonPosition(baseTime),
      moonPhase: MoonCalculator.calculatePhase(baseTime),
    }),
    [baseTime]
  );
};
