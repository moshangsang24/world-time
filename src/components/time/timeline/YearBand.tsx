import React, { useMemo, useRef } from 'react';
import type { DateTime } from 'luxon';
import { TIME_CONSTANTS } from '@data/constants';
import { useElementWidth } from '@hooks/useElementWidth';
import { SunPositionCalculator } from '@utils/sunCalculations';
import { MoonCalculator } from '@utils/moonCalculations';
import { useSettingsStore } from '@store/settingsStore';
import { MathUtils } from '@utils/mathUtils';
import { formatDayLength } from './timelineMath';

interface YearBandProps {
  /** 偏移为 0 的那一天 */
  today: DateTime;
  dayOffset: number;
  /** 基准城市纬度；没有基准城市时为 null，只画月份和节气 */
  latitude: number | null;
  onChange: (dayOffset: number) => void;
}

const HEIGHT = 46;
/** 新月、满月圆点所在的行 */
const MOON_Y = 54;
/** 月相那一行占的高度 */
const MOON_ROW = 16;
const TOTAL_HEIGHT = 78;
const LIMIT = TIME_CONSTANTS.MAX_DAY_OFFSET;
/** 离节气这么近（像素）时吸附过去；点击比拖动更宽松，方便点中文字 */
const DRAG_SNAP = 4;
const TAP_SNAP = 14;
const MOON_SNAP = 9;
/** 昼长标签从指针向外占的宽度（像素，略微取大） */
const CHIP_REACH = 215;

