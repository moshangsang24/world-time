import { describe, expect, it } from 'vitest';
import {
  PRESETS,
  advanceSurface,
  describePrecipitation,
  forcingOf,
  formatHour,
  settledSurface,
  type Weather,
} from './climate';
import { FrostGrowth, type FrostSegment } from './frost';
import { createRandom } from './math';
import { Traffic, bustle } from './traffic';
import { BEAD_STRIDE, GlassWater, SWEEP_STRIDE } from './water';
import { StreetView } from '../scene/street';
import { paletteFor } from '../scene/palette';

const weather = (change: Partial<Weather>): Weather => ({
  temperature: 12,
  precipitation: 0.6,
  hour: 20,
  ...change,
});

describe('天气的因果', () => {
  it('降温时雨逐渐变成雪，总量不变', () => {
    const warm = forcingOf(weather({ temperature: 10 }));
    const zero = forcingOf(weather({ temperature: 0.8 }));
    const cold = forcingOf(weather({ temperature: -5 }));
    expect(warm.snow).toBe(0);
    expect(cold.rain).toBe(0);
    expect(zero.rain).toBeGreaterThan(0.05);
    expect(zero.snow).toBeGreaterThan(0.05);
    [warm, zero, cold].forEach(({ rain, snow }) =>
      expect(rain + snow).toBeCloseTo(0.6)
    );
    expect(describePrecipitation(weather({ temperature: 0.8 }))).toBe('雨夹雪');
    expect(describePrecipitation(weather({ precipitation: 0 }))).toBe('停了');
  });

  it('5 度左右雾最重，零下才结冰花，打雷要又热又大雨', () => {
    const at = (temperature: number, precipitation = 0) =>
      forcingOf(weather({ temperature, precipitation }));
    expect(at(5).fogCenter).toBeGreaterThan(0.95);
    expect(at(18).fogCenter).toBeLessThan(0.1);
    expect(at(-10).fogCenter).toBeLessThan(0.05);
    expect(at(1).frost).toBe(0);
    expect(at(-9).frost).toBe(1);
    expect(at(19, 0.95).thunder).toBe(true);
    expect(at(-5, 0.95).thunder).toBe(false);
  });

  it('变化要时间：先后顺序对，最后停在该停的地方', () => {
    const cold = weather({ temperature: -8 });
    let surface = settledSurface(weather({}));
    expect(surface.wet).toBe(1);
    surface = advanceSurface(surface, cold, 1);
    expect(surface.frost).toBeGreaterThan(0);
    expect(surface.frost).toBeLessThan(0.1);
    for (let index = 0; index < 1200; index++) {
      surface = advanceSurface(surface, cold, 0.1);
    }
    expect(surface.frost).toBe(1);
    expect(surface.snowCover).toBe(1);
    // 回暖后都化掉
    for (let index = 0; index < 1500; index++) {
      surface = advanceSurface(surface, weather({ precipitation: 0 }), 0.1);
    }
    expect(surface.frost).toBe(0);
    expect(surface.snowCover).toBe(0);
    expect(surface.wet).toBe(0);
  });

  it('时刻的写法', () => {
    expect(formatHour(0)).toBe('00:00');
    expect(formatHour(19.5)).toBe('19:30');
    expect(formatHour(24)).toBe('00:00');
  });
});

