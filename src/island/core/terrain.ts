import { MathUtils } from '@utils/mathUtils';

/**
 * 地形是 size × size 的高度图，按行存放；0 是海平面，1 约等于 2000 米。
 * 所有算法里的距离都按格子数换算，换分辨率时效果大致不变。
 */
export interface Terrain {
  size: number;
  heights: Float32Array;
}

/** 算法参数都是在这个分辨率下调出来的 */
export const REFERENCE_SIZE = 512;
export const METERS_PER_UNIT = 2000;
export const SEA_FLOOR = -0.19;
export const MIN_HEIGHT = -0.27;
export const MAX_HEIGHT = 0.95;

export const createTerrain = (size: number): Terrain => ({
  size,
  heights: new Float32Array(size * size).fill(SEA_FLOOR),
});

/** 双线性取样，坐标是格子数，出界时取边缘 */
export const sampleHeight = (
  { size, heights }: Terrain,
  x: number,
  y: number
): number => {
  const cx = MathUtils.clamp(x, 0, size - 1.001);
  const cy = MathUtils.clamp(y, 0, size - 1.001);
  const column = Math.floor(cx);
  const row = Math.floor(cy);
  const fx = cx - column;
  const fy = cy - row;
  const index = row * size + column;
  return (
    (heights[index] * (1 - fx) + heights[index + 1] * fx) * (1 - fy) +
    (heights[index + size] * (1 - fx) + heights[index + size + 1] * fx) * fy
  );
};

/** 离边界越近越小，保证岛四周总有海 */
export const edgeFade = (size: number, x: number, y: number): number => {
  const margin = Math.min(x, y, size - 1 - x, size - 1 - y) / size;
  return MathUtils.smoothstep(0.03, 0.13, margin);
};

/** 换分辨率，例如在电脑上打开手机存下的岛 */
export const resample = <T extends Float32Array | Uint8Array>(
  source: T,
  from: number,
  to: number
): T => {
  if (from === to) return source;
  const result = new (source.constructor as new (length: number) => T)(
    to * to
  );
  const terrain = { size: from, heights: source as unknown as Float32Array };
  const scale = (from - 1) / (to - 1);
  for (let row = 0; row < to; row++) {
    for (let column = 0; column < to; column++) {
      result[row * to + column] = sampleHeight(
        terrain,
        column * scale,
        row * scale
      );
    }
  }
  return result;
};

export interface TerrainStats {
  /** 陆地占整块的比例，0–1 */
  landRatio: number;
  /** 最高点，米；没有陆地时为 0 */
  peak: number;
}

export const measure = ({ heights }: Terrain): TerrainStats => {
  let land = 0;
  let highest = 0;
  for (let i = 0; i < heights.length; i++) {
    if (heights[i] > 0) land++;
    if (heights[i] > highest) highest = heights[i];
  }
  return {
    landRatio: land / heights.length,
    peak: highest * METERS_PER_UNIT,
  };
};
