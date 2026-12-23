/** 可重复的随机数（mulberry32） */
export const createRandom = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const hash = (x: number, y: number): number => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

const valueNoise = (x: number, y: number): number => {
  const column = Math.floor(x);
  const row = Math.floor(y);
  const u = fade(x - column);
  const v = fade(y - row);
  return (
    (hash(column, row) * (1 - u) + hash(column + 1, row) * u) * (1 - v) +
    (hash(column, row + 1) * (1 - u) + hash(column + 1, row + 1) * u) * v
  );
};

/** 多层叠加的噪声，约在 -1 到 1 之间 */
export const fractalNoise = (x: number, y: number, octaves: number): number => {
  let sum = 0;
  let amplitude = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += amplitude * (valueNoise(x, y) * 2 - 1);
    x = x * 2.03 + 17;
    y = y * 2.03 + 9;
    amplitude *= 0.5;
  }
  return sum;
};
