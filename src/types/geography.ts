import type { DateTime } from 'luxon';

export interface Coordinates {
  latitude: number;
  longitude: number;
}

// 所有角度单位为度；经度东正西负
export interface SunPosition {
  declination: number; // 太阳赤纬 = 直射点纬度
  longitude: number; // 直射点经度，[-180, 180)
  rightAscension: number; // 赤经，[0, 360)
  equationOfTime: number; // 均时差（分钟）
}

export interface DayNightBoundary {
  points: Array<{ lat: number; lng: number }>;
  sunLongitude: number;
  isDaylight: (lat: number, lng: number) => boolean;
}

export interface SunlightData {
  sunPosition: SunPosition;
  dayNightBoundary: DayNightBoundary;
  sunriseTime: Date;
  sunsetTime: Date;
  solarNoon: Date;
}

/** 二分二至 */
export interface SeasonMark {
  id: 'march-equinox' | 'june-solstice' | 'september-equinox' | 'december-solstice';
  label: string;
  days: number; // 距参考时刻的整天数
}

/** 所有角度单位为度；经度东正西负 */
export interface MoonPosition {
  declination: number; // 赤纬 = 月下点纬度
  longitude: number; // 月下点经度
  rightAscension: number; // 赤经，[0, 360)
  distanceKm: number; // 地心距离
}

export interface MoonPhase {
  elongation: number; // 0 新月，90 上弦，180 满月，270 下弦
  fraction: number; // 亮面比例，0–1
  name: string;
}

export interface MoonPhaseMark {
  id: 'new' | 'first-quarter' | 'full' | 'last-quarter';
  label: string;
  time: DateTime;
}
