import { MathUtils } from '@utils/mathUtils';
import { createRandom, fractalNoise } from './noise';
import { SEA_FLOOR, createTerrain, edgeFade, type Terrain } from './terrain';

interface Blob {
  x: number;
  y: number;
  radius: number;
  height: number;
  /** 离岸小岛：只在海里冒出来，不叠在大岛上 */
  islet?: boolean;
}

/** 沿一条弯曲的山脊摆几团，再加几处岬角和小岛 */
const createBlobs = (random: () => number): Blob[] => {
  const between = (min: number, max: number) => min + random() * (max - min);
  const blobs: Blob[] = [];
  let heading = between(0, Math.PI * 2);
  const bend = between(-0.7, 0.7);
  const count = Math.floor(between(3, 6));
  const step = between(0.12, 0.17);
  let x = 0;
  let y = 0;
  const summit = Math.floor(random() * count);

  for (let i = 0; i < count; i++) {
    blobs.push({
      x,
      y,
      radius: between(0.09, 0.13),
      height: i === summit ? between(0.55, 0.68) : between(0.24, 0.45),
    });
    // 山脊旁的支脉
    if (random() < 0.7) {
      const side = heading + (random() < 0.5 ? 1 : -1) * between(1.1, 1.9);
      blobs.push({
        x: x + Math.cos(side) * between(0.12, 0.2),
        y: y + Math.sin(side) * between(0.12, 0.2),
        radius: between(0.06, 0.09),
        height: between(0.15, 0.25),
      });
    }
    heading += bend + between(-0.35, 0.35);
    x += Math.cos(heading) * step;
    y += Math.sin(heading) * step;
  }

  // 整条山脊移到中间
  const centerX = blobs.reduce((sum, blob) => sum + blob.x, 0) / blobs.length;
  const centerY = blobs.reduce((sum, blob) => sum + blob.y, 0) / blobs.length;
  for (const blob of blobs) {
    blob.x += 0.5 - centerX;
    blob.y += 0.5 - centerY;
  }

  const islets = Math.floor(between(1, 4));
  for (let i = 0; i < islets; i++) {
    const angle = between(0, Math.PI * 2);
    const distance = between(0.3, 0.38);
    blobs.push({
      x: 0.5 + Math.cos(angle) * distance,
      y: 0.5 + Math.sin(angle) * distance,
      radius: between(0.038, 0.055),
      height: between(0.2, 0.26),
      islet: true,
    });
  }
  return blobs;
};

/** 随机一座还没淋过雨的岛：表面光滑，像刚捏好的 */
export const generateIsland = (size: number, seed: number): Terrain => {
  const random = createRandom(seed);
  const blobs = createBlobs(random);
  const shiftX = random() * 100;
  const shiftY = random() * 100;
  const terrain = createTerrain(size);

  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const u = column / size;
      const v = row / size;
      const wx = u + fractalNoise(u * 5 + shiftX, v * 5 + shiftY, 3) * 0.13;
      const wy = v + fractalNoise(u * 5 + shiftY, v * 5 + shiftX, 3) * 0.13;
      let height = 0;
      for (const blob of blobs) {
        const distance = (wx - blob.x) ** 2 + (wy - blob.y) ** 2;
        const lift =
          blob.height * Math.exp((-0.575 * distance) / blob.radius ** 2);
        // 小岛排在最后，这时 height 已是大岛的高度
        height = blob.islet ? Math.max(height, lift) : height + lift;
      }
      // 几团叠在一起时压低，免得顶到上限变成平台
      const soft =
        height > 0.45 ? 0.45 + 0.42 * Math.tanh((height - 0.45) / 0.55) : height;
      terrain.heights[row * size + column] =
        SEA_FLOOR + soft * edgeFade(size, column, row);
    }
  }
  return terrain;
};

/**
 * 光滑坡面上的水会笔直流下去，汇不成河。
 * 第一次下雨时给没淋过雨的地方加上这层起伏，之后就不再加。
 */
export const createDetail = (
  { size, heights }: Terrain,
  fresh: Uint8Array,
  seed: number
): Float32Array => {
  const detail = new Float32Array(heights.length);
  const shift = (seed % 97) * 1.37;
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const index = row * size + column;
      if (fresh[index] === 0) continue;
      const u = column / size;
      const v = row / size;
      const land = MathUtils.clamp((heights[index] + 0.1) / 0.45, 0, 1);
      const ridge =
        1 - Math.abs(fractalNoise(u * 7 + 3 + shift, v * 7 + 5, 5)) * 2.6;
      detail[index] =
        (fresh[index] / 255) *
        edgeFade(size, column, row) *
        (fractalNoise(u * 6 + shift, v * 6, 6) * 0.2 * (0.12 + land) +
          (ridge - 0.55) * 0.15 * land);
    }
  }
  return detail;
};
