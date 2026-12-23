import { DateTime } from 'luxon';
import { ASTRONOMICAL_CONSTANTS } from '@data/constants';
import type { MoonPhase, MoonPhaseMark, MoonPosition } from '@/types/geography';
import { MathUtils } from './mathUtils';
import { SunPositionCalculator } from './sunCalculations';

const RADIANS = Math.PI / 180;
const EARTH_RADIUS_KM = 6378.14;

const sin = (degrees: number) => Math.sin(degrees * RADIANS);
const cos = (degrees: number) => Math.cos(degrees * RADIANS);
const normalize = (degrees: number) => ((degrees % 360) + 360) % 360;

/** 相位角离四个主要月相多近（度）时用主要月相的名字，约合前后半天 */
const PRINCIPAL_TOLERANCE = 6.1;

const PRINCIPAL_PHASES = [
  { id: 'new', label: '新月', angle: 0 },
  { id: 'first-quarter', label: '上弦', angle: 90 },
  { id: 'full', label: '满月', angle: 180 },
  { id: 'last-quarter', label: '下弦', angle: 270 },
] as const;

/**
 * 月球位置计算。
 *
 * 用 Meeus《天文算法》第 47 章的主要周期项，黄经误差约 0.1°，
 * 够画图、判断月相和算月出月落（误差几分钟），不够做日食月食预报。
 * suncalc 的月球位置只有三项，误差可达 2–3°，这里不用它。
 */
export class MoonCalculator {
  /** 月球的地心黄经、黄纬（度）和距离（公里） */
  static eclipticPosition(dateTime: DateTime): {
    longitude: number;
    latitude: number;
    distanceKm: number;
  } {
    const t =
      (dateTime.toMillis() / 86400000 +
        2440587.5 -
        ASTRONOMICAL_CONSTANTS.JULIAN_DAY_J2000) /
      36525;

    const l = 218.3164477 + 481267.88123421 * t; // 平黄经
    const d = 297.8501921 + 445267.1114034 * t; // 平距角
    const m = 357.5291092 + 35999.0502909 * t; // 太阳平近点角
    const n = 134.9633964 + 477198.8675055 * t; // 月球平近点角
    const f = 93.272095 + 483202.0175233 * t; // 升交角距

    const longitude =
      l +
      6.288774 * sin(n) +
      1.274027 * sin(2 * d - n) +
      0.658314 * sin(2 * d) +
      0.213618 * sin(2 * n) -
      0.185116 * sin(m) -
      0.114332 * sin(2 * f) +
      0.058793 * sin(2 * d - 2 * n) +
      0.057066 * sin(2 * d - m - n) +
      0.053322 * sin(2 * d + n) +
      0.045758 * sin(2 * d - m) -
      0.040923 * sin(m - n) -
      0.03472 * sin(d) -
      0.030383 * sin(m + n) +
      0.015327 * sin(2 * d - 2 * f) -
      0.012528 * sin(n + 2 * f) +
      0.01098 * sin(n - 2 * f);

    const latitude =
      5.128122 * sin(f) +
      0.280602 * sin(n + f) +
      0.277693 * sin(n - f) +
      0.173237 * sin(2 * d - f) +
      0.055413 * sin(2 * d - n + f) +
      0.046271 * sin(2 * d - n - f) +
      0.032573 * sin(2 * d + f) +
      0.017198 * sin(2 * n + f);

    const distanceKm =
      385000.56 -
      20905.355 * cos(n) -
      3699.111 * cos(2 * d - n) -
      2955.968 * cos(2 * d) -
      569.925 * cos(2 * n) +
      246.158 * cos(2 * d - 2 * n) -
      204.586 * cos(2 * d - m) -
      170.733 * cos(2 * d + n) -
      152.138 * cos(2 * d - m - n);

    return { longitude: normalize(longitude), latitude, distanceKm };
  }

  /** 月球在哪个地点的正上方，以及赤经、距离 */
  static calculateMoonPosition(dateTime: DateTime): MoonPosition {
    const { longitude, latitude, distanceKm } = this.eclipticPosition(dateTime);
    const obliquity = this.obliquity(dateTime);

    const rightAscension = normalize(
      Math.atan2(
        sin(longitude) * cos(obliquity) -
          Math.tan(latitude * RADIANS) * sin(obliquity),
        cos(longitude)
      ) / RADIANS
    );
    const declination =
      Math.asin(
        sin(latitude) * cos(obliquity) +
          cos(latitude) * sin(obliquity) * sin(longitude)
      ) / RADIANS;

    // 与太阳共用同一个恒星时，两者的相对位置才准确
    const sun = SunPositionCalculator.calculateSunPosition(dateTime);
    return {
      declination,
      longitude: MathUtils.normalizeAngle(
        MathUtils.normalizeAngle(rightAscension - sun.rightAscension) +
          sun.longitude
      ),
      rightAscension,
      distanceKm,
    };
  }

  /** 月相：elongation 0 新月、90 上弦、180 满月、270 下弦 */
  static calculatePhase(dateTime: DateTime): MoonPhase {
    const moon = this.eclipticPosition(dateTime);
    const elongation = this.elongation(dateTime);
    const cosSeparation = cos(moon.latitude) * cos(elongation);

    return {
      elongation,
      fraction: (1 - cosSeparation) / 2,
      name: this.phaseName(elongation),
    };
  }

  static phaseName(elongation: number): string {
    const near = (angle: number) =>
      Math.abs(MathUtils.angleDifference(angle, elongation)) <=
      PRINCIPAL_TOLERANCE;

    if (near(0)) return '新月';
    if (near(90)) return '上弦月';
    if (near(180)) return '满月';
    if (near(270)) return '下弦月';
    if (elongation < 90) return '蛾眉月';
    if (elongation < 180) return '盈凸月';
    if (elongation < 270) return '亏凸月';
    return '残月';
  }

