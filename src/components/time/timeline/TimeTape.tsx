import React, { useMemo, useRef } from 'react';
import type { DateTime } from 'luxon';
import { TIME_CONSTANTS } from '@data/constants';
import { useElementWidth } from '@hooks/useElementWidth';
import { SunPositionCalculator } from '@utils/sunCalculations';
import type { Coordinates } from '@/types/geography';
import { SkyStrip } from './SkyStrip';
import { hourTicks, sampleAltitudes, visibleHours } from './timelineMath';
import { useTapeDrag } from './useTapeDrag';

interface TimeTapeProps {
  time: DateTime;
  now: DateTime;
  timeOffset: number;
  /** 基准城市的位置；没有基准城市时为 null，只画刻度 */
  location: Coordinates | null;
  /** 矮屏用的低矮版本，不画太阳高度曲线 */
  compact?: boolean;
}

const FULL_HEIGHT = 58;
const COMPACT_HEIGHT = 26;
const HORIZON = 43;
const SAMPLES = 241;

/** 时间带：天色、太阳高度曲线、日出日落。指针固定在正中，拖动带子调时间 */
export const TimeTape: React.FC<TimeTapeProps> = ({
  time,
  now,
  timeOffset,
  location,
  compact = false,
}) => {
  const height = compact ? COMPACT_HEIGHT : FULL_HEIGHT;
  const rootRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(rootRef);
  const hours = visibleHours(width);
  const dragHandlers = useTapeDrag(width, hours);
  const center = width / 2;
  const toX = (position: number) => center + (position / hours) * width;

  const latitude = location?.latitude;
  const longitude = location?.longitude;
  const altitudes = useMemo(
    () =>
      latitude === undefined || longitude === undefined
        ? null
        : sampleAltitudes(time, hours, SAMPLES, latitude, longitude),
    [time, hours, latitude, longitude]
  );

  const day = time.toISODate();
  const sunEvents = useMemo(() => {
    if (latitude === undefined || longitude === undefined) return [];
    return [-1, 0, 1].flatMap(days => {
      const { sunrise, sunset } = SunPositionCalculator.sunTimesFor(
        time.plus({ days }),
        latitude,
        longitude
      );
      return [
        ...(sunrise ? [{ label: '日出', time: sunrise }] : []),
        ...(sunset ? [{ label: '日落', time: sunset }] : []),
      ];
    });
    // 同一天内不变，拖动时不必重算
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, time.zoneName, latitude, longitude]);

  const curve = altitudes
    ?.map((altitude, index) => {
      const x = (index / (SAMPLES - 1)) * width;
      return `${index ? 'L' : 'M'}${x.toFixed(1)},${(HORIZON - altitude * 0.42).toFixed(1)}`;
    })
    .join('');

  const hoursFrom = (other: DateTime) =>
    (other.toMillis() - time.toMillis()) / 3_600_000;
  const nowX = toX(hoursFrom(now));
  const limit = TIME_CONSTANTS.MINUTES_PER_DAY;
  const limitLeft = Math.max(0, toX((-limit - timeOffset) / 60));
  const limitRight = Math.min(width, toX((limit - timeOffset) / 60));

  return (
    <div
      ref={rootRef}
      role="slider"
      tabIndex={0}
      aria-label="时间"
      aria-valuemin={-limit}
      aria-valuemax={limit}
      aria-valuenow={timeOffset}
      aria-valuetext={time.toFormat('M月d日 HH:mm')}
      title="左右拖动调整时间，点一下跳到那个时刻"
      style={{ height: height + 32 }}
      className="relative select-none touch-pan-y cursor-grab active:cursor-grabbing
                 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
      {...dragHandlers}
    >
      <div
        className="absolute inset-x-0 top-2 rounded-lg overflow-hidden bg-slate-700"
        style={{ height }}
      >
        {altitudes && <SkyStrip altitudes={altitudes} />}
      </div>

      {width > 0 && (
        <svg
          aria-hidden
          className="absolute left-0 top-2 overflow-hidden rounded-lg"
          width={width}
          height={height}
        >
          {/* 超出前后 24 小时、拖不到的部分压暗 */}
          <rect width={limitLeft} height={height} fill="rgba(0,0,0,.55)" />
          <rect
            x={limitRight}
            width={Math.max(0, width - limitRight)}
            height={height}
            fill="rgba(0,0,0,.55)"
          />
          {curve && !compact && (
            <>
              <line
                x2={width}
                y1={HORIZON}
                y2={HORIZON}
                stroke="rgba(255,255,255,.3)"
                strokeDasharray="3 4"
              />
              <path
                d={curve}
                fill="none"
                stroke="rgba(255,255,255,.75)"
                strokeWidth={1.5}
              />
            </>
          )}
          {hourTicks(time, hours)
            .filter(tick => tick.time.hour === 0)
            .map(tick => (
              <g key={tick.time.toMillis()}>
                <line
                  x1={toX(tick.position)}
                  x2={toX(tick.position)}
                  y2={height}
                  stroke="rgba(255,255,255,.45)"
                />
                <text
                  x={toX(tick.position) + 6}
                  y={15}
                  className="fill-white text-[11px] font-semibold"
                >
                  {tick.time.toFormat('M/d ccc', { locale: 'zh' })}
                </text>
              </g>
            ))}
          {sunEvents.map(event => {
            const x = toX(hoursFrom(event.time));
            // 文字约 60px 宽，靠边放不下时不画
            if (x < 30 || x > width - 30) return null;
            // 不要压在正中的指针下面
            const gap = x - center;
            const labelX =
              Math.abs(gap) < 36 ? center + (gap < 0 ? -36 : 36) : x;
            return (
              <text
                key={event.time.toMillis()}
                x={labelX}
                y={compact ? 17 : 36}
                textAnchor="middle"
                className="fill-white text-[11px]"
                stroke="rgba(0,0,0,.45)"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {event.label} {event.time.toFormat('HH:mm')}
              </text>
            );
          })}
        </svg>
      )}

      {/* 整点刻度 */}
      {hourTicks(time, hours).map(({ position, time: tick }) => {
        const x = toX(position);
        const major = tick.hour % 3 === 0;
        return (
          <React.Fragment key={tick.toMillis()}>
            <span
              className={`absolute w-px bg-gray-400 dark:bg-gray-500 ${
                major ? 'h-1.5' : 'h-1'
              }`}
              style={{ left: x, top: height + 11 }}
            />
            {major && x > 16 && x < width - 16 && (
              <span
                className="absolute -translate-x-1/2 text-[11px] leading-[14px]
                           tabular-nums text-gray-500 dark:text-gray-400"
                style={{ left: x, top: height + 18 }}
              >
                {tick.toFormat('HH:mm')}
              </span>
            )}
          </React.Fragment>
        );
      })}

      {/* 现在 */}
      {Math.abs(hoursFrom(now)) > 0.02 && nowX > 14 && nowX < width - 14 && (
        <span
          className="absolute top-2 w-0.5 -translate-x-1/2 bg-emerald-400"
          style={{ left: nowX, height }}
        >
          <span
            className="absolute top-0 left-1/2 -translate-x-1/2 px-1.5 rounded
                       bg-emerald-400 text-emerald-950 text-[11px] font-semibold whitespace-nowrap"
          >
            现在
          </span>
        </span>
      )}

      {/* 指针 */}
      <span
        className="absolute left-1/2 top-0 -translate-x-1/2 flex flex-col items-center pointer-events-none"
        style={{ height: height + 14 }}
      >
        <span className="border-x-[7px] border-t-[8px] border-x-transparent border-t-gray-900 dark:border-t-white" />
        <span className="flex-1 w-[3px] -mt-px rounded-b bg-white shadow-[0_0_0_1px_rgba(0,0,0,.45)]" />
      </span>
    </div>
  );
};
