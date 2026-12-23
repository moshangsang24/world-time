import React, { useMemo, useRef } from 'react';
import { FastForward, Pause, Play, RotateCcw, Square } from 'lucide-react';
import { useTimeStore } from '@store/timeStore';
import { TIME_CONSTANTS } from '@data/constants';
import { TimeFormatter } from '@utils/timeCalculations';
import { SunPositionCalculator } from '@utils/sunCalculations';
import { useScrollControl } from '@hooks/useScrollControl';

interface SliderMark {
  value: number;
  label: string;
  title?: string;
}

interface MarkedSliderProps {
  label: string;
  valueText: string;
  value: number;
  limit: number;
  marks: SliderMark[];
  onChange: (value: number) => void;
}

/** 对称滑块（-limit 到 +limit），下方刻度可以点击跳转 */
const MarkedSlider: React.FC<MarkedSliderProps> = ({
  label,
  valueText,
  value,
  limit,
  marks,
  onChange,
}) => (
  <div className="flex items-start gap-3">
    <span className="w-8 flex-shrink-0 text-xs leading-4 text-gray-500 dark:text-gray-400">
      {label}
    </span>
    <div className="flex-1 min-w-0 px-2">
      <input
        type="range"
        min={-limit}
        max={limit}
        value={value}
        onChange={event => onChange(parseInt(event.target.value, 10))}
        aria-label={label}
        aria-valuetext={valueText}
        className="block w-full h-4 cursor-pointer accent-primary-500 dark:[color-scheme:dark]"
      />
      {/* 原生滑块的滑钮宽 16px，两端各缩进半个滑钮，刻度才对得上 */}
      <div className="relative h-4 mx-2">
        {marks.map(mark => (
          <button
            key={`${mark.label}-${mark.value}`}
            type="button"
            title={mark.title}
            onClick={() => onChange(mark.value)}
            style={{ left: `${((mark.value + limit) / (limit * 2)) * 100}%` }}
            className={`absolute -translate-x-1/2 px-1 text-[11px] leading-4 whitespace-nowrap
                        rounded hover:bg-gray-100 dark:hover:bg-gray-700 ${
                          mark.value === value
                            ? 'font-semibold text-primary-600 dark:text-primary-300'
                            : 'text-gray-500 dark:text-gray-400'
                        }`}
          >
            {mark.label}
          </button>
        ))}
      </div>
    </div>
  </div>
);

const HOUR_MARKS: SliderMark[] = [
  { value: -1440, label: '-24h' },
  { value: -720, label: '-12h' },
  { value: -360, label: '-6h' },
  { value: 0, label: '0' },
  { value: 360, label: '+6h' },
  { value: 720, label: '+12h' },
  { value: 1440, label: '+24h' },
];

export const TimeSlider: React.FC = () => {
  const rootRef = useRef<HTMLDivElement>(null);

  // 鼠标在时间控制区上滚动同样调整时间；键盘由地图那边统一监听
  useScrollControl({ targetRef: rootRef, keyboard: false });

  const {
    baseTime,
    baseZone,
    anchorTime,
    isRealTime,
    isPlaying,
    timeOffset,
    dayOffset,
    setTimeOffset,
    setDayOffset,
    resetToRealTime,
    toggleRealTime,
    startPlayback,
    stopPlayback,
  } = useTimeStore();

  // 二分二至相对"今天"的位置，一天算一次
  const today = (anchorTime ?? baseTime).toISODate();
  const seasonMarks = useMemo<SliderMark[]>(() => {
    const reference = (anchorTime ?? baseTime).set({ hour: 12, minute: 0 });
    const marks = SunPositionCalculator.findSeasonMarks(
      reference,
      TIME_CONSTANTS.MAX_DAY_OFFSET
    ).map(mark => ({
      value: mark.days,
      label: mark.label,
      title: reference.plus({ days: mark.days }).toFormat('yyyy-MM-dd'),
    }));
    // 离"今天"太近的节气会和它的刻度叠在一起，此时省略"今天"
    return marks.some(mark => Math.abs(mark.value) < 22)
      ? marks
      : [...marks, { value: 0, label: '今天' }];
    // 同一天内刻度不变，不必每秒重算
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, baseZone.timezone]);

  const shift = TimeFormatter.formatShift(dayOffset, timeOffset);
  const status = isRealTime ? '实时' : isPlaying ? '播放中' : '已暂停';

  const buttonClass =
    'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-sm whitespace-nowrap ' +
    'transition-colors text-gray-700 bg-gray-100 hover:bg-gray-200 ' +
    'dark:text-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600';

  return (
    <div
      ref={rootRef}
      className="bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 px-3 md:px-5 py-2.5"
    >
      <div className="max-w-6xl mx-auto space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex items-baseline flex-wrap gap-x-3">
            <span className="text-xl font-bold tabular-nums text-gray-900 dark:text-white">
              {baseTime.toFormat('HH:mm:ss')}
            </span>
            <span className="text-sm text-gray-600 dark:text-gray-300 tabular-nums">
              {baseTime.toFormat('yyyy-MM-dd ccc', { locale: 'zh' })}
            </span>
            <span className="hidden sm:inline text-xs text-gray-500 dark:text-gray-400">
              {baseZone.label}（{TimeFormatter.formatZoneAbbr(baseTime)}）
            </span>
            <span className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
              <span
                className={`w-2 h-2 rounded-full ${
                  isRealTime
                    ? 'bg-green-500'
                    : isPlaying
                      ? 'bg-primary-500'
                      : 'bg-amber-500'
                }`}
              />
              {status}
              {shift && (
                <span className="font-medium text-amber-600 dark:text-amber-400 tabular-nums">
                  {shift}
                </span>
              )}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={isPlaying ? stopPlayback : startPlayback}
              title={isPlaying ? '停止播放' : '约 20 秒走完 24 小时'}
              className={buttonClass}
            >
              {isPlaying ? (
                <Square className="w-4 h-4" />
              ) : (
                <FastForward className="w-4 h-4" />
              )}
              {isPlaying ? '停止' : '播放一天'}
            </button>
            {isRealTime ? (
              <button
                type="button"
                onClick={toggleRealTime}
                title="停在当前时刻"
                className={buttonClass}
              >
                <Pause className="w-4 h-4" />
                暂停
              </button>
            ) : (
              <button
                type="button"
                onClick={resetToRealTime}
                title="回到当前时间并恢复实时"
                className={buttonClass}
              >
                {shift ? (
                  <RotateCcw className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                回到现在
              </button>
            )}
          </div>
        </div>

        <MarkedSlider
          label="时间"
          valueText={
            timeOffset === 0
              ? '无偏移'
              : TimeFormatter.formatOffsetMinutes(timeOffset)
          }
          value={timeOffset}
          limit={TIME_CONSTANTS.MINUTES_PER_DAY}
          marks={HOUR_MARKS}
          onChange={setTimeOffset}
        />
        <MarkedSlider
          label="日期"
          valueText={baseTime.toFormat('yyyy-MM-dd')}
          value={dayOffset}
          limit={TIME_CONSTANTS.MAX_DAY_OFFSET}
          marks={seasonMarks}
          onChange={setDayOffset}
        />
      </div>
    </div>
  );
};
