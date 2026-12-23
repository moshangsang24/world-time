import { MathUtils } from '@utils/mathUtils';
import {
  MAX_HEIGHT,
  MIN_HEIGHT,
  SEA_FLOOR,
  edgeFade,
  sampleHeight,
  type Terrain,
} from './terrain';

export type BrushTool = 'raise' | 'dig' | 'smooth' | 'push';

export interface BrushStroke {
  tool: BrushTool;
  /** 笔刷中心和半径，单位是格子 */
  x: number;
  y: number;
  radius: number;
  /** 力度，已乘上经过的时间（秒） */
  amount: number;
  /** 推动时手指移动的格子数 */
  moveX?: number;
  moveY?: number;
}

/** 隆起 / 下挖的速度：每秒多高 */
const BUILD_SPEED = 0.42;
/** 海底长得更快，按下去很快就能看到陆地；到海面渐渐恢复，突变会撑出台阶 */
const DEEP_BOOST = 1.2;

/** 直接修改 heights；fresh 记下被捏过的地方，下次下雨时补上起伏 */
export const applyBrush = (
  terrain: Terrain,
  fresh: Uint8Array,
  stroke: BrushStroke
) => {
  const { size, heights } = terrain;
  const { tool, x, y, radius, amount } = stroke;
  const left = Math.max(1, Math.floor(x - radius));
  const right = Math.min(size - 2, Math.ceil(x + radius));
  const top = Math.max(1, Math.floor(y - radius));
  const bottom = Math.min(size - 2, Math.ceil(y + radius));
  if (left > right || top > bottom) return;

  // 抹平和推动要读原来的高度，改动先攒着
  const width = right - left + 1;
  const result = new Float32Array(width * (bottom - top + 1));
  const reach = Math.max(1, Math.round(radius * 0.16));

  for (let row = top; row <= bottom; row++) {
    for (let column = left; column <= right; column++) {
      const index = row * size + column;
      const slot = (row - top) * width + column - left;
      const height = heights[index];
      result[slot] = height;
      const distance = Math.hypot(column - x, row - y) / radius;
      if (distance >= 1) continue;
      const falloff = (1 - distance ** 2) ** 2;

      switch (tool) {
        case 'raise': {
          // 越接近上限长得越慢，不会顶出平台
          const room = MathUtils.clamp((MAX_HEIGHT - height) / 0.5, 0, 1);
          result[slot] +=
            BUILD_SPEED *
            (1 + DEEP_BOOST * MathUtils.clamp(height / SEA_FLOOR, 0, 1)) *
            amount *
            falloff *
            room *
            edgeFade(size, column, row);
          break;
        }
        case 'dig':
          result[slot] = Math.max(
            Math.min(height, MIN_HEIGHT),
            height - BUILD_SPEED * amount * falloff
          );
          break;
        case 'smooth': {
          const average =
            (sampleHeight(terrain, column - reach, row) +
              sampleHeight(terrain, column + reach, row) +
              sampleHeight(terrain, column, row - reach) +
              sampleHeight(terrain, column, row + reach)) /
            4;
          result[slot] +=
            (average - height) * Math.min(1, amount * 9) * falloff;
          break;
        }
        case 'push': {
          const moved = sampleHeight(
            terrain,
            column - (stroke.moveX ?? 0) * falloff,
            row - (stroke.moveY ?? 0) * falloff
          );
          const fade = edgeFade(size, column, row);
          result[slot] = moved > height ? height + (moved - height) * fade : moved;
          break;
        }
      }
      if (tool === 'raise' || tool === 'dig') {
        fresh[index] = Math.min(255, fresh[index] + falloff * amount * 420);
      } else if (tool === 'smooth') {
        fresh[index] = Math.min(255, fresh[index] + falloff * amount * 160);
      }
    }
  }

  for (let row = top; row <= bottom; row++) {
    const start = (row - top) * width;
    heights.set(
      result.subarray(start, start + width),
      row * size + left
    );
  }
};
