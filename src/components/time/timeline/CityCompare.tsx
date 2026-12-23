import React, { useMemo, useRef } from 'react';
import { useElementWidth } from '@hooks/useElementWidth';
import type { CityTimeData } from '@/types/time';
import { SkyStrip } from './SkyStrip';
import { hourTicks, sampleAltitudes, visibleHours } from './timelineMath';
import { useTapeDrag } from './useTapeDrag';

const SAMPLES = 181;

interface CityRowProps {
  city: CityTimeData;
  isBase: boolean;
  width: number;
  hours: number;
}

const CityRow: React.FC<CityRowProps> = ({ city, isBase, width, hours }) => {
  const { currentTime, latitude, longitude } = city;
  const altitudes = useMemo(
    () => sampleAltitudes(currentTime, hours, SAMPLES, latitude, longitude),
    [currentTime, hours, latitude, longitude]
  );

  return (
    <div className="relative h-6 rounded-md overflow-hidden">
      <SkyStrip altitudes={altitudes} />
      {hourTicks(currentTime, hours)
        .filter(({ time }) => time.hour % 3 === 0)
        .map(({ position, time }) => {
          const x = width / 2 + (position / hours) * width;
          // 让开左侧城市名和正中的时间
          if (x < 96 || x > width - 16 || Math.abs(x - width / 2) < 42) {
            return null;
          }
          return (
            <span
              key={time.toMillis()}
              style={{ left: x }}
              className={`absolute top-1 -translate-x-1/2 text-[11px] leading-4 text-white tabular-nums
                          [text-shadow:0_0_3px_rgba(0,0,0,.8)] ${
                            time.hour === 0 ? 'font-semibold' : ''
                          }`}
            >
              {time.hour === 0 ? time.toFormat('M/d') : time.hour}
            </span>
          );
        })}
      <span
        className={`absolute left-1 top-1 max-w-[80px] truncate px-1.5 rounded text-[11px] leading-4 text-white
                    ${isBase ? 'bg-amber-700/90' : 'bg-black/60'}`}
      >
        {city.name}
      </span>
      <span
        className="absolute left-1/2 top-[3px] -translate-x-1/2 px-1.5 rounded bg-white text-gray-900
                   text-xs leading-[18px] font-bold tabular-nums shadow"
      >
        {currentTime.toFormat('HH:mm')}
      </span>
    </div>
  );
};

interface CityCompareProps {
  /** 已按显示顺序排好 */
  cities: CityTimeData[];
  baseCityId: string | null;
  /** 矮屏时只露出两行多一点 */
  compact?: boolean;
}

/** 每个城市一行天色带，同一竖线是同一时刻；拖动任意一行调时间 */
export const CityCompare: React.FC<CityCompareProps> = ({
  cities,
  baseCityId,
  compact = false,
}) => {
  const rowsRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(rowsRef);
  const hours = visibleHours(width);
  const dragHandlers = useTapeDrag(width, hours);

  return (
    <div
      data-native-scroll
      className={`overflow-y-auto overscroll-contain ${
        compact ? 'max-h-[68px]' : 'max-h-[150px]'
      }`}
    >
      <div
        ref={rowsRef}
        role="group"
        aria-label="各城市天色对比，左右拖动调整时间"
        className="space-y-1.5 select-none touch-pan-y cursor-grab active:cursor-grabbing"
        {...dragHandlers}
      >
        {width > 0 &&
          cities.map(city => (
            <CityRow
              key={city.id}
              city={city}
              isBase={city.id === baseCityId}
              width={width}
              hours={hours}
            />
          ))}
      </div>
    </div>
  );
};
