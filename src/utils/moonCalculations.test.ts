import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { MoonCalculator, moonLitPath } from './moonCalculations';
import { SunPositionCalculator } from './sunCalculations';

const utc = (iso: string) => DateTime.fromISO(iso, { zone: 'utc' });

describe('月球位置', () => {
  it('与 Meeus《天文算法》例 47.a 一致', () => {
    // 1992-04-12 0h（力学时，比 UTC 快约 59 秒）
    const time = utc('1992-04-11T23:59:01Z');
    const ecliptic = MoonCalculator.eclipticPosition(time);
    const moon = MoonCalculator.calculateMoonPosition(time);

    expect(Math.abs(ecliptic.longitude - 133.1627)).toBeLessThan(0.1);
    expect(Math.abs(ecliptic.latitude - -3.2291)).toBeLessThan(0.05);
    expect(Math.abs(ecliptic.distanceKm - 368409.7)).toBeLessThan(300);
    expect(Math.abs(moon.rightAscension - 134.6885)).toBeLessThan(0.1);
    expect(Math.abs(moon.declination - 13.7684)).toBeLessThan(0.1);
  });

  it('2024-04-08 日全食食甚时，月下点与太阳直射点几乎重合', () => {
    const time = utc('2024-04-08T18:17:00Z');
    const moon = MoonCalculator.calculateMoonPosition(time);
    const sun = SunPositionCalculator.calculateSunPosition(time);

    expect(Math.abs(moon.longitude - sun.longitude)).toBeLessThan(0.5);
    expect(Math.abs(moon.declination - sun.declination)).toBeLessThan(0.5);
  });
});

describe('月相', () => {
  // 公布的新月 / 满月时刻（UTC），多数是日食、月食当天
  it.each([
    ['new', '2000-01-06T18:14:00Z'],
    ['new', '2024-04-08T18:21:00Z'],
    ['full', '2025-03-14T06:55:00Z'],
    ['full', '2025-09-07T18:09:00Z'],
    ['new', '2026-08-12T17:37:00Z'],
  ])('%s %s 误差在 20 分钟内', (id, iso) => {
    const expected = utc(iso);
    const mark = MoonCalculator.findPhases(expected.minus({ days: 3 }), 6).find(
      item => item.id === id
    );
    expect(
      Math.abs(mark!.time.diff(expected, 'minutes').minutes)
    ).toBeLessThan(20);
  });

  it('一年内新月和满月各 12 或 13 次，交替出现', () => {
    const marks = MoonCalculator.findPhases(utc('2026-06-22T12:00:00Z'), 366);
    expect(marks.length).toBeGreaterThanOrEqual(24);
    expect(marks.length).toBeLessThanOrEqual(26);
    for (let i = 1; i < marks.length; i++) {
      expect(marks[i].id).not.toBe(marks[i - 1].id);
      const gap = marks[i].time.diff(marks[i - 1].time, 'days').days;
      expect(gap).toBeGreaterThan(13);
      expect(gap).toBeLessThan(16);
    }
  });

  it('加上弦下弦后，四个月相按顺序循环，间隔 6–9 天', () => {
    const marks = MoonCalculator.findPhases(
      utc('2026-12-01T00:00:00Z'),
      90,
      true
    );
    const order = ['new', 'first-quarter', 'full', 'last-quarter'];
    for (let i = 1; i < marks.length; i++) {
      const previous = order.indexOf(marks[i - 1].id);
      expect(marks[i].id).toBe(order[(previous + 1) % 4]);
      const gap = marks[i].time.diff(marks[i - 1].time, 'days').days;
      expect(gap).toBeGreaterThan(6);
      expect(gap).toBeLessThan(9);
    }
  });

  it('亮面比例和名称', () => {
    const full = MoonCalculator.calculatePhase(utc('2025-09-07T18:09:00Z'));
    expect(full.name).toBe('满月');
    expect(full.fraction).toBeGreaterThan(0.995);
    expect(MoonCalculator.phaseName(45)).toBe('蛾眉月');
    expect(MoonCalculator.phaseName(92)).toBe('上弦月');
    expect(MoonCalculator.phaseName(135)).toBe('盈凸月');
    expect(MoonCalculator.phaseName(225)).toBe('亏凸月');
    expect(MoonCalculator.phaseName(355)).toBe('新月');
    expect(MoonCalculator.phaseName(315)).toBe('残月');
  });
});

describe('月出月落', () => {
  it('满月在日落前后升起、日出前后落下', () => {
    const day = DateTime.fromISO('2026-12-23T12:00', {
      zone: 'America/Los_Angeles',
    });
    const moon = MoonCalculator.moonTimesFor(day, 34.05, -118.24);
    const sun = SunPositionCalculator.sunTimesFor(day, 34.05, -118.24);

    expect(
      Math.abs(moon.rise!.diff(sun.sunset!, 'minutes').minutes)
    ).toBeLessThan(60);
    expect(
      Math.abs(moon.set!.diff(sun.sunrise!, 'minutes').minutes)
    ).toBeLessThan(60);
  });

  it('月出逐日推迟，一个月里恰有一天没有月出', () => {
    const start = DateTime.fromISO('2026-12-01T12:00', {
      zone: 'America/Los_Angeles',
    });
    const rises = Array.from({ length: 29 }, (_, i) =>
      MoonCalculator.moonTimesFor(start.plus({ days: i }), 34.05, -118.24)
    ).filter(times => times.rise !== null);
    expect(rises.length).toBeGreaterThanOrEqual(27);
    expect(rises.length).toBeLessThanOrEqual(28);
  });
});

describe('moonLitPath', () => {
  it('盈月亮在右侧，亏月亮在左侧', () => {
    // 外缘圆弧的方向：1 为顺时针，即走右边
    expect(moonLitPath(10, 10, 5, 60)).toContain('A5 5 0 0 1 10 15');
    expect(moonLitPath(10, 10, 5, 300)).toContain('A5 5 0 0 0 10 15');
  });
});
