import { describe, expect, it } from 'vitest';
import { applyBrush } from './brush';
import { erode, relax } from './erosion';
import { findRivers } from './flow';
import { generateIsland } from './generate';
import {
  MAX_SNAPSHOTS,
  packHeights,
  record,
  unpackHeights,
  type History,
  type Snapshot,
} from './history';
import { createRandom } from './noise';
import { RAIN_BATCHES, rain } from './rain';
import {
  MAX_HEIGHT,
  MIN_HEIGHT,
  SEA_FLOOR,
  createTerrain,
  measure,
  resample,
  type Terrain,
} from './terrain';

const SIZE = 128;
const cellAt = (x: number, y: number) => y * SIZE + x;
const total = (values: Float32Array) => values.reduce((a, b) => a + b, 0);
const borderIsSea = ({ size, heights }: Terrain) => {
  for (let i = 0; i < size; i++) {
    const edge = [i, (size - 1) * size + i, i * size, i * size + size - 1];
    if (edge.some(index => heights[index] > 0)) return false;
  }
  return true;
};

describe('随机生成', () => {
  it('各种种子都是四周环海、大小合适的岛', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const terrain = generateIsland(SIZE, seed);
      const { landRatio, peak } = measure(terrain);
      expect(borderIsSea(terrain)).toBe(true);
      expect(landRatio).toBeGreaterThan(0.08);
      expect(landRatio).toBeLessThan(0.5);
      expect(peak).toBeGreaterThan(500);
      expect(peak).toBeLessThan(MAX_HEIGHT * 2000);
    }
  });

  it('同一个种子结果相同', () => {
    expect(generateIsland(SIZE, 7).heights).toEqual(
      generateIsland(SIZE, 7).heights
    );
  });
});

describe('侵蚀', () => {
  it('把高处的土带到低处，不会凭空多出土', () => {
    const terrain = generateIsland(SIZE, 3);
    const before = total(terrain.heights);
    const peak = measure(terrain).peak;
    erode(terrain, 12_000, createRandom(1));
    expect(terrain.heights.every(Number.isFinite)).toBe(true);
    // 入海的泥沙有一部分被带走
    expect(total(terrain.heights)).toBeLessThanOrEqual(before + 1e-2);
    expect(measure(terrain).peak).toBeLessThan(peak + 40);
  });

  it('塌方让尖刺变缓，土的总量不变', () => {
    const terrain = createTerrain(SIZE);
    terrain.heights[cellAt(64, 64)] = 0.8;
    const before = total(terrain.heights);
    relax(terrain, 30);
    expect(terrain.heights[cellAt(64, 64)]).toBeLessThan(0.3);
    expect(total(terrain.heights)).toBeCloseTo(before, 2);
  });

  it('连下五场雨也不会失控', () => {
    const size = 256;
    let terrain = generateIsland(size, 5);
    let fresh: Uint8Array | null = new Uint8Array(size ** 2).fill(255);
    for (let round = 0; round < 5; round++) {
      let last;
      let batches = 0;
      for (const step of rain(terrain, fresh, round)) {
        last = step;
        batches++;
      }
      expect(batches).toBe(RAIN_BATCHES);
      terrain = { size, heights: last!.heights };
      fresh = null;
    }
    const { landRatio, peak } = measure(terrain);
    expect(terrain.heights.every(Number.isFinite)).toBe(true);
    expect(borderIsSea(terrain)).toBe(true);
    expect(landRatio).toBeGreaterThan(0.1);
    expect(peak).toBeGreaterThan(200);
    expect(peak).toBeLessThan(2600);
  });
});

describe('河流', () => {
  /** 向右倾斜入海的山谷，中线 y = 64 最低 */
  const valley = (): Terrain => {
    const terrain = createTerrain(SIZE);
    for (let y = 8; y < 120; y++) {
      for (let x = 8; x < 110; x++) {
        terrain.heights[cellAt(x, y)] =
          0.02 + (110 - x) * 0.004 + Math.abs(y - 64) * 0.004;
      }
    }
    return terrain;
  };

  it('水汇到谷底，越往下游越大', () => {
    const { strength, largestBasin } = findRivers(valley());
    expect(strength[cellAt(105, 64)]).toBeGreaterThan(200);
    expect(strength[cellAt(105, 64)]).toBeGreaterThanOrEqual(
      strength[cellAt(40, 64)]
    );
    expect(strength[cellAt(60, 100)]).toBeLessThan(100);
    expect(largestBasin).toBeGreaterThan(0.3);
    expect(largestBasin).toBeLessThanOrEqual(1);
  });

  it('遇到洼地会漫过去，河不会断', () => {
    const terrain = valley();
    for (let y = 60; y <= 68; y++) {
      for (let x = 70; x <= 76; x++) terrain.heights[cellAt(x, y)] = 0.03;
    }
    expect(findRivers(terrain).strength[cellAt(105, 64)]).toBeGreaterThan(200);
  });

  it('没有陆地时没有河', () => {
    const { strength, largestBasin } = findRivers(createTerrain(SIZE));
    expect(strength.every(value => value === 0)).toBe(true);
    expect(largestBasin).toBe(0);
  });
});

