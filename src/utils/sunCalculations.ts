import { DateTime } from 'luxon';
import * as SunCalc from 'suncalc';
import { ASTRONOMICAL_CONSTANTS } from '@data/constants';
import type { SunPosition, DayNightBoundary, SunlightData, SeasonMark } from '@/types/geography';

/**
 * 太阳位置计算工具类
 *
 * 公式来自 NOAA Solar Calculator（Meeus 简化算法），精度约 0.01°。
 * 约定：所有角度的入参和返回值都是**度**；经度东正西负，范围 [-180, 180]。
 */
export class SunPositionCalculator {
  /**
   * 计算指定时刻的太阳直射点（赤纬 = 直射点纬度，longitude = 直射点经度）
   */
  static calculateSunPosition(dateTime: DateTime): SunPosition {
    const jd = this.getJulianDay(dateTime);
    const centuries = (jd - ASTRONOMICAL_CONSTANTS.JULIAN_DAY_J2000) / 36525.0;

    // 太阳几何平黄经 L0
    const geomMeanLongSun = this.normalizeDegrees(
      280.46646 + centuries * (36000.76983 + centuries * 0.0003032)
    );

    // 太阳平近点角 M
    const geomMeanAnomSun =
      357.52911 + centuries * (35999.05029 - 0.0001537 * centuries);

    // 地球轨道偏心率 e
    const eccentEarth =
      0.016708634 - centuries * (0.000042037 + 0.0000001267 * centuries);

    // 太阳中心方程
    const meanAnomRad = this.toRadians(geomMeanAnomSun);
    const sunEq =
      Math.sin(meanAnomRad) *
        (1.914602 - centuries * (0.004817 + 0.000014 * centuries)) +
      Math.sin(2 * meanAnomRad) * (0.019993 - 0.000101 * centuries) +
      Math.sin(3 * meanAnomRad) * 0.000289;

    // 太阳真黄经与视黄经（视黄经含章动和光行差修正）
    const sunTrueLong = geomMeanLongSun + sunEq;
    const omega = this.toRadians(125.04 - 1934.136 * centuries);
    const sunAppLong = sunTrueLong - 0.00569 - 0.00478 * Math.sin(omega);

    // 黄赤交角（含章动修正）
    const meanObliq =
      23 +
      (26 +
        (21.448 -
          centuries *
            (46.815 + centuries * (0.00059 - centuries * 0.001813))) /
          60) /
        60;
    const obliqCorr = meanObliq + 0.00256 * Math.cos(omega);

    // 赤纬：也就是直射点纬度
    const declination = this.toDegrees(
      Math.asin(
        Math.sin(this.toRadians(obliqCorr)) *
          Math.sin(this.toRadians(sunAppLong))
      )
    );

    // 均时差（分钟）：真太阳时 - 平太阳时
    const y = Math.tan(this.toRadians(obliqCorr / 2)) ** 2;
    const meanLongRad = this.toRadians(geomMeanLongSun);
    const equationOfTime =
      4 *
      this.toDegrees(
        y * Math.sin(2 * meanLongRad) -
          2 * eccentEarth * Math.sin(meanAnomRad) +
          4 * eccentEarth * y * Math.sin(meanAnomRad) * Math.cos(2 * meanLongRad) -
          0.5 * y * y * Math.sin(4 * meanLongRad) -
          1.25 * eccentEarth * eccentEarth * Math.sin(2 * meanAnomRad)
      );

    // 直射点经度：真太阳时为正午的那条经线。
    // 地球每分钟自转 0.25°，UTC 正午时直射点在 0° 附近，之后向西移动。
    const utc = dateTime.toUTC();
    const utcMinutes =
      utc.hour * 60 + utc.minute + utc.second / 60 + utc.millisecond / 60000;
    const longitude = this.normalizeLongitude(
      -(utcMinutes + equationOfTime - 720) / 4
    );

    return {
      declination,
      longitude,
      rightAscension: this.calculateRightAscension(sunAppLong, obliqCorr),
      equationOfTime,
    };
  }

