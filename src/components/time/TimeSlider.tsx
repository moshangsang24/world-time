import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { DateTime } from 'luxon';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  Pause,
  Play,
  RotateCcw,
  Rows3,
  Square,
} from 'lucide-react';
import { useTimeStore } from '@store/timeStore';
import { useSettingsStore } from '@store/settingsStore';
import { useVisualizationStore } from '@store/visualizationStore';
import { useBreakpoint } from '@hooks/useWindowSize';
import { useScrollControl } from '@hooks/useScrollControl';
import { MoonCalculator } from '@utils/moonCalculations';
import { TimeCalculator, TimeFormatter } from '@utils/timeCalculations';
import { CityCompare } from './timeline/CityCompare';
import { ComparePicker } from './timeline/ComparePicker';
import { pickedIds, togglePicked } from './timeline/comparePick';
import { MoonTape } from './timeline/MoonTape';
import { MoonYear } from './timeline/MoonYear';
import { TimeTape } from './timeline/TimeTape';
import { YearBand } from './timeline/YearBand';
import { describeShift } from './timeline/timelineMath';

/** 播放速度（分钟 / 秒），点按钮依次切换 */
const SPEEDS = [
  { value: 10, label: '10 分/秒' },
  { value: 60, label: '1 小时/秒' },
  { value: 180, label: '3 小时/秒' },
];
/** 看月亮时的播放速度：一天一格，中间那档约 30 秒走完一轮圆缺 */
const MOON_SPEEDS = [
  { value: 720, label: '半天/秒' },
  { value: 1440, label: '1 天/秒' },
  { value: 4320, label: '3 天/秒' },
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
    moveToTime,
    resetToRealTime,
    toggleRealTime,
    startPlayback,
    stopPlayback,
  } = useTimeStore();

  const showYearBand = useSettingsStore(state => state.showYearBand);
  const setShowYearBand = useSettingsStore(state => state.setShowYearBand);
  const compareCities = useSettingsStore(state => state.compareCities);
  const setCompareCities = useSettingsStore(state => state.setCompareCities);
  const comparePick = useSettingsStore(state => state.comparePick);
  const setComparePick = useSettingsStore(state => state.setComparePick);
  const playbackSpeed = useSettingsStore(state => state.playbackSpeed);
  const setPlaybackSpeed = useSettingsStore(state => state.setPlaybackSpeed);

  const moonPlaybackSpeed = useSettingsStore(state => state.moonPlaybackSpeed);
  const setMoonPlaybackSpeed = useSettingsStore(
    state => state.setMoonPlaybackSpeed
  );

  // 看月亮时整条时间轴换成按天、按月；时刻本身不变，只换刻度
  const lunar = useVisualizationStore(state => state.globeMode === 'moon');
  useEffect(() => stopPlayback, [lunar, stopPlayback]);

  const { isShort } = useBreakpoint();

  const sampledNow = useNow();
  const now = isRealTime ? baseTime : sampledNow;

  const sortedCities = useMemo(
    () => TimeCalculator.sortForDisplay(cities, baseZone.cityId),
    [cities, baseZone.cityId]
  );
  const sortedIds = sortedCities.map(city => city.id);
  const comparedCities = pickedIds(sortedIds, comparePick).map(
    id => sortedCities.find(city => city.id === id)!
  );
  const pickerButtonRef = useRef<HTMLButtonElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const closePicker = useCallback(() => setPickerOpen(false), []);
  // 沉浸模式下控件淡出，弹窗也跟着收起
  const idle = useVisualizationStore(state => state.idle);
  const canPick = compareCities && !lunar && !idle;
  useEffect(() => {
    if (!canPick) setPickerOpen(false);
  }, [canPick]);
  const baseCity =
    cities.find(city => city.id === baseZone.cityId) ?? null;

  const speeds = lunar ? MOON_SPEEDS : SPEEDS;
  const currentSpeed = lunar ? moonPlaybackSpeed : playbackSpeed;
  const speedIndex = Math.max(
    0,
    speeds.findIndex(speed => speed.value === currentSpeed)
  );
  const play = (speed: number) => startPlayback(speed, lunar ? 'month' : 'day');
  const cycleSpeed = () => {
    const next = speeds[(speedIndex + 1) % speeds.length].value;
    (lunar ? setMoonPlaybackSpeed : setPlaybackSpeed)(next);
    if (isPlaying) {
      stopPlayback();
      play(next);
    }
  };

  // 跳到前 / 后一个新月、上弦、满月或下弦；相邻两个最多隔 8 天多
  const jumpToPhase = (direction: 1 | -1) => {
    // 偏移按分钟取整，留 2 分钟余量免得原地不动
    const margin = { minutes: 2 };
    const target =
      direction === 1
        ? MoonCalculator.findPhases(baseTime.plus(margin), 10, true)[0]
        : MoonCalculator.findPhases(baseTime.minus({ days: 10 }), 10, true)
            .filter(({ time }) => time < baseTime.minus(margin))
            .pop();
    if (target) moveToTime(target.time.toMillis());
  };

  const status = isRealTime
    ? '实时'
    : (describeShift(baseTime, now, lunar ? 'hour' : 'minute') ?? '已暂停');
  const moonName = lunar ? MoonCalculator.calculatePhase(baseTime).name : null;

  const buttonClass =
    'flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-sm whitespace-nowrap transition-colors';
  const idleClass =
    'text-gray-700 bg-gray-100 hover:bg-gray-200 ' +
    'dark:text-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600';

  const strip = lunar ? (
    <MoonTape
      time={baseTime}
      now={now}
      anchor={anchorTime ?? baseTime}
      compact={isShort}
    />
  ) : compareCities ? (
    <CityCompare
      cities={comparedCities}
      baseCityId={baseZone.cityId}
      compact={isShort}
      onRemove={id =>
        setComparePick(togglePicked(sortedIds, comparePick, id))
      }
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
              isPlaying ? stopPlayback() : play(speeds[speedIndex].value)
            }
            aria-label={isPlaying ? '停止播放' : '播放'}
            title={isPlaying ? '停止播放' : lunar ? '播放圆缺变化' : '播放到 24 小时后'}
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
            {lunar ? (
              baseTime.toFormat(isShort ? 'M/d' : 'M月d日')
            ) : (
              <>
                {baseTime.toFormat('HH:mm')}
                <span className="short:hidden ml-1 text-sm font-medium text-gray-400">
                  {baseTime.toFormat('ss')}
                </span>
              </>
            )}
          </span>

          <div className="short:hidden min-w-0 text-xs leading-5">
            <button
              type="button"
              onClick={() => setShowYearBand(!showYearBand)}
              aria-expanded={showYearBand}
              title={
                lunar
                  ? `${showYearBand ? '收起' : '展开'}前后半年的新月和满月`
                  : showYearBand
                    ? '收起全年昼长'
                    : '展开全年昼长，换日期'
              }
              className="flex items-center gap-1 rounded text-gray-700 hover:text-gray-900
                         dark:text-gray-200 dark:hover:text-white whitespace-nowrap"
            >
              {baseTime.toFormat(
                lunar ? 'yyyy年 ccc HH:mm' : 'yyyy年M月d日 ccc',
                { locale: 'zh' }
              )}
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
                {moonName && `${moonName} · `}
                {status}
              </span>
              <span className="hidden lg:inline text-gray-500 dark:text-gray-400">
                · {baseZone.label}（{TimeFormatter.formatZoneAbbr(baseTime)}）
              </span>
            </div>
          </div>

          {isShort && <div className="flex-1 min-w-0">{strip}</div>}

          <div className="ml-auto flex items-center gap-2">
            {lunar &&
              ([-1, 1] as const).map(direction => (
                <button
                  key={direction}
                  type="button"
                  onClick={() => jumpToPhase(direction)}
                  aria-label={direction === 1 ? '下个月相' : '上个月相'}
                  title="在新月、上弦、满月、下弦之间跳转"
                  className={`${buttonClass} ${idleClass} px-2`}
                >
                  {direction === -1 && <ChevronLeft className="w-4 h-4" />}
                  <span className="hidden md:inline short:hidden">
                    {direction === 1 ? '下个月相' : '上个月相'}
                  </span>
                  {direction === 1 && <ChevronRight className="w-4 h-4" />}
                </button>
              ))}
            <button
              type="button"
              onClick={cycleSpeed}
              title="播放速度，点击切换"
              className={`${buttonClass} ${idleClass} tabular-nums short:hidden`}
            >
              {speeds[speedIndex].label}
            </button>
            {/* 同一时刻各地看到的月相相同，看月亮时不需要对比城市 */}
            {!lunar && (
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
            )}
            {!lunar && compareCities && (
              <button
                ref={pickerButtonRef}
                type="button"
                aria-haspopup="dialog"
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen(!pickerOpen)}
                aria-label="选城市"
                title="挑哪几个城市来对比、调整顺序"
                className={`${buttonClass} ${idleClass}`}
              >
                <ListChecks className="w-4 h-4" />
                <span className="hidden md:inline short:hidden">选城市</span>
              </button>
            )}
            {pickerOpen && pickerButtonRef.current && (
              <ComparePicker
                cities={sortedCities}
                baseCityId={baseZone.cityId}
                pick={comparePick}
                onChange={setComparePick}
                anchor={pickerButtonRef.current}
                onClose={closePicker}
              />
            )}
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

        {showYearBand && !isShort && lunar && (
          <MoonYear
            time={baseTime}
            anchor={anchorTime ?? baseTime}
            onChange={moveToTime}
          />
        )}
        {showYearBand && !isShort && !lunar && (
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
