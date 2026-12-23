import { createDetail } from './generate';
import { erode, relax } from './erosion';
import { findRivers } from './flow';
import { createRandom } from './noise';
import { REFERENCE_SIZE, type Terrain } from './terrain';

/** 一场雨分成这么多批，每批画一次 */
export const RAIN_BATCHES = 40;
/** 前几批里逐渐加上起伏，不会突然跳一下 */
const DETAIL_BATCHES = 8;

/** 河谷已经成形后，再下的雨温和些，否则几场就把岛磨平了 */
const LATER_STRENGTH = 0.45;

/** 一场雨的水滴数；格子少时按面积减少，效果相当 */
export const dropsPerRain = (size: number): number =>
  Math.round(200_000 * (size / REFERENCE_SIZE) ** 2);

export interface RainStep {
  heights: Float32Array;
  rivers: Uint8Array;
  largestBasin: number;
  batch: number;
}

/** 一场雨。每次 next() 算一批并返回副本 */
export function* rain(
  source: Terrain,
  fresh: Uint8Array | null,
  seed: number
): Generator<RainStep> {
  const terrain = { size: source.size, heights: source.heights.slice() };
  const { heights, size } = terrain;
  const detail = fresh && createDetail(terrain, fresh, seed);
  const random = createRandom(seed);
  const drops = Math.round(dropsPerRain(size) / RAIN_BATCHES);

  for (let batch = 1; batch <= RAIN_BATCHES; batch++) {
    if (detail && batch <= DETAIL_BATCHES) {
      for (let i = 0; i < heights.length; i++) {
        heights[i] += detail[i] / DETAIL_BATCHES;
      }
    }
    erode(terrain, drops, random, fresh ? 1 : LATER_STRENGTH);
    if (batch % 3 === 0) relax(terrain, 1);
    const { strength, largestBasin } = findRivers(terrain);
    yield { heights: heights.slice(), rivers: strength, largestBasin, batch };
  }
}