  /**
   * 计算晨昏线（太阳几何高度角为 0° 的大圆），按经度每 2° 采样。
   *
   * 由 sinφ·sinδ + cosφ·cosδ·cosH = 0 得 tanφ = -cosH / tanδ。
   * 这里必须用 atan 而不是 atan2：纬度只能落在 [-90°, 90°]。
   */
  static calculateDayNightBoundary(sunPosition: SunPosition): DayNightBoundary {
    const points: Array<{ lat: number; lng: number }> = [];
    const { longitude } = sunPosition;

    // 春秋分时 δ→0，晨昏线退化为两条经线；钳到一个极小值避免除零，
    // 此时算出的线在极点附近几乎竖直，仍然是正确的形状。
    const minDeclination = 0.01;
    const declination =
      Math.abs(sunPosition.declination) < minDeclination
        ? sunPosition.declination < 0
          ? -minDeclination
          : minDeclination
        : sunPosition.declination;
    const tanDeclination = Math.tan(this.toRadians(declination));

    for (let lng = -180; lng <= 180; lng += 2) {
      const hourAngle = this.toRadians(lng - longitude);
      const lat = this.toDegrees(
        Math.atan(-Math.cos(hourAngle) / tanDeclination)
      );
      points.push({ lat, lng });
    }

    return {
      points,
      sunLongitude: longitude,
      isDaylight: (lat: number, lng: number) => {
        return this.isDaylight(lat, lng, sunPosition);
      },
    };
  }

  /**
   * 获取完整的太阳光照数据（日出日落来自 SunCalc）
   */
  static calculateSunlightData(
    dateTime: DateTime,
    latitude = 0,
    longitude = 0
  ): SunlightData {
    const sunPosition = this.calculateSunPosition(dateTime);
    const dayNightBoundary = this.calculateDayNightBoundary(sunPosition);
    const sunTimes = SunCalc.getTimes(dateTime.toJSDate(), latitude, longitude);

    return {
      sunPosition,
      dayNightBoundary,
      sunriseTime: sunTimes.sunrise,
      sunsetTime: sunTimes.sunset,
      solarNoon: sunTimes.solarNoon,
    };
  }

  /**
   * 某地当天的日出日落（当天 = 该时刻在 dateTime 所在时区的日期）。
   * 极昼 / 极夜时日出日落为 null，polar 给出是哪一种。
   */
  static sunTimesFor(
    dateTime: DateTime,
    latitude: number,
    longitude: number
  ): {
    sunrise: DateTime | null;
    sunset: DateTime | null;
    polar: 'day' | 'night' | null;
  } {
    // 取当地正午作为参考时刻，SunCalc 会返回离它最近的那次日出日落
    const noon = dateTime.set({ hour: 12, minute: 0, second: 0, millisecond: 0 });
    const times = SunCalc.getTimes(noon.toJSDate(), latitude, longitude);
    const toLocal = (date: Date) =>
      Number.isNaN(date.getTime())
        ? null
        : DateTime.fromJSDate(date).setZone(dateTime.zone);

    const sunrise = toLocal(times.sunrise);
    const sunset = toLocal(times.sunset);
    if (sunrise && sunset) {
      return { sunrise, sunset, polar: null };
    }

    const noonAltitude = this.altitudeAt(
      latitude,
      longitude,
      this.calculateSunPosition(noon)
    );
    return {
      sunrise: null,
      sunset: null,
      polar: noonAltitude > 0 ? 'day' : 'night',
    };
  }

  /**
   * 给定直射点，计算某地的太阳几何高度角（度，未做大气折射修正）
   */
  static altitudeAt(
    latitude: number,
    longitude: number,
    sunPosition: SunPosition
  ): number {
    const decRad = this.toRadians(sunPosition.declination);
    const latRad = this.toRadians(latitude);
    const haRad = this.toRadians(longitude - sunPosition.longitude);

    const sinAltitude =
      Math.sin(decRad) * Math.sin(latRad) +
      Math.cos(decRad) * Math.cos(latRad) * Math.cos(haRad);

    return this.toDegrees(Math.asin(Math.max(-1, Math.min(1, sinAltitude))));
  }

  /**
   * 判断指定坐标是否为白昼
   */
  static isDaylight(
    latitude: number,
    longitude: number,
    sunPosition: SunPosition
  ): boolean {
    // 考虑大气折射和太阳视半径，高度角大于 -0.833° 时为白昼
    return (
      this.altitudeAt(latitude, longitude, sunPosition) >
      -ASTRONOMICAL_CONSTANTS.ATMOSPHERIC_REFRACTION
    );
  }

  /**
   * 计算指定位置、指定时刻的太阳高度角
   */
  static calculateSunAltitude(
    latitude: number,
    longitude: number,
    dateTime: DateTime
  ): number {
    return this.altitudeAt(
      latitude,
      longitude,
      this.calculateSunPosition(dateTime)
    );
  }

