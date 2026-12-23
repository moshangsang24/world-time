import { REFERENCE_SIZE, type Terrain } from './terrain';

export interface Rivers {
  /** 每格的河流强度，0–255 */
  strength: Uint8Array;
  /** 最大的一条河收集了多少陆地上的雨，0–1 */
  largestBasin: number;
}

/** 上游面积的平方根（参考分辨率下的格子数）从多大开始画、多大画满 */
const RIVER_START = 14;
const RIVER_FULL = 28;
/** 大河画宽一点 */
const WIDE_RIVER = 38;

/**
 * 河流：从海岸往内陆一层层淹上去（遇到洼地就填平），记下每格的水往哪流，
 * 再从高到低把上游面积加起来，面积大的地方就是河。
 */
export const findRivers = ({ size, heights }: Terrain): Rivers => {
  const count = size * size;
  const levels = heights.slice();
  const visited = new Uint8Array(count);
  const downstream = new Int32Array(count).fill(-1);
  const order = new Int32Array(count);
  const heap = new Int32Array(count);
  let heapSize = 0;
  let ordered = 0;

  const push = (value: number) => {
    let child = heapSize++;
    const level = levels[value];
    while (child > 0) {
      const parent = (child - 1) >> 1;
      if (levels[heap[parent]] <= level) break;
      heap[child] = heap[parent];
      child = parent;
    }
    heap[child] = value;
  };
  const pop = (): number => {
    const top = heap[0];
    const last = heap[--heapSize];
    const level = levels[last];
    let parent = 0;
    for (;;) {
      let child = parent * 2 + 1;
      if (child >= heapSize) break;
      if (
        child + 1 < heapSize &&
        levels[heap[child + 1]] < levels[heap[child]]
      ) {
        child++;
      }
      if (level <= levels[heap[child]]) break;
      heap[parent] = heap[child];
      parent = child;
    }
    heap[parent] = last;
    return top;
  };

  let land = 0;
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const index = row * size + column;
      const border =
        row === 0 || column === 0 || row === size - 1 || column === size - 1;
      if (heights[index] > 0 && !border) {
        land++;
        continue;
      }
      visited[index] = 1;
      // 只有挨着陆地的海需要当起点
      const coastal =
        !border &&
        (heights[index + 1] > 0 ||
          heights[index - 1] > 0 ||
          heights[index + size] > 0 ||
          heights[index - size] > 0 ||
          heights[index + size + 1] > 0 ||
          heights[index + size - 1] > 0 ||
          heights[index - size + 1] > 0 ||
          heights[index - size - 1] > 0);
      if (coastal || (border && heights[index] > 0)) push(index);
    }
  }

  const neighbours = [
    1,
    -1,
    size,
    -size,
    size + 1,
    size - 1,
    -size + 1,
    -size - 1,
  ];
  while (heapSize > 0) {
    const index = pop();
    order[ordered++] = index;
    const column = index % size;
    for (const offset of neighbours) {
      const next = index + offset;
      if (next < 0 || next >= count || visited[next]) continue;
      if (Math.abs((next % size) - column) > 1) continue;
      visited[next] = 1;
      downstream[next] = index;
      levels[next] = Math.max(levels[next], levels[index] + 1e-6);
      push(next);
    }
  }

  const area = new Float32Array(count).fill(1);
  let largest = 0;
  for (let i = ordered - 1; i >= 0; i--) {
    const index = order[i];
    if (downstream[index] >= 0) area[downstream[index]] += area[index];
    if (heights[index] > 0 && area[index] > largest) largest = area[index];
  }

  const strength = new Uint8Array(count);
  const scale = REFERENCE_SIZE / size;
  const width = (index: number) => Math.sqrt(area[index]) * scale;
  const put = (index: number, value: number) => {
    if (value > strength[index]) strength[index] = value;
  };
  for (let i = 0; i < ordered; i++) {
    const index = order[i];
    if (heights[index] <= 0) continue;
    const flow = width(index);
    if (flow <= RIVER_START) continue;
    const level =
      Math.min(1, (flow - RIVER_START) / (RIVER_FULL - RIVER_START)) * 255;
    put(index, level);
    // 两侧淡一些，避免锯齿
    const side = level * (flow > WIDE_RIVER ? 0.95 : 0.55);
    put(index + 1, side);
    put(index - 1, side);
    if (index + size < count) put(index + size, side);
    if (index >= size) put(index - size, side);
  }

  return { strength, largestBasin: land > 0 ? largest / land : 0 };
};
