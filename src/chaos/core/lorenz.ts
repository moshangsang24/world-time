import { createStepper } from './integrate';

// 洛伦兹 1963 年的简化对流模型。rho 是加热的强度，约 24.7 以上是混沌。

export const LORENZ_STEP = 0.005;
const SIGMA = 10;
const BETA = 8 / 3;

export const CALM_RHO = 14;
export const CHAOTIC_RHO = 28;

/** 直接推进连续存放的许多个点（x、y、z 依次排列），比通用积分器快得多 */
export const advanceCloud = (points: Float64Array, rho: number, dt: number) => {
  const half = dt / 2;
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i];
    const y = points[i + 1];
    const z = points[i + 2];
    const ax = SIGMA * (y - x);
    const ay = x * (rho - z) - y;
    const az = x * y - BETA * z;
    const x2 = x + half * ax;
    const y2 = y + half * ay;
    const z2 = z + half * az;
    const bx = SIGMA * (y2 - x2);
    const by = x2 * (rho - z2) - y2;
    const bz = x2 * y2 - BETA * z2;
    const x3 = x + half * bx;
    const y3 = y + half * by;
    const z3 = z + half * bz;
    const cx = SIGMA * (y3 - x3);
    const cy = x3 * (rho - z3) - y3;
    const cz = x3 * y3 - BETA * z3;
    const x4 = x + dt * cx;
    const y4 = y + dt * cy;
    const z4 = z + dt * cz;
    points[i] = x + (dt / 6) * (ax + 2 * bx + 2 * cx + SIGMA * (y4 - x4));
    points[i + 1] =
      y + (dt / 6) * (ay + 2 * by + 2 * cy + x4 * (rho - z4) - y4);
    points[i + 2] =
      z + (dt / 6) * (az + 2 * bz + 2 * cz + x4 * y4 - BETA * z4);
  }
};

/** 通用积分器版本，测试里用来核对上面展开的公式 */
export const stepLorenz = (rho: number) =>
  createStepper(3, (state, out) => {
    const [x, y, z] = state;
    out[0] = SIGMA * (y - x);
    out[1] = x * (rho - z) - y;
    out[2] = x * y - BETA * z;
  });

/** 从吸引子上的同一点出发 */
export const lorenzStart = (): [number, number, number] => {
  const point = Float64Array.of(1, 1, 20);
  for (let i = 0; i < 2400; i++) advanceCloud(point, CHAOTIC_RHO, LORENZ_STEP);
  return [point[0], point[1], point[2]];
};