  /**
   * 某条经线上的真太阳时（小时，[0, 24)）：太阳在正南 / 正北时为 12。
   */
  static solarTimeAt(longitude: number, sunPosition: SunPosition): number {
    const hours = 12 + (longitude - sunPosition.longitude) / 15;
    return ((hours % 24) + 24) % 24;
  }

  /**
   * 真太阳时比当地钟表快多少分钟（负数为慢），范围 [-720, 720)。
   * 差值来自时区取整、夏令时和均时差。
   */
  static solarMinusClock(
    cityTime: DateTime,
    longitude: number,
    sunPosition: SunPosition
  ): number {
    const clockMinutes =
      cityTime.hour * 60 + cityTime.minute + cityTime.second / 60;
    const difference =
      this.solarTimeAt(longitude, sunPosition) * 60 - clockMinutes;
    return ((((difference + 720) % 1440) + 1440) % 1440) - 720;
  }

  /**
   * 某纬度当天的昼长（小时），日出日落按高度角 -0.833° 计；极昼 24，极夜 0。
   */
  static dayLengthHours(latitude: number, sunPosition: SunPosition): number {
    const lat = this.toRadians(latitude);
    const dec = this.toRadians(sunPosition.declination);
    const threshold = this.toRadians(
      -ASTRONOMICAL_CONSTANTS.ATMOSPHERIC_REFRACTION
    );
    const cosHourAngle =
      (Math.sin(threshold) - Math.sin(lat) * Math.sin(dec)) /
      (Math.cos(lat) * Math.cos(dec));

    if (cosHourAngle <= -1) return 24;
    if (cosHourAngle >= 1) return 0;
    return (2 * this.toDegrees(Math.acos(cosHourAngle))) / 15;
  }

  /**
   * dateTime 前后半年内的二分二至，days 是距 dateTime 的整天数（按时间先后排序）。
   * 用赤纬的极值和过零点来找，精确到天。
   */
  static findSeasonMarks(dateTime: DateTime, limitDays: number): SeasonMark[] {
    const declinations: Array<{ days: number; value: number }> = [];
    for (let days = -limitDays; days <= limitDays; days++) {
      declinations.push({
        days,
        value: this.calculateSunPosition(dateTime.plus({ days })).declination,
      });
    }

    const marks: SeasonMark[] = [];
    const highest = declinations.reduce((a, b) => (b.value > a.value ? b : a));
    const lowest = declinations.reduce((a, b) => (b.value < a.value ? b : a));
    marks.push({ id: 'june-solstice', label: '夏至', days: highest.days });
    marks.push({ id: 'december-solstice', label: '冬至', days: lowest.days });

    // 过零点取两侧赤纬更接近 0 的那天；窗口两端可能各有一次，取离今天近的
    const nearest = new Map<string, SeasonMark>();
    for (let i = 1; i < declinations.length; i++) {
      const before = declinations[i - 1];
      const after = declinations[i];
      if (before.value < 0 === after.value < 0) continue;

      const { days } =
        Math.abs(before.value) < Math.abs(after.value) ? before : after;
      const mark: SeasonMark =
        after.value > before.value
          ? { id: 'march-equinox', label: '春分', days }
          : { id: 'september-equinox', label: '秋分', days };
      const existing = nearest.get(mark.id);
      if (!existing || Math.abs(days) < Math.abs(existing.days)) {
        nearest.set(mark.id, mark);
      }
    }
    marks.push(...nearest.values());

    return marks.sort((a, b) => a.days - b.days);
  }

  // 私有辅助方法

  private static getJulianDay(dateTime: DateTime): number {
    return dateTime.toMillis() / 86400000 + 2440587.5;
  }

  private static toRadians(degrees: number): number {
    return degrees * ASTRONOMICAL_CONSTANTS.DEGREES_TO_RADIANS;
  }

  private static toDegrees(radians: number): number {
    return radians * ASTRONOMICAL_CONSTANTS.RADIANS_TO_DEGREES;
  }

  /** 归一化到 [0, 360) */
  private static normalizeDegrees(degrees: number): number {
    return ((degrees % 360) + 360) % 360;
  }

  /** 归一化到 [-180, 180) */
  private static normalizeLongitude(longitude: number): number {
    return this.normalizeDegrees(longitude + 180) - 180;
  }

  private static calculateRightAscension(
    sunAppLong: number,
    obliqCorr: number
  ): number {
    const ra = Math.atan2(
      Math.cos(this.toRadians(obliqCorr)) * Math.sin(this.toRadians(sunAppLong)),
      Math.cos(this.toRadians(sunAppLong))
    );
    return this.normalizeDegrees(this.toDegrees(ra));
  }
}
