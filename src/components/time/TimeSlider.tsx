import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DateTime } from 'luxon';
import {
  ChevronDown,
  Pause,
  Play,
  RotateCcw,
  Rows3,
  Square,
} from 'lucide-react';
import { useTimeStore } from '@store/timeStore';
import { useSettingsStore } from '@store/settingsStore';
import { useBreakpoint } from '@hooks/useWindowSize';
import { useScrollControl } from '@hooks/useScrollControl';
import { TimeCalculator, TimeFormatter } from '@utils/timeCalculations';
import { CityCompare } from './timeline/CityCompare';
import { TimeTape } from './timeline/TimeTape';
import { YearBand } from './timeline/YearBand';
import { describeShift } from './timeline/timelineMath';

/** 播放速度（分钟 / 秒），点按钮依次切换 */
const SPEEDS = [
  { value: 10, label: '10 分/秒' },
  { value: 60, label: '1 小时/秒' },
  { value: 180, label: '3 小时/秒' },
];

/** 暂停时真实时间仍在走，定期刷新"现在"的位置 */
const useNow = (): DateTime => {
  const [now, setNow] = useState(() => DateTime.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(DateTime.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return now;
};

export const TimeSlider: React.FC = () => {
  const rootRef = useRef<HTMLDivElement>(null);

  // 鼠标在时间控制区上滚动同样调整时间；键盘由地图那边统一监听
  useScrollControl({ targetRef: rootRef, keyboard: false });

  const {
    baseTime,
    baseZone,
    anchorTime,
    cities,
    isRealTime,
    isPlaying,
    timeOffset,
    dayOffset,
    setDayOffset,
    resetToRealTime,
    toggleRealTime,
    startPlayback,
    stopPlayback,
  } = useTimeStore();

  const showYearBand = useSettingsStore(state => state.showYearBand);
  const setShowYearBand = useSettingsStore(state => state.setShowYearBand);
  const compareCities = useSettingsStore(state => state.compareCities);
  const setCompareCities = useSettingsStore(state => state.setCompareCities);
  const playbackSpeed = useSettingsStore(state => state.playbackSpeed);
  const setPlaybackSpeed = useSettingsStore(state => state.setPlaybackSpeed);

  const { isShort } = useBreakpoint();

  const sampledNow = useNow();
  const now = isRealTime ? baseTime : sampledNow;

  const sortedCities = useMemo(
    () => TimeCalculator.sortForDisplay(cities, baseZone.cityId),
    [cities, baseZone.cityId]
  );
  const baseCity =
    cities.find(city => city.id === baseZone.cityId) ?? null;

  const speedIndex = Math.max(
    0,
    SPEEDS.findIndex(speed => speed.value === playbackSpeed)
  );
  const cycleSpeed = () => {
    const next = SPEEDS[(speedIndex + 1) % SPEEDS.length].value;
    setPlaybackSpeed(next);
    if (isPlaying) {
      stopPlayback();
      startPlayback(next);
    }
  };

  const status = isRealTime
    ? '实时'
    : (describeShift(baseTime, now) ?? '已暂停');

  const buttonClass =
    'flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-sm whitespace-nowrap transition-colors';
  const idleClass =
    'text-gray-700 bg-gray-100 hover:bg-gray-200 ' +
    'dark:text-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600';

  const strip = compareCities ? (
    <CityCompare
      cities={sortedCities}
      baseCityId={baseZone.cityId}
      compact={isShort}
    />
  ) : (
    <TimeTape
      time={baseTime}
      now={now}
      timeOffset={timeOffset}
      location={baseCity}
      compact={isShort}
    />
  );

  return (
    <div
      ref={rootRef}
      className="bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 px-3 md:px-5 py-2.5 short:py-1"
    >
      <div className="max-w-6xl mx-auto space-y-2">
        {/* 矮屏时所有东西排成一行，时间带占中间；换日期的昼长曲线此时不提供 */}
        <div className="flex flex-wrap short:flex-nowrap items-center gap-x-3 gap-y-2">
          <button
            type="button"
            onClick={() =>
              isPlaying ? stopPlayback() : startPlayback(SPEEDS[speedIndex].value)
            }
            aria-label={isPlaying ? '停止播放' : '播放'}
            title={isPlaying ? '停止播放' : '播放到 24 小时后'}
            className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center
                       bg-gray-900 text-white hover:bg-gray-700
                       dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200 transition-colors"
          >
            {isPlaying ? (
              <Square className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 ml-0.5 fill-current" />
            )}
          </button>

          <span className="text-2xl short:text-lg font-bold tabular-nums leading-none text-gray-900 dark:text-white">
            {baseTime.toFormat('HH:mm')}
            <span className="short:hidden ml-1 text-sm font-medium text-gray-400">
              {baseTime.toFormat('ss')}
            </span>
          </span>

          <div className="short:hidden min-w-0 text-xs leading-5">
            <button
              type="button"
              onClick={() => setShowYearBand(!showYearBand)}
              aria-expanded={showYearBand}
              title={showYearBand ? '收起全年昼长' : '展开全年昼长，换日期'}
              className="flex items-center gap-1 rounded text-gray-700 hover:text-gray-900
                         dark:text-gray-200 dark:hover:text-white whitespace-nowrap"
            >
              {baseTime.toFormat('yyyy年M月d日 ccc', { locale: 'zh' })}
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  showYearBand ? 'rotate-180' : ''
                }`}
              />
            </button>
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isRealTime
                    ? 'bg-emerald-500'
                    : isPlaying
                      ? 'bg-primary-500'
                      : 'bg-amber-500'
                }`}
              />
              <span
                className={
                  isRealTime
                    ? 'text-gray-500 dark:text-gray-400'
                    : 'text-amber-600 dark:text-amber-400'
                }
              >
                {status}
              </span>
              <span className="hidden lg:inline text-gray-500 dark:text-gray-400">
                · {baseZone.label}（{TimeFormatter.formatZoneAbbr(baseTime)}）
              </span>
            </div>
          </div>

          {isShort && <div className="flex-1 min-w-0">{strip}</div>}

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={cycleSpeed}
              title="播放速度，点击切换"
              className={`${buttonClass} ${idleClass} tabular-nums short:hidden`}
            >
              {SPEEDS[speedIndex].label}
            </button>
            <button
              type="button"
              aria-pressed={compareCities}
              onClick={() => setCompareCities(!compareCities)}
              aria-label="对比城市"
              title="每个城市一行，对比同一时刻的天色"
              className={`${buttonClass} ${
                compareCities
                  ? 'text-amber-800 bg-amber-100 dark:text-amber-300 dark:bg-amber-400/15'
                  : idleClass
              }`}
            >
              <Rows3 className="w-4 h-4" />
              <span className="short:hidden">对比城市</span>
            </button>
            <button
              type="button"
              onClick={isRealTime ? toggleRealTime : resetToRealTime}
              aria-label={isRealTime ? '暂停' : '回到现在'}
              title={isRealTime ? '停在当前时刻' : '回到当前时间并恢复实时'}
              className={`${buttonClass} ${idleClass}`}
            >
              {isRealTime ? (
                <Pause className="w-4 h-4" />
              ) : (
                <RotateCcw className="w-4 h-4" />
              )}
              <span className="short:hidden">
                {isRealTime ? '暂停' : '回到现在'}
              </span>
            </button>
          </div>
        </div>

        {!isShort && strip}

        {showYearBand && !isShort && (
          <YearBand
            today={anchorTime ?? baseTime}
            dayOffset={dayOffset}
            latitude={baseCity?.latitude ?? null}
            onChange={setDayOffset}
          />
        )}
      </div>
    </div>
  );
};
