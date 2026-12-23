import { describe, expect, it } from 'vitest';
import {
  advanceBodies,
  bodyEnergy,
  cloneSystem,
  createBodies,
  escapedBody,
} from './bodies';
import { divergenceCurve } from './divergence';
import {
  CALM_RHO,
  CHAOTIC_RHO,
  LORENZ_STEP,
  advanceCloud,
  lorenzStart,
  stepLorenz,
} from './lorenz';
import {
  DEFAULT_MAGNETS,
  MAGNET_STEP,
  capturedBy,
  stepMagnets,
} from './magnets';
import {
  PENDULUM_STEP,
  canFlip,
  pendulumEnergy,
  pendulumTip,
  stepPendulum,
} from './pendulum';

/** 可重复的随机数 */
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

describe('双摆', () => {
  it('摆 30 秒，能量几乎不变', () => {
    const state = Float64Array.of(2.05, 2.45, 0, 0);
    const before = pendulumEnergy(state);
    for (let t = 0; t < 30; t += PENDULUM_STEP) {
      stepPendulum(state, PENDULUM_STEP);
    }
    expect(Math.abs(pendulumEnergy(state) - before)).toBeLessThan(0.01);
  });

  it('小角度时按已知周期摆动', () => {
    // 慢的那种摆法：下摆角是上摆角的 √2 倍，角频率² = g(2 − √2)
    const state = Float64Array.of(0.01, 0.01 * Math.SQRT2, 0, 0);
    const period = (2 * Math.PI) / Math.sqrt(9.81 * (2 - Math.SQRT2));
    const steps = Math.round(period / PENDULUM_STEP);
    for (let i = 0; i < steps; i++) stepPendulum(state, period / steps);
    expect(state[0]).toBeCloseTo(0.01, 5);
    expect(state[1]).toBeCloseTo(0.01 * Math.SQRT2, 5);
  });

  it('能量不够时永远翻不过头', () => {
    expect(canFlip(1, 1)).toBe(false);
    expect(canFlip(2.05, 2.45)).toBe(true);
    const state = Float64Array.of(1, 1, 0, 0);
    for (let t = 0; t < 40; t += PENDULUM_STEP) {
      stepPendulum(state, PENDULUM_STEP);
      expect(Math.max(Math.abs(state[0]), Math.abs(state[1]))).toBeLessThan(
        Math.PI
      );
    }
  });
});

describe('三体', () => {
  it('8 字舞转一圈回到原处', () => {
    const system = createBodies('eight');
    const start = system.state.slice();
    advanceBodies(system, 6.32591398);
    system.state.forEach((value, i) => expect(value).toBeCloseTo(start[i], 3));
  });

  it('8 字舞和日地月长时间不散', () => {
    for (const preset of ['eight', 'moon'] as const) {
      const system = createBodies(preset);
      advanceBodies(system, 60);
      expect(escapedBody(system)).toBe(-1);
      for (let i = 0; i < 6; i++) {
        expect(Math.abs(system.state[i])).toBeLessThan(1.7);
      }
    }
  });

  it('直角三角最后甩出一颗星，只剩一对', () => {
    const system = createBodies('triangle');
    let time = 0;
    while (escapedBody(system) < 0 && time < 60) {
      advanceBodies(system, 0.1);
      time += 0.1;
    }
    // 被甩出去的是最轻的那颗
    expect(escapedBody(system)).toBe(0);
  });

  it('近距离相遇时能量也守恒，不会被误差弹飞', () => {
    const random = seeded(3);
    for (let run = 0; run < 12; run++) {
      const system = createBodies('random', random);
      const before = bodyEnergy(system);
      for (let t = 0; t < 30 && escapedBody(system) < 0; t += 0.5) {
        advanceBodies(system, 0.5);
      }
      expect(Math.abs(bodyEnergy(system) / before - 1)).toBeLessThan(1e-4);
    }
  });
});

