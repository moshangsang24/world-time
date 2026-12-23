import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { SunPositionCalculator } from '@utils/sunCalculations';
import { skyColor } from './skyColor';
import {
  describeShift,
  formatDayLength,
  hourTicks,
  sampleAltitudes,
} from './timelineMath';

const LA = 'America/Los_Angeles';

describe('sampleAltitudes', () => {
  it.each(['2026-03-20T12:00', '2026-06-21T03:00', '2026-12-23T14:20'])(
    '%s 插值结果与逐点精确计算相差不到 0.02°',
    iso => {
      const center = DateTime.fromISO(iso, { zone: LA });
      const samples = sampleAltitudes(center, 30, 61, 34.05, -118.24);

      samples.forEach((altitude, index) => {
        const exact = SunPositionCalculator.calculateSunAltitude(
          34.05,
          -118.24,
          center.plus({ minutes: (index - 30) * 30 })
        );
        expect(Math.abs(altitude - exact)).toBeLessThan(0.02);
      });
    }
  );
});

describe('skyColor', () => {
  it('超出两端取端点颜色，正午偏蓝，日出偏暖', () => {
    expect(skyColor(-60)).toEqual(skyColor(-18));
    expect(skyColor(80)).toEqual(skyColor(35));
    const [noonRed, , noonBlue] = skyColor(50);
    expect(noonBlue).toBeGreaterThan(noonRed);
    const [dawnRed, , dawnBlue] = skyColor(0);
    expect(dawnRed).toBeGreaterThan(dawnBlue);
  });
});

describe('hourTicks', () => {
  it('半小时时区的刻度落在当地整点', () => {
    const center = DateTime.fromISO('2026-12-23T14:20', { zone: 'Asia/Kolkata' });
    const ticks = hourTicks(center, 12);

    expect(ticks.every(({ time }) => time.minute === 0)).toBe(true);
    expect(ticks.find(({ time }) => time.hour === 15)?.position).toBeCloseTo(
      40 / 60,
      6
    );
  });

  it('夏令时开始那天跳过 2 点，间距仍是 1 小时', () => {
    const center = DateTime.fromISO('2026-03-08T04:00', { zone: LA });
    const ticks = hourTicks(center, 12);
    const hours = ticks.map(({ time }) => time.hour);

    expect(hours).toContain(1);
    expect(hours).not.toContain(2);
    for (let i = 1; i < ticks.length; i++) {
      expect(ticks[i].position - ticks[i - 1].position).toBeCloseTo(1, 6);
    }
  });
});

describe('describeShift', () => {
  const now = DateTime.fromISO('2026-12-23T12:00', { zone: LA });

  it('早晚、天、小时、分钟', () => {
    expect(describeShift(now, now)).toBeNull();
    expect(describeShift(now.plus({ hours: 11 }), now)).toBe('比现在晚 11 小时');
    expect(describeShift(now.minus({ minutes: 95 }), now)).toBe(
      '比现在早 1 小时 35 分钟'
    );
  });

  it('跨夏令时按日历天算', () => {
    expect(describeShift(now.plus({ days: 180 }), now)).toBe('比现在晚 180 天');
  });

  it('按小时取整', () => {
    expect(
      describeShift(now.plus({ days: 8, hours: 2, minutes: 40 }), now, 'hour')
    ).toBe('比现在晚 8 天 3 小时');
    expect(describeShift(now.plus({ minutes: 20 }), now, 'hour')).toBeNull();
  });

  it('不会出现 60 分钟', () => {
    expect(describeShift(now.plus({ minutes: 59, seconds: 50 }), now)).toBe(
      '比现在晚 1 小时'
    );
  });
});

describe('昼长', () => {
  const lengthAt = (latitude: number, iso: string) =>
    SunPositionCalculator.dayLengthHours(
      latitude,
      SunPositionCalculator.calculateSunPosition(DateTime.fromISO(iso))
    );

  it('与日出日落之差一致', () => {
    const time = DateTime.fromISO('2026-12-23T12:00', { zone: LA });
    const { sunrise, sunset } = SunPositionCalculator.sunTimesFor(
      time,
      34.05,
      -118.24
    );
    expect(lengthAt(34.05, '2026-12-23T12:00-08:00')).toBeCloseTo(
      sunset!.diff(sunrise!, 'hours').hours,
      1
    );
  });

  it('极昼极夜', () => {
    expect(formatDayLength(lengthAt(78, '2026-06-21T12:00Z'))).toBe('极昼');
    expect(formatDayLength(lengthAt(78, '2026-12-21T12:00Z'))).toBe('极夜');
    expect(formatDayLength(9.8834)).toBe('昼长 9 小时 53 分');
  });
});
