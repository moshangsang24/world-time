import { createStepper } from './integrate';

// 等长（1 米）等重的双摆。状态：上摆角、下摆角（从正下方量起，弧度）、两个角速度。
// 混沌地图的着色器 render/maps.ts 用同一组方程，要一起改。

export const PENDULUM_STEP = 0.004;
const GRAVITY = 9.81;

export const stepPendulum = createStepper(4, (state, out) => {
  const [upper, lower, upperSpeed, lowerSpeed] = state;
  const difference = upper - lower;
  const sine = Math.sin(difference);
  const cosine = Math.cos(difference);
  const denominator = 3 - Math.cos(2 * difference);
  out[0] = upperSpeed;
  out[1] = lowerSpeed;
  out[2] =
    (-3 * GRAVITY * Math.sin(upper) -
      GRAVITY * Math.sin(upper - 2 * lower) -
      2 * sine * (lowerSpeed ** 2 + upperSpeed ** 2 * cosine)) /
    denominator;
  out[3] =
    (2 *
      sine *
      (2 * upperSpeed ** 2 +
        2 * GRAVITY * Math.cos(upper) +
        lowerSpeed ** 2 * cosine)) /
    denominator;
});

export const pendulumEnergy = (state: Float64Array): number => {
  const [upper, lower, upperSpeed, lowerSpeed] = state;
  return (
    upperSpeed ** 2 +
    lowerSpeed ** 2 / 2 +
    upperSpeed * lowerSpeed * Math.cos(upper - lower) -
    GRAVITY * (2 * Math.cos(upper) + Math.cos(lower))
  );
};

/** 从静止放手时，能量够不够让其中一根翻过头 */
export const canFlip = (upper: number, lower: number): boolean =>
  2 * Math.cos(upper) + Math.cos(lower) <= 1;

/** 下摆末端的位置，向右、向下为正 */
export const pendulumTip = (state: Float64Array): [number, number] => [
  Math.sin(state[0]) + Math.sin(state[1]),
  Math.cos(state[0]) + Math.cos(state[1]),
];
