import React from 'react';
import { moonLitPath } from '@utils/moonCalculations';

interface MoonPhaseIconProps {
  /** 0 新月，90 上弦，180 满月，270 下弦 */
  elongation: number;
  className?: string;
}

/** 从地球（北半球）看到的月相 */
export const MoonPhaseIcon: React.FC<MoonPhaseIconProps> = ({
  elongation,
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 20 20" aria-hidden className={`flex-shrink-0 ${className}`}>
    <circle cx={10} cy={10} r={9} fill="#2b3548" stroke="#94a3b8" strokeWidth={0.8} />
    <path d={moonLitPath(10, 10, 8.6, elongation)} fill="#f1f5f9" />
  </svg>
);
