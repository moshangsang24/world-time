import { describe, expect, it } from 'vitest';
import {
  PRESETS,
  SHOT_KINDS,
  isMoonShot,
  playlist,
  presetConfig,
  sanitizeConfig,
} from './config';
import { findSunEvents, nextKind } from './director';
import { activeConfig } from '@store/ambientStore';

describe('锁屏配置', () => {
  it('预设本身都能通过校验', () => {
    PRESETS.forEach(({ config }) =>
      expect(sanitizeConfig(config)).toEqual(config)
    );
  });

  it('坏数据逐项退回默认，好的保留', () => {
    const fixed = sanitizeConfig({
      shots: ['far', 'nope'],
      night: 3,
      brightness: 9,
      nightBrightness: 'x',
      clock: 'serif',
      show: [],
    });
    expect(fixed.shots).toEqual(['far']);
    expect(fixed.night).toBe('moon');
    expect(fixed.brightness).toBe(1);
    expect(fixed.nightBrightness).toBe(0.7);
    expect(fixed.clock).toBe('serif');
    expect(fixed.show).toEqual([]);
    expect(sanitizeConfig(null)).toEqual(presetConfig('documentary'));
    expect(sanitizeConfig({ shots: [] }).shots.length).toBeGreaterThan(0);
  });

  it('选了"我的风格"但没有存过时用默认', () => {
    expect(activeConfig({ style: 'custom', custom: null })).toEqual(
      presetConfig('documentary')
    );
  });
});

describe('播放列表', () => {
  const shots = [...SHOT_KINDS];

  it('只放月亮：白天地球，晚上月亮', () => {
    expect(playlist({ shots, night: 'moon' }, false).some(isMoonShot)).toBe(
      false
    );
    expect(playlist({ shots, night: 'moon' }, true)).toEqual([
      'moon',
      'earthrise',
    ]);
  });

  it('混着放：白天地球，晚上全部', () => {
    expect(playlist({ shots, night: 'mix' }, false)).toHaveLength(4);
    expect(playlist({ shots, night: 'mix' }, true)).toHaveLength(6);
  });

  it('没有合适的镜头时用勾选的，不会空着', () => {
    expect(playlist({ shots: ['far'], night: 'moon' }, true)).toEqual(['far']);
    expect(playlist({ shots: ['moon'], night: 'moon' }, false)).toEqual([
      'moon',
    ]);
    expect(playlist({ shots: [], night: 'same' }, true)).toEqual(['far']);
  });

  it('依次轮流，当前镜头不在列表里时从头开始', () => {
    expect(nextKind(['far', 'city'], 'far')).toBe('city');
    expect(nextKind(['far', 'city'], 'city')).toBe('far');
    expect(nextKind(['far', 'city'], 'moon')).toBe('far');
    expect(nextKind(['far', 'city'], null)).toBe('far');
  });
});

describe('日出日落', () => {
  it('只报昼夜刚变的城市，新加的城市不算', () => {
    const before = new Map([
      ['a', true],
      ['b', false],
      ['c', true],
    ]);
    expect(
      findSunEvents(before, [
        { id: 'a', isDaytime: false },
        { id: 'b', isDaytime: true },
        { id: 'c', isDaytime: true },
        { id: 'd', isDaytime: true },
      ])
    ).toEqual([
      { type: 'sunset', cityId: 'a' },
      { type: 'sunrise', cityId: 'b' },
    ]);
  });
});