describe('磁铁摆', () => {
  const settle = (x: number, y: number) => {
    const state = Float64Array.of(x, y, 0, 0);
    let steps = 0;
    while (capturedBy(state, DEFAULT_MAGNETS) < 0 && steps < 10_000) {
      stepMagnets(state, DEFAULT_MAGNETS, MAGNET_STEP);
      steps++;
    }
    const result = capturedBy(state, DEFAULT_MAGNETS);
    // 判定停住之后再走 30 秒，结论不变
    for (let i = 0; i < 3000; i++) {
      stepMagnets(state, DEFAULT_MAGNETS, MAGNET_STEP);
    }
    expect(capturedBy(state, DEFAULT_MAGNETS)).toBe(result);
    return result;
  };

  it('在磁铁旁边放手就停在那块上', () => {
    DEFAULT_MAGNETS.forEach(([x, y], index) => {
      expect(settle(x * 1.1, y * 1.1)).toBe(index);
    });
  });

  it('默认起点差千分之一，三块磁铁都分到不少', () => {
    const counts = [0, 0, 0];
    for (let i = 0; i < 30; i++) {
      counts[settle(-1.695 + (i / 29 - 0.5) * 1e-3, 0.127)]++;
    }
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(4);
  });
});

describe('洛伦兹', () => {
  it('批量推进和通用积分器结果一致', () => {
    const points = Float64Array.of(1, 2, 20, -5, 3, 30);
    const expected = [points.slice(0, 3), points.slice(3, 6)];
    const step = stepLorenz(CHAOTIC_RHO);
    for (let i = 0; i < 200; i++) {
      advanceCloud(points, CHAOTIC_RHO, LORENZ_STEP);
      expected.forEach(state => step(state, LORENZ_STEP));
    }
    [...expected[0], ...expected[1]].forEach((value, i) =>
      expect(points[i]).toBeCloseTo(value, 8)
    );
  });

  it('加热弱时停到平衡点', () => {
    const point = Float64Array.from(lorenzStart());
    for (let i = 0; i < 12_000; i++) {
      advanceCloud(point, CALM_RHO, LORENZ_STEP);
    }
    const rest = Math.sqrt((8 / 3) * (CALM_RHO - 1));
    expect(Math.abs(point[0])).toBeCloseTo(rest, 3);
    expect(point[2]).toBeCloseTo(CALM_RHO - 1, 3);
  });
});

describe('分歧曲线', () => {
  const pendulumCurve = (
    upper: number,
    lower: number,
    offset: number,
    refinement = 1
  ) =>
    divergenceCurve(
      shift => {
        const state = Float64Array.of(upper + shift, lower, 0, 0);
        return {
          advance: duration => {
            const count = Math.round(duration / PENDULUM_STEP);
            for (let i = 0; i < count; i++) stepPendulum(state, PENDULUM_STEP);
          },
          position: () => pendulumTip(state),
        };
      },
      offset,
      refinement,
      40,
      2
    );

  it('起点越准，看得出差别的时间越晚，但只晚几秒', () => {
    const times = [1, 100, 10_000].map(
      refinement => pendulumCurve(2.05, 2.45, 1.7e-3, refinement).visibleAt!
    );
    expect(times[1]).toBeGreaterThan(times[0]);
    expect(times[2]).toBeGreaterThan(times[1]);
    // 准了一万倍，也撑不到十倍的时间
    expect(times[2]).toBeLessThan(times[0] * 10);
  });

  it('不混沌的摆法一直看不出差别', () => {
    expect(pendulumCurve(0.3, 0.3, 1.7e-3).visibleAt).toBeNull();
  });

  it('8 字舞差千分之一也不散', () => {
    const { visibleAt } = divergenceCurve(
      shift => {
        const system = cloneSystem(createBodies('eight'));
        system.state[0] += shift;
        return {
          advance: duration => advanceBodies(system, duration),
          position: () => Array.from(system.state.subarray(0, 6)),
        };
      },
      1e-3,
      1,
      60,
      1
    );
    expect(visibleAt).toBeNull();
  });
});
