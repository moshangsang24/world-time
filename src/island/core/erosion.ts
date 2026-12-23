import { REFERENCE_SIZE, type Terrain } from './terrain';

/** 每滴水最多走多远（参考分辨率下的格子数） */
const MAX_STEPS = 120;
/** 入海后再走这么远就停，泥沙在这段路上落下来 */
const SEA_STEPS = 26;
const INERTIA = 0.05;
const EVAPORATION = 0.985;
const ERODE_RATE = 0.3;
const DEPOSIT_RATE = 0.1;
const CAPACITY = 4;
/** 参考分辨率下的格子数 */
const BRUSH_RADIUS = 3;
/** 相邻两格（参考分辨率）的高差超过它就会塌方，约 50° */
const TALUS = 0.0092;

/** 水滴挖土时影响的范围：一次挖一小片，不会凿出针眼 */
const createBrush = (size: number, radius: number) => {
  const reach = Math.ceil(radius);
  const offsets: number[] = [];
  const weights: number[] = [];
  for (let y = -reach; y <= reach; y++) {
    for (let x = -reach; x <= reach; x++) {
      const weight = radius - Math.hypot(x, y);
      if (weight <= 0) continue;
      offsets.push(y * size + x);
      weights.push(weight);
    }
  }
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return { offsets, weights: weights.map(weight => weight / total) };
};

/**
 * 水滴侵蚀：每滴水从随机位置顺坡而下，流得快就带走泥土，慢下来就放下。
 * 直接修改 heights。
 */
export const erode = (
  { size, heights }: Terrain,
  drops: number,
  random: () => number,
  /** 雨的力度，1 为正常 */
  strength = 1
) => {
  const radius = Math.max(1.5, (BRUSH_RADIUS * size) / REFERENCE_SIZE);
  const brush = createBrush(size, radius);
  const brushLength = brush.offsets.length;
  // 高差换算成坡度：格子越密，同样的坡相邻两格差得越少
  const slopeScale = size / 4;
  const maxSteps = Math.round((MAX_STEPS * size) / REFERENCE_SIZE);
  const seaSteps = Math.round((SEA_STEPS * size) / REFERENCE_SIZE);
  const low = Math.ceil(radius) + 1;
  const high = size - Math.ceil(radius) - 3;

  for (let drop = 0; drop < drops; drop++) {
    let x = 0;
    let y = 0;
    // 大多数雨落在陆地上，落在海里的没有作用
    for (let attempt = 0; attempt < 40; attempt++) {
      x = low + random() * (high - low);
      y = low + random() * (high - low);
      if (heights[Math.floor(y) * size + Math.floor(x)] > 0) break;
    }

    let directionX = 0;
    let directionY = 0;
    let speed = 1;
    let water = 1;
    let sediment = 0;
    let atSea = 0;

    for (let step = 0; step < maxSteps; step++) {
      const column = Math.floor(x);
      const row = Math.floor(y);
      const u = x - column;
      const v = y - row;
      const index = row * size + column;
      const a = heights[index];
      const b = heights[index + 1];
      const c = heights[index + size];
      const d = heights[index + size + 1];
      const height =
        (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
      const gradientX = (b - a) * (1 - v) + (d - c) * v;
      const gradientY = (c - a) * (1 - u) + (d - b) * u;

      directionX = directionX * INERTIA - gradientX * (1 - INERTIA);
      directionY = directionY * INERTIA - gradientY * (1 - INERTIA);
      const length = Math.sqrt(directionX ** 2 + directionY ** 2);
      if (length < 1e-9) break;
      directionX /= length;
      directionY /= length;
      x += directionX;
      y += directionY;
      if (x < low || y < low || x > high || y > high) break;

      const nextColumn = Math.floor(x);
      const nextRow = Math.floor(y);
      const nu = x - nextColumn;
      const nv = y - nextRow;
      const next = nextRow * size + nextColumn;
      const change =
        (heights[next] * (1 - nu) + heights[next + 1] * nu) * (1 - nv) +
        (heights[next + size] * (1 - nu) + heights[next + size + 1] * nu) *
          nv -
        height;

      let capacity =
        (Math.max(-change * slopeScale, 0.01) * speed * water * CAPACITY * strength) /
        slopeScale;
      if (height < -0.004) {
        capacity *= 0.15;
        atSea++;
      }

      if (sediment > capacity || change > 0) {
        // 遇到坑先填平它，否则放下多余的泥沙
        const deposit =
          change > 0
            ? Math.min(change, sediment)
            : (sediment - capacity) * DEPOSIT_RATE;
        sediment -= deposit;
        heights[index] += deposit * (1 - u) * (1 - v);
        heights[index + 1] += deposit * u * (1 - v);
        heights[index + size] += deposit * (1 - u) * v;
        heights[index + size + 1] += deposit * u * v;
      } else {
        const amount = Math.min((capacity - sediment) * ERODE_RATE, -change);
        for (let i = 0; i < brushLength; i++) {
          heights[index + brush.offsets[i]] -= amount * brush.weights[i];
        }
        sediment += amount;
      }

      speed = Math.min(
        6,
        Math.sqrt(Math.max(0, speed ** 2 - (change * slopeScale) / 2))
      );
      water *= EVAPORATION;
      if (atSea > seaSteps || speed === 0) break;
    }
  }
};

/** 塌方：太陡的地方把土分给低处的邻居，避免山变成针 */
export const relax = ({ size, heights }: Terrain, passes: number) => {
  const limit = (TALUS * REFERENCE_SIZE) / size;
  const neighbours = [1, -1, size, -size];
  for (let pass = 0; pass < passes; pass++) {
    for (let row = 1; row < size - 1; row++) {
      for (let column = 1; column < size - 1; column++) {
        const index = row * size + column;
        for (const offset of neighbours) {
          const excess = heights[index] - heights[index + offset] - limit;
          if (excess <= 0) continue;
          heights[index] -= excess * 0.24;
          heights[index + offset] += excess * 0.24;
        }
      }
    }
  }
};