/** 前后半年的昼长曲线，拖动换日期 */
export const YearBand: React.FC<YearBandProps> = ({
  today,
  dayOffset,
  latitude,
  onChange,
}) => {
  const showMoon = useSettingsStore(state => state.showMoon);
  // 不显示月相圆点时，月份往上收一行
  const lift = showMoon ? 0 : MOON_ROW;
  const totalHeight = TOTAL_HEIGHT - lift;
  const rootRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(rootRef);
  const pointer = useRef<{ startX: number; moved: boolean } | null>(null);
  const toX = (days: number) => ((days + LIMIT) / (LIMIT * 2)) * width;

  const dayKey = today.toISODate();
  const { marks, moons, months, lengths } = useMemo(() => {
    const noon = today.set({ hour: 12, minute: 0, second: 0, millisecond: 0 });
    const first = noon.minus({ days: LIMIT }).startOf('month');
    return {
      moons: (showMoon
        ? MoonCalculator.findPhases(noon.minus({ days: LIMIT }), LIMIT * 2)
        : []
      ).map(({ id, label, time }) => ({
        id,
        label,
        // 按当地日历算是哪一天
        days: Math.round(
          time.startOf('day').diff(noon.startOf('day'), 'days').days
        ),
      })),
      marks: SunPositionCalculator.findSeasonMarks(noon, LIMIT),
      months: Array.from({ length: 14 }, (_, index) => {
        const start = first.plus({ months: index });
        const from = start.diff(noon.startOf('day'), 'days').days;
        return { month: start.month, from, to: from + (start.daysInMonth ?? 30) };
      }),
      lengths:
        latitude === null
          ? null
          : Array.from({ length: LIMIT * 2 + 1 }, (_, index) =>
              SunPositionCalculator.dayLengthHours(
                latitude,
                SunPositionCalculator.calculateSunPosition(
                  noon.plus({ days: index - LIMIT })
                )
              )
            ),
    };
    // 同一天内不变
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayKey, today.zoneName, latitude, showMoon]);

  // 昼长变化小的低纬度城市至少按 4 小时的跨度画，免得把几分钟画成大起伏
  const toY = useMemo(() => {
    if (!lengths) return () => HEIGHT / 2;
    const min = Math.min(...lengths);
    const max = Math.max(...lengths);
    const range = Math.max(4, max - min);
    const bottom = (min + max - range) / 2;
    return (days: number) =>
      HEIGHT - 7 - ((lengths[days + LIMIT] - bottom) / range) * (HEIGHT - 16);
  }, [lengths]);

  const curve = lengths
    ?.map(
      (_, index) =>
        `${index ? 'L' : 'M'}${toX(index - LIMIT).toFixed(1)},${toY(index - LIMIT).toFixed(1)}`
    )
    .join('');

  /** onMoonRow：点在月相圆点那一行，只吸附月相 */
  const moveTo = (clientX: number, snap: number, onMoonRow = false) => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect || width === 0) return;
    const x = clientX - rect.left;
    const mark = (onMoonRow ? moons : marks)
      .filter(({ days }) => Math.abs(toX(days) - x) <= snap)
      .sort((a, b) => Math.abs(toX(a.days) - x) - Math.abs(toX(b.days) - x))[0];
    const days = mark
      ? mark.days
      : Math.round((x / width) * LIMIT * 2 - LIMIT);
    onChange(MathUtils.clamp(days, -LIMIT, LIMIT));
  };

  const currentX = toX(dayOffset);
  // 昼长标签放在指针更宽敞的一侧：1 为右，-1 为左
  const chipSide = currentX > width / 2 + 1 ? -1 : 1;
  const date = today.plus({ days: dayOffset });
  const moonLabel = moons.find(moon => moon.days === dayOffset)?.label;
  const lengthText = lengths ? formatDayLength(lengths[dayOffset + LIMIT]) : null;

  return (
    <div
      ref={rootRef}
      role="slider"
      tabIndex={0}
      aria-label="日期"
      aria-valuemin={-LIMIT}
      aria-valuemax={LIMIT}
      aria-valuenow={dayOffset}
      aria-valuetext={`${date.toFormat('yyyy年M月d日')}${lengthText ? `，${lengthText}` : ''}`}
      style={{ height: totalHeight }}
      className="relative select-none touch-pan-y cursor-pointer rounded-lg outline-none
                 focus-visible:ring-2 focus-visible:ring-primary-500"
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = { startX: event.clientX, moved: false };
      }}
      onPointerMove={event => {
        if (!pointer.current) return;
        if (Math.abs(event.clientX - pointer.current.startX) > 3) {
          pointer.current.moved = true;
        }
        if (pointer.current.moved) moveTo(event.clientX, DRAG_SNAP);
      }}
      onPointerUp={event => {
        if (pointer.current && !pointer.current.moved) {
          const y =
            event.clientY - event.currentTarget.getBoundingClientRect().top;
          const onMoonRow = showMoon && y > HEIGHT && y < MOON_Y + 8;
          moveTo(
            event.clientX,
            onMoonRow ? MOON_SNAP : TAP_SNAP,
            onMoonRow
          );
        }
        pointer.current = null;
      }}
      onPointerCancel={() => {
        pointer.current = null;
      }}
      onKeyDown={event => {
        // 焦点在日期上时方向键换天，不再触发全局的调分钟
        const step =
          event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        event.stopPropagation();
        onChange(dayOffset + step * (event.shiftKey ? 7 : 1));
      }}
    >
      {width > 0 && (
        <svg aria-hidden width={width} height={totalHeight} className="block overflow-hidden">
          <defs>
            <clipPath id="year-band-clip">
              <rect width={width} height={HEIGHT} rx={8} />
            </clipPath>
            <linearGradient id="year-band-fill" x2="0" y2="1">
              <stop offset="0" stopColor="#fbbf24" stopOpacity=".55" />
              <stop offset="1" stopColor="#f59e0b" stopOpacity=".12" />
            </linearGradient>
          </defs>
          <g clipPath="url(#year-band-clip)">
            <rect
              width={width}
              height={HEIGHT}
              className="fill-slate-100 dark:fill-slate-900"
            />
            {curve && (
              <>
                <path d={`${curve}V${HEIGHT}H0Z`} fill="url(#year-band-fill)" />
                <path
                  d={curve}
                  fill="none"
                  strokeWidth={1.6}
                  className="stroke-amber-500 dark:stroke-amber-300"
                />
              </>
            )}
            {months.map(({ month, from }) => (
              <line
                key={`${month}-${from}`}
                x1={toX(from)}
                x2={toX(from)}
                y2={HEIGHT}
                className="stroke-black/10 dark:stroke-white/10"
              />
            ))}
          </g>
          {months.map(({ month, from, to }) => {
            const x = (Math.max(0, toX(from)) + Math.min(width, toX(to))) / 2;
            const space = Math.min(width, toX(to)) - Math.max(0, toX(from));
            // 窄屏隔月标一次；两端只露一点的月份不标
            if (space < 14 || (width < 480 && month % 2 === 0)) return null;
            return (
              <text
                key={`${month}-${from}`}
                x={x}
                y={74 - lift}
                textAnchor="middle"
                className="text-[11px] fill-gray-500 dark:fill-gray-400"
              >
                {month}月
              </text>
            );
          })}
          {moons.map(({ id, label, days }) => (
            <circle
              key={`${id}-${days}`}
              cx={toX(days)}
              cy={MOON_Y}
              r={width < 480 ? 3 : 4}
              strokeWidth={1.2}
              className={
                id === 'full'
                  ? 'fill-amber-100 stroke-gray-400 dark:fill-slate-100 dark:stroke-slate-100'
                  : 'fill-gray-600 stroke-gray-600 dark:fill-slate-900 dark:stroke-slate-400'
              }
            >
              <title>
                {label} {today.plus({ days }).toFormat('M月d日')}
              </title>
            </circle>
          ))}
          {marks.map(({ id, label, days }) => {
            const y = toY(days);
            // 文字给指针和昼长标签让位：贴着指针的挪到另一侧，被标签盖住的不画
            const gap = (toX(days) - currentX) * chipSide;
            const hidden = gap > 18 && gap < CHIP_REACH;
            const nudge = Math.abs(gap) <= 18 ? -chipSide * 20 : 0;
            return (
              <g key={id}>
                <circle
                  cx={toX(days)}
                  cy={y}
                  r={3}
                  className="fill-gray-700 dark:fill-white"
                />
                {!hidden && (
                  <text
                    x={MathUtils.clamp(
                      nudge ? currentX + nudge : toX(days),
                      14,
                      width - 14
                    )}
                    y={y < 18 ? y + 16 : y - 7}
                    textAnchor="middle"
                    className="text-[11px] fill-gray-700 dark:fill-white"
                  >
                    {label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}

      {/* 当前日期 */}
      <span
        className="absolute top-0 h-[46px] w-[3px] -translate-x-1/2 rounded bg-primary-500 dark:bg-white
                   pointer-events-none"
        style={{ left: currentX }}
      >
        <span
          className={`absolute top-1 whitespace-nowrap rounded px-1.5 text-[11px] leading-4 text-amber-100
                      bg-black/75 ${chipSide < 0 ? 'right-3' : 'left-3'}`}
        >
          {date.toFormat('M/d')}
          {moonLabel && ` · ${moonLabel}`}
          {lengthText && ` · ${lengthText}`}
        </span>
      </span>
    </div>
  );
};