  /** 从 from 起 days 天内的新月和满月（可加上弦、下弦），按时间排序 */
  static findPhases(
    from: DateTime,
    days: number,
    includeQuarters = false
  ): MoonPhaseMark[] {
    const marks: MoonPhaseMark[] = [];
    const targets = PRINCIPAL_PHASES.filter(
      ({ id }) => includeQuarters || id === 'new' || id === 'full'
    );
    // 与目标相位的差，过零即到达；每天约增加 12°，按天扫描不会漏
    const gap = (time: DateTime, angle: number) =>
      MathUtils.angleDifference(angle, this.elongation(time));

    let previous = from;
    for (let day = 1; day <= days; day++) {
      const next = from.plus({ days: day });
      for (const { id, label, angle } of targets) {
        const before = gap(previous, angle);
        const after = gap(next, angle);
        if (before >= 0 || after < 0 || after - before > 90) continue;
        marks.push({
          id,
          label,
          time: this.bisect(previous, next, time => gap(time, angle)),
        });
      }
      previous = next;
    }
    return marks;
  }

  /**
   * 当地当天（dateTime 所在时区的日期）的月出月落。
   * 月亮每天晚约 50 分钟，所以某天可能没有月出或没有月落，此时为 null。
   */
  static moonTimesFor(
    dateTime: DateTime,
    latitude: number,
    longitude: number
  ): { rise: DateTime | null; set: DateTime | null } {
    const start = dateTime.startOf('day');
    const end = start.plus({ days: 1 });
    const altitude = (time: DateTime) =>
      this.altitudeAboveHorizon(time, latitude, longitude);

    let rise: DateTime | null = null;
    let set: DateTime | null = null;
    let previous = start;
    let previousAltitude = altitude(start);
    while (previous < end) {
      const next = DateTime.min(previous.plus({ minutes: 20 }), end);
      const nextAltitude = altitude(next);
      if (previousAltitude < 0 && nextAltitude >= 0) {
        rise ??= this.bisect(previous, next, altitude);
      } else if (previousAltitude >= 0 && nextAltitude < 0) {
        set ??= this.bisect(previous, next, time => -altitude(time));
      }
      previous = next;
      previousAltitude = nextAltitude;
    }
    return { rise, set };
  }

  /**
   * 月面上缘相对地平线的高度（度），大于 0 即已升起。
   * 含大气折射、月球视半径和视差；视差约 1°，不能省。
   */
  private static altitudeAboveHorizon(
    dateTime: DateTime,
    latitude: number,
    longitude: number
  ): number {
    const moon = this.calculateMoonPosition(dateTime);
    const sinAltitude =
      sin(latitude) * sin(moon.declination) +
      cos(latitude) *
        cos(moon.declination) *
        cos(longitude - moon.longitude);
    const altitude =
      Math.asin(MathUtils.clamp(sinAltitude, -1, 1)) / RADIANS;
    const parallax = Math.asin(EARTH_RADIUS_KM / moon.distanceKm) / RADIANS;
    return altitude - (0.7275 * parallax - 0.5667);
  }

  /** 月球与太阳的黄经差，[0, 360) */
  private static elongation(dateTime: DateTime): number {
    const sun = SunPositionCalculator.calculateSunPosition(dateTime);
    const sunLongitude =
      Math.atan2(
        sin(sun.rightAscension),
        cos(sun.rightAscension) * cos(this.obliquity(dateTime))
      ) / RADIANS;
    return normalize(this.eclipticPosition(dateTime).longitude - sunLongitude);
  }

  private static obliquity(dateTime: DateTime): number {
    const centuries =
      (dateTime.toMillis() / 86400000 +
        2440587.5 -
        ASTRONOMICAL_CONSTANTS.JULIAN_DAY_J2000) /
      36525;
    return 23.4392911 - 0.0130042 * centuries;
  }

  /** 在 [from, to] 内找 value 由负变正的时刻，精确到秒级 */
  private static bisect(
    from: DateTime,
    to: DateTime,
    value: (time: DateTime) => number
  ): DateTime {
    let low = from.toMillis();
    let high = to.toMillis();
    while (high - low > 1000) {
      const middle = (low + high) / 2;
      if (value(DateTime.fromMillis(middle, { zone: from.zone })) < 0) {
        low = middle;
      } else {
        high = middle;
      }
    }
    return DateTime.fromMillis(high, { zone: from.zone });
  }
}

/**
 * 月面受光部分的轮廓（SVG path），北半球视角、北在上：盈月亮右边，亏月亮左边。
 * SVG 图标和 2D 地图的画布共用。
 */
export const moonLitPath = (
  x: number,
  y: number,
  radius: number,
  elongation: number
): string => {
  const waxing = elongation <= 180;
  // 明暗界线是半个椭圆，半宽随相位从 r（新月）缩到 0（弦月）再到 r（满月）
  const terminator = Math.abs(cos(elongation)) * radius;
  const gibbous = elongation > 90 && elongation < 270;
  const top = `${x} ${y - radius}`;
  const bottom = `${x} ${y + radius}`;
  const outerSweep = waxing ? 1 : 0;
  const innerSweep = gibbous === waxing ? 1 : 0;
  return (
    `M${top}A${radius} ${radius} 0 0 ${outerSweep} ${bottom}` +
    `A${terminator} ${radius} 0 0 ${innerSweep} ${top}Z`
  );
};
