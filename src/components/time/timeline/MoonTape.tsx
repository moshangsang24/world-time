import React, { useMemo, useRef } from 'react';
import type { DateTime } from 'luxon';
import { MoonPhaseIcon } from '@components/common/MoonPhaseIcon';
import { TIME_CONSTANTS } from '@data/constants';
import { useElementWidth } from '@hooks/useElementWidth';
import { useTimeStore } from '@store/timeStore';
import { MathUtils } from '@utils/mathUtils';
import { MoonCalculator } from '@utils/moonCalculations';
import { visibleDays } from './timelineMath';
import { useTapeDrag } from './useTapeDrag';

interface MoonTapeProps {
  time: DateTime;
  now: DateTime;
  /** 偏移为 0 的时刻，可调范围是它前后半年 */
  anchor: DateTime;
  /** 矮屏用的低矮版本，不显示月相时刻 */
  compact?: boolean;
}

const DAY = 86_400_000;
const FULL_HEIGHT = 50;
const COMPACT_HEIGHT = 28;

/** 月光越亮底色越亮 */
const moonlight = (fraction: number): string =>
  [
    [11, 78],
    [16, 92],
    [34, 116],
  ]
    .map(([base, range]) => Math.round(base + range * fraction))
    .join(',');

/** 看月亮时的时间带：一屏约一个月，每格一天，画当天正午的月相 */
export const MoonTape: React.FC<MoonTapeProps> = ({
  time,
  now,
  anchor,
  compact = false,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const moveToTime = useTimeStore(state => state.moveToTime);
  const width = useElementWidth(rootRef);
  const days = visibleDays(width);
  const dragHandlers = useTapeDrag(width, days * 24, 'month');
  const height = compact ? COMPACT_HEIGHT : FULL_HEIGHT;

  const toX = (moment: number) =>
    width / 2 + ((moment - time.toMillis()) / DAY / days) * width;

  // 只在中心换到另一天时重算；多算两天，拖动时边缘不会露空
  const today = time.toISODate();
  const { cells, phases } = useMemo(() => {
    const midnight = time.startOf('day');
    const reach = Math.ceil(days / 2) + 2;
    return {
      cells: Array.from({ length: reach * 2 + 1 }, (_, index) => {
        const start = midnight.plus({ days: index - reach });
        const noon = start.plus({ hours: 12 });
        return { start, noon, phase: MoonCalculator.calculatePhase(noon) };
      }),
      phases: MoonCalculator.findPhases(
        midnight.minus({ days: reach }),
        reach * 2 + 1,
        true
      ),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, time.zoneName, days]);

  const background = `linear-gradient(to right, ${cells
    .map(
      ({ noon, phase }) =>
        `rgb(${moonlight(phase.fraction)}) ${toX(noon.toMillis()).toFixed(1)}px`
    )
    .join(', ')})`;

  const limit = TIME_CONSTANTS.MAX_DAY_OFFSET;
  const start = anchor.minus({ days: limit }).toMillis();
  const end = anchor.plus({ days: limit }).toMillis();
  const limitLeft = MathUtils.clamp(toX(start), 0, width);
  const limitRight = MathUtils.clamp(toX(end), 0, width);
  const nowX = toX(now.toMillis());

  return (
    <div
      ref={rootRef}
      role="slider"
      tabIndex={0}
      aria-label="日期与月相"
      aria-valuemin={-limit}
      aria-valuemax={limit}
      aria-valuenow={Math.round((time.toMillis() - anchor.toMillis()) / DAY)}
      aria-valuetext={`${time.toFormat('M月d日 HH:mm')}，${
        MoonCalculator.calculatePhase(time).name
      }`}
      title="左右拖动换日期，点一下跳到那一天"
      style={{ height: height + (compact ? 28 : 44) }}
      className="relative overflow-hidden select-none touch-pan-y cursor-grab active:cursor-grabbing
                 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
      {...dragHandlers}
    >
      {width > 0 && (
        <>
          <div
            className="absolute inset-x-0 top-2 rounded-lg overflow-hidden"
            style={{ height, background }}
          >
            {/* 超出前后半年、拖不到的部分压暗 */}
            <div
              className="absolute inset-y-0 left-0 bg-black/60"
              style={{ width: limitLeft }}
            />
            <div
              className="absolute inset-y-0 right-0 bg-black/60"
              style={{ width: width - limitRight }}
            />
            {cells.map(({ start: day, noon, phase }) => (
              <React.Fragment key={day.toMillis()}>
                <span
                  className="absolute bottom-0 w-px h-2 bg-white/25"
                  style={{ left: toX(day.toMillis()) }}
                />
                <span
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
                  style={{ left: toX(noon.toMillis()) }}
                >
                  <MoonPhaseIcon
                    elongation={phase.elongation}
                    className={compact ? 'w-[18px] h-[18px]' : 'w-6 h-6'}
                  />
                </span>
              </React.Fragment>
            ))}
          </div>

          {cells.map(({ start: day, noon }) => {
            const x = toX(noon.toMillis());
            if (x < 10 || x > width - 10) return null;
            const firstOfMonth = day.day === 1;
            return (
              <span
                key={day.toMillis()}
                className={`absolute -translate-x-1/2 text-[11px] leading-[14px] tabular-nums whitespace-nowrap ${
                  firstOfMonth
                    ? 'font-bold text-gray-900 dark:text-white'
                    : 'text-gray-500 dark:text-gray-400'
                }`}
                style={{ left: x, top: height + 11 }}
              >
                {firstOfMonth ? `${day.month}月` : day.day}
              </span>
            );
          })}

          {!compact &&
            phases.map(({ id, label, time: moment }) => {
              const x = toX(moment.toMillis());
              if (x < 34 || x > width - 34) return null;
              return (
                <button
                  key={`${id}-${moment.toMillis()}`}
                  type="button"
                  title={`跳到${label} ${moment.toFormat('M月d日 HH:mm')}`}
                  onPointerDown={event => event.stopPropagation()}
                  onClick={() => moveToTime(moment.toMillis())}
                  className="absolute -translate-x-1/2 px-1 rounded text-[11px] leading-4 whitespace-nowrap
                             tabular-nums text-amber-700 hover:bg-amber-100
                             dark:text-amber-300 dark:hover:bg-amber-400/15"
                  style={{ left: x, top: height + 26 }}
                >
                  {label} {moment.toFormat('HH:mm')}
                </button>
              );
            })}

          {Math.abs(nowX - width / 2) > 3 && nowX > 14 && nowX < width - 14 && (
            <span
              className="absolute top-2 w-0.5 -translate-x-1/2 bg-emerald-400 pointer-events-none"
              style={{ left: nowX, height }}
            >
              <span
                className="absolute top-0 left-1/2 -translate-x-1/2 px-1.5 rounded bg-emerald-400
                           text-emerald-950 text-[11px] leading-4 font-semibold whitespace-nowrap"
              >
                现在
              </span>
            </span>
          )}
        </>
      )}

      <span
        className="absolute left-1/2 top-0 -translate-x-1/2 flex flex-col items-center pointer-events-none"
        style={{ height: height + 10 }}
      >
        <span className="border-x-[7px] border-t-[8px] border-x-transparent border-t-gray-900 dark:border-t-white" />
        <span className="flex-1 w-[3px] -mt-px rounded-b bg-white shadow-[0_0_0_1px_rgba(0,0,0,.45)]" />
      </span>
    </div>
  );
};
