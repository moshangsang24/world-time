import { createStepper } from './integrate';

// 磁铁摆（俯视）：摆锤被拉回中央，受阻尼，被三块磁铁吸引。状态：x、y、vx、vy。
// 地图着色器 render/maps.ts 用同一组参数，要一起改。

export type Point = [number, number];

export const MAGNET_STEP = 0.01;
export const PULL_BACK = 0.5;
export const FRICTION = 0.11;
/** 摆锤离磁铁平面的高度 */
export const HEIGHT = 0.25;
/** 靠得这么近、动得这么慢，就跑不掉了 */
export const CAPTURE_DISTANCE = 0.3;
export const CAPTURE_SPEED = 0.45;

export const DEFAULT_MAGNETS: Point[] = [90, 210, 330].map(degrees => [
  Math.cos((degrees * Math.PI) / 180),
  Math.sin((degrees * Math.PI) / 180),
]);

let activeMagnets: Point[] = DEFAULT_MAGNETS;
const step = createStepper(4, (state, out) => {
  const [x, y, vx, vy] = state;
  let ax = -PULL_BACK * x - FRICTION * vx;
  let ay = -PULL_BACK * y - FRICTION * vy;
  for (const [mx, my] of activeMagnets) {
    const dx = mx - x;
    const dy = my - y;
    const squared = dx * dx + dy * dy + HEIGHT * HEIGHT;
    const pull = 1 / (squared * Math.sqrt(squared));
    ax += pull * dx;
    ay += pull * dy;
  }
  out[0] = vx;
  out[1] = vy;
  out[2] = ax;
  out[3] = ay;
});

export const stepMagnets = (
  state: Float64Array,
  magnets: Point[],
  dt: number
) => {
  activeMagnets = magnets;
  step(state, dt);
};

/** 停在哪块磁铁上；还没停返回 -1 */
export const capturedBy = (state: Float64Array, magnets: Point[]): number => {
  const [x, y, vx, vy] = state;
  if (vx * vx + vy * vy > CAPTURE_SPEED ** 2) return -1;
  return magnets.findIndex(
    ([mx, my]) => Math.hypot(mx - x, my - y) < CAPTURE_DISTANCE
  );
};