describe('玻璃上的水', () => {
  const rainOn = (glass: GlassWater, seconds: number, rain = 0.7) => {
    for (let index = 0; index < seconds * 20; index++) {
      glass.update(0.05, { rain, snow: 0, fog: 0.4, frozen: false });
    }
  };

  it('下很久也不会越积越多，水滴往下走，不超过上限', () => {
    const glass = new GlassWater(1200, 800, 400, createRandom(1));
    rainOn(glass, 60);
    const beads = glass.allBeads().length / BEAD_STRIDE;
    rainOn(glass, 60);
    const later = glass.allBeads().length / BEAD_STRIDE;
    expect(glass.drops.length).toBeLessThanOrEqual(400);
    expect(glass.drops.length).toBeGreaterThan(80);
    expect(later).toBeGreaterThan(500);
    expect(later / beads).toBeLessThan(1.5);
    expect(glass.takeChanges().tracks.length).toBeGreaterThan(0);
    glass.drops.forEach(drop => {
      expect(Number.isFinite(drop.x + drop.y + drop.r)).toBe(true);
      expect(drop.vy).toBeGreaterThanOrEqual(0);
      expect(drop.r).toBeLessThan(60);
    });
  });

  it('擦过的地方没有水珠，水被推到笔画下沿流下来', () => {
    const glass = new GlassWater(1000, 1000, 400, createRandom(2));
    rainOn(glass, 25);
    glass.takeChanges();
    glass.wipe(200, 400, 700, 400, 20, 1);
    const inside = (x: number, y: number) =>
      x > 210 && x < 690 && Math.abs(y - 400) < 14;
    const beads = glass.allBeads();
    for (let at = 0; at < beads.length; at += BEAD_STRIDE) {
      expect(inside(beads[at], beads[at + 1])).toBe(false);
    }
    const before = glass.drops.length;
    glass.release(700, 400, 20);
    expect(glass.drops.length).toBe(before + 1);
    const drip = glass.drops[glass.drops.length - 1];
    const y = drip.y;
    rainOn(glass, 4, 0);
    expect(drip.y).toBeGreaterThan(y + 20);
  });

  it('同一帧里出现又被扫掉的小水珠不再交出去', () => {
    const glass = new GlassWater(600, 600, 100, createRandom(3));
    rainOn(glass, 10);
    glass.wipe(0, 300, 600, 300, 400, 1);
    const { newBeads, sweeps } = glass.takeChanges();
    expect(newBeads.length).toBe(0);
    expect(sweeps.length % SWEEP_STRIDE).toBe(0);
  });

  it('停雨后会慢慢干', () => {
    const glass = new GlassWater(800, 600, 300, createRandom(4));
    rainOn(glass, 20);
    const wet = glass.allBeads().length;
    for (let index = 0; index < 2400; index++) {
      glass.update(0.05, { rain: 0, snow: 0, fog: 0, frozen: false });
    }
    expect(glass.allBeads().length).toBeLessThan(wet * 0.2);
    expect(glass.drops.length).toBe(0);
  });
});

describe('冰花', () => {
  it('同一个种子长出同样的冰花，会停下来，都在玻璃里', () => {
    const grow = () => {
      const segments: FrostSegment[] = [];
      const frost = new FrostGrowth(700, 450, createRandom(9));
      let steps = 0;
      while (!frost.done) {
        frost.grow(segment => segments.push(segment));
        expect(++steps).toBeLessThan(500);
      }
      return segments;
    };
    const first = grow();
    expect(grow()).toEqual(first);
    expect(first.length).toBeGreaterThan(5000);
    let birth = 0;
    let bad = 0;
    for (const segment of first) {
      if (segment.birth < birth) bad++;
      birth = segment.birth;
      if (segment.x1 < 0 || segment.x1 >= 700) bad++;
      if (segment.y1 < 0 || segment.y1 >= 450) bad++;
    }
    expect(bad).toBe(0);
    // 从窗边往里长：先出生的靠边
    const depth = ({ x1, y1 }: FrostSegment) =>
      Math.min(x1, 700 - x1, y1, 450 - y1);
    const mean = (list: FrostSegment[]) =>
      list.reduce((sum, item) => sum + depth(item), 0) / list.length;
    expect(mean(first.slice(0, 500))).toBeLessThan(mean(first.slice(-500)));
  });
});

describe('街道', () => {
  it('车和人一直有进有出，不会堆积', () => {
    const traffic = new Traffic(createRandom(5));
    for (let index = 0; index < 6000; index++) traffic.update(0.1, 18);
    expect(traffic.cars.length).toBeGreaterThan(0);
    expect(traffic.cars.length).toBeLessThan(12);
    expect(traffic.walkers.length).toBeLessThanOrEqual(12);
    expect(bustle(3)).toBeLessThan(bustle(18));
    expect(bustle(24)).toBeGreaterThan(0);
  });

  it('透视：远处收向地平线', () => {
    const view = new StreetView(1000, 600);
    const [, near] = view.at(0, 0, 10);
    const [, far] = view.at(0, 0, 1000);
    expect(near).toBeGreaterThan(far);
    expect(far).toBeCloseTo(view.horizon, -1);
  });

  it('任何时刻的配色都有效，夜里亮灯、白天熄灯', () => {
    for (let hour = 0; hour <= 24; hour += 0.25) {
      const palette = paletteFor({ hour, overcast: 0.5, snowCover: 0.5, wet: 0 });
      [...palette.sky, palette.haze, palette.roadNear].flat().forEach(value => {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(255);
      });
    }
    const at = (hour: number) =>
      paletteFor({ hour, overcast: 0, snowCover: 0, wet: 0 });
    expect(at(21).lamps).toBe(1);
    expect(at(12).lamps).toBe(0);
    expect(at(21).lit).toBeGreaterThan(at(12).lit);
  });

  it('每个场景都写得出来', () => {
    PRESETS.forEach(({ weather: preset }) =>
      expect(settledSurface(preset).fogEdge).toBeGreaterThanOrEqual(0)
    );
  });
});
