import type { DateTime } from 'luxon';
import { MathUtils } from '@utils/mathUtils';
import { SunPositionCalculator } from '@utils/sunCalculations';

/** 时间带的可见范围：宽屏 30 小时，窄屏按宽度缩短，避免刻度挤在一起 */
export const visibleHours = (width: number): number =>
  MathUtils.clamp(Math.round(width / 30), 12, 30);

/** 看月亮时一屏的天数：每天约 36px，放得下月相图标 */
export const visibleDays = (width: number): number =>
  MathUtils.clamp(Math.round(width / 36), 9, 30);

/**
 * 以 center 为中心、hours 小时范围内等距取样的太阳高度角（度）。
 * 只精确计算两端的太阳位置，中间插值：一天多的时间里赤纬几乎线性变化，
 * 直射点每小时西移约 15°，与终点的差（均时差的变化）也按线性摊开。
 */
export const sampleAltitudes = (
  center: DateTime,
  hours: number,
  samples: number,
  latitude: number,
  longitude: number
): number[] => {
  const start = SunPositionCalculator.calculateSunPosition(
    center.minus({ minutes: hours * 30 })
  );
  const end = SunPositionCalculator.calculateSunPosition(
    center.plus({ minutes: hours * 30 })
  );

  const drift = MathUtils.angleDifference(
    start.longitude - hours * 15,
    end.longitude
  );

  return Array.from({ length: samples }, (_, index) => {
    const t = samples > 1 ? index / (samples - 1) : 0.5;
    return SunPositionCalculator.altitudeAt(latitude, longitude, {
      ...start,
      declination: MathUtils.lerp(start.declination, end.declination, t),
      longitude: start.longitude + t * (drift - hours * 15),
    });
  });
};

export interface HourTick {
  /** 相对中心的小时数 */
  position: number;
  time: DateTime;
}

/** 可见范围内当地的每个整点（半小时时区的整点不在 UTC 整点上） */
export const hourTicks = (center: DateTime, hours: number): HourTick[] => {
  const base = center.startOf('hour');
  const reach = Math.ceil(hours / 2) + 1;
  const ticks: HourTick[] = [];

  for (let index = -reach; index <= reach; index++) {
    const time = base.plus({ hours: index });
    const position = (time.toMillis() - center.toMillis()) / 3_600_000;
    if (Math.abs(position) <= hours / 2) ticks.push({ position, time });
  }
  return ticks;
};

/** 基准时刻与现在的差，写成一句话；不到一个 precision 返回 null */
export const describeShift = (
  baseTime: DateTime,
  now: DateTime,
  precision: 'minute' | 'hour' = 'minute'
): string | null => {
  const later = baseTime.toMillis() >= now.toMillis();
  const [from, to] = later ? [now, baseTime] : [baseTime, now];
  // 按日历天算，跨夏令时也是整天
  const { days, hours, minutes } = to
    .diff(from.setZone(to.zone), ['days', 'hours', 'minutes'])
    .toObject();

  const unit = precision === 'hour' ? 60 : 1;
  const total =
    Math.round(
      (((days ?? 0) * 24 + (hours ?? 0)) * 60 + (minutes ?? 0)) / unit
    ) * unit;
  if (total === 0) return null;

  const parts = [
    [Math.floor(total / 1440), '天'],
    [Math.floor((total % 1440) / 60), '小时'],
    [total % 60, '分钟'],
  ] as const;
  const text = parts
    .filter(([value]) => value > 0)
    .map(([value, unit]) => `${value} ${unit}`)
    .join(' ');
  return `比现在${later ? '晚' : '早'} ${text}`;
};

/** 昼长（小时）写成"9 小时 53 分" */
export const formatDayLength = (hours: number): string => {
  if (hours >= 24) return '极昼';
  if (hours <= 0) return '极夜';
  const minutes = Math.round(hours * 60);
  return `昼长 ${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`;
};