describe('笔刷', () => {
  const stroke = { x: 64, y: 64, radius: 14, amount: 0.05 };

  it('隆起造出陆地，有上限，并标记为没淋过雨', () => {
    const terrain = createTerrain(SIZE);
    const fresh = new Uint8Array(SIZE ** 2);
    for (let i = 0; i < 400; i++) {
      applyBrush(terrain, fresh, { ...stroke, tool: 'raise' });
    }
    const peak = terrain.heights[cellAt(64, 64)];
    expect(peak).toBeGreaterThan(0.5);
    expect(peak).toBeLessThanOrEqual(MAX_HEIGHT);
    expect(fresh[cellAt(64, 64)]).toBe(255);
    expect(terrain.heights[cellAt(64, 90)]).toBeCloseTo(SEA_FLOOR, 5);
    expect(fresh[cellAt(64, 90)]).toBe(0);
  });

  it('慢慢隆起的坡是单调的，不会撑出台阶', () => {
    const terrain = createTerrain(SIZE);
    const fresh = new Uint8Array(SIZE ** 2);
    for (let i = 0; i < 30; i++) {
      applyBrush(terrain, fresh, { ...stroke, amount: 0.1, tool: 'raise' });
    }
    for (let x = 64; x < 90; x++) {
      expect(terrain.heights[cellAt(x + 1, 64)]).toBeLessThanOrEqual(
        terrain.heights[cellAt(x, 64)] + 1e-6
      );
    }
  });

  it('下挖不会挖穿底座', () => {
    const terrain = createTerrain(SIZE);
    const fresh = new Uint8Array(SIZE ** 2);
    for (let i = 0; i < 400; i++) {
      applyBrush(terrain, fresh, { ...stroke, tool: 'dig' });
    }
    expect(Math.min(...terrain.heights)).toBeGreaterThanOrEqual(
      MIN_HEIGHT - 1e-6
    );
  });

  it('在边上隆起也不会顶到边界', () => {
    const terrain = createTerrain(SIZE);
    const fresh = new Uint8Array(SIZE ** 2);
    for (let i = 0; i < 400; i++) {
      applyBrush(terrain, fresh, { ...stroke, x: 2, tool: 'raise' });
    }
    expect(borderIsSea(terrain)).toBe(true);
  });

  it('推动把山顶往手指方向带', () => {
    const terrain = createTerrain(SIZE);
    const fresh = new Uint8Array(SIZE ** 2);
    for (let i = 0; i < 20; i++) {
      applyBrush(terrain, fresh, { ...stroke, radius: 10, tool: 'raise' });
    }
    const centerX = () => {
      let sum = 0;
      let weight = 0;
      terrain.heights.forEach((height, index) => {
        const mass = height - SEA_FLOOR;
        sum += mass * (index % SIZE);
        weight += mass;
      });
      return sum / weight;
    };
    const before = centerX();
    for (let i = 0; i < 8; i++) {
      applyBrush(terrain, fresh, {
        ...stroke,
        x: 64 + i,
        radius: 20,
        tool: 'push',
        moveX: 1,
        moveY: 0,
      });
    }
    expect(centerX()).toBeGreaterThan(before + 3);
  });
});

describe('时间线', () => {
  const snapshot = (drops: number): Snapshot => ({
    size: 1,
    heights: new Uint16Array(1),
    rivers: new Uint8Array(1),
    fresh: null,
    drops,
    largestBasin: 0,
  });

  it('高度压缩后误差小于 0.1 米', () => {
    const { heights } = generateIsland(SIZE, 2);
    const restored = unpackHeights(packHeights(heights));
    heights.forEach((height, index) => {
      expect(Math.abs(restored[index] - height)).toBeLessThan(5e-5);
    });
  });

  it('停在过去继续改时，丢掉后面的步骤', () => {
    let history: History = { snapshots: [], index: -1 };
    for (let i = 0; i < 5; i++) history = record(history, snapshot(i));
    history = record({ ...history, index: 1 }, snapshot(99));
    expect(history.snapshots.map(item => item.drops)).toEqual([0, 1, 99]);
    expect(history.index).toBe(2);
  });

  it('步数有上限，但总能拖回最初', () => {
    let history: History = { snapshots: [], index: -1 };
    for (let i = 0; i < 500; i++) {
      history = record(history, snapshot(i));
      expect(history.snapshots.length).toBeLessThanOrEqual(MAX_SNAPSHOTS);
    }
    const drops = history.snapshots.map(item => item.drops);
    expect(drops[0]).toBe(0);
    expect(drops.slice(-5)).toEqual([495, 496, 497, 498, 499]);
    expect([...drops].sort((a, b) => a - b)).toEqual(drops);
  });
});

it('换分辨率后岛的形状基本不变', () => {
  const terrain = generateIsland(SIZE, 4);
  const larger = {
    size: 192,
    heights: resample(terrain.heights, SIZE, 192),
  };
  expect(measure(larger).landRatio).toBeCloseTo(measure(terrain).landRatio, 2);
});
