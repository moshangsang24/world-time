import { createStepper } from './integrate';

// 平面三体，引力常数为 1。状态：三颗星的位置 (x, y)，再是三个速度。

export type Masses = [number, number, number];

export interface BodySystem {
  masses: Masses;
  state: Float64Array;
}

/** 近距离时引力稍微放软，免得两颗星重合时数值爆掉 */
const SOFTENING = 0.004 ** 2;
const STEP_FACTOR = 0.012;
const MAX_STEP = 0.01;

export const cloneSystem = ({ masses, state }: BodySystem): BodySystem => ({
  masses: [...masses],
  state: state.slice(),
});

let activeMasses: Masses = [1, 1, 1];
const step = createStepper(12, (state, out) => {
  for (let i = 0; i < 6; i++) {
    out[i] = state[6 + i];
    out[6 + i] = 0;
  }
  for (let i = 0; i < 2; i++) {
    for (let j = i + 1; j < 3; j++) {
      const dx = state[2 * j] - state[2 * i];
      const dy = state[2 * j + 1] - state[2 * i + 1];
      const squared = dx * dx + dy * dy + SOFTENING;
      const pull = 1 / (squared * Math.sqrt(squared));
      out[6 + 2 * i] += activeMasses[j] * pull * dx;
      out[7 + 2 * i] += activeMasses[j] * pull * dy;
      out[6 + 2 * j] -= activeMasses[i] * pull * dx;
      out[7 + 2 * j] -= activeMasses[i] * pull * dy;
    }
  }
});

/** 两颗星越近、越重，步子越小 */
const stepSize = ({ masses, state }: BodySystem): number => {
  let smallest = Infinity;
  for (let i = 0; i < 2; i++) {
    for (let j = i + 1; j < 3; j++) {
      const squared =
        (state[2 * j] - state[2 * i]) ** 2 +
        (state[2 * j + 1] - state[2 * i + 1]) ** 2 +
        SOFTENING;
      const time = Math.sqrt(
        (squared * Math.sqrt(squared)) / (masses[i] + masses[j])
      );
      if (time < smallest) smallest = time;
    }
  }
  return Math.min(MAX_STEP, STEP_FACTOR * smallest);
};

export const advanceBodies = (system: BodySystem, duration: number) => {
  activeMasses = system.masses;
  let left = duration;
  while (left > 1e-12) {
    const dt = Math.min(left, stepSize(system));
    step(system.state, dt);
    left -= dt;
  }
};

/** 换到质心不动、质心在原点的参考系 */
export const center = (system: BodySystem): BodySystem => {
  const { masses, state } = system;
  const total = masses[0] + masses[1] + masses[2];
  for (const offset of [0, 1, 6, 7]) {
    const mean =
      (masses[0] * state[offset] +
        masses[1] * state[offset + 2] +
        masses[2] * state[offset + 4]) /
      total;
    for (let i = 0; i < 3; i++) state[offset + 2 * i] -= mean;
  }
  return system;
};

export const bodyEnergy = ({ masses, state }: BodySystem): number => {
  let energy = 0;
  for (let i = 0; i < 3; i++) {
    energy +=
      (masses[i] * (state[6 + 2 * i] ** 2 + state[7 + 2 * i] ** 2)) / 2;
    for (let j = i + 1; j < 3; j++) {
      energy -=
        (masses[i] * masses[j]) /
        Math.sqrt(
          (state[2 * j] - state[2 * i]) ** 2 +
            (state[2 * j + 1] - state[2 * i + 1]) ** 2 +
            SOFTENING
        );
    }
  }
  return energy;
};

const ESCAPE_DISTANCE = 3;

/** 被甩出去、再也回不来的那颗星；没有则返回 -1 */
export const escapedBody = ({ masses, state }: BodySystem): number => {
  for (let i = 0; i < 3; i++) {
    const [j, k] = [(i + 1) % 3, (i + 2) % 3];
    const pair = masses[j] + masses[k];
    // 相对另外两颗的质心
    const relative = (offset: number) =>
      state[offset + 2 * i] -
      (masses[j] * state[offset + 2 * j] + masses[k] * state[offset + 2 * k]) /
        pair;
    const x = relative(0);
    const y = relative(1);
    const distance = Math.hypot(x, y);
    if (distance < ESCAPE_DISTANCE) continue;
    const vx = relative(6);
    const vy = relative(7);
    const total = pair + masses[i];
    if (
      x * vx + y * vy > 0 &&
      (vx * vx + vy * vy) / 2 > total / distance &&
      // 另外两颗还抱在一起，而不是三颗各奔东西
      Math.hypot(
        state[2 * j] - state[2 * k],
        state[2 * j + 1] - state[2 * k + 1]
      ) <
        distance / 2
    ) {
      return i;
    }
  }
  return -1;
};

export type BodyPreset = 'eight' | 'triangle' | 'moon' | 'random';

export const createBodies = (
  preset: BodyPreset,
  random: () => number = Math.random
): BodySystem => {
  switch (preset) {
    case 'eight':
      // Chenciner–Montgomery 的 8 字解
      return {
        masses: [1, 1, 1],
        state: Float64Array.of(
          0.97000436, -0.24308753, -0.97000436, 0.24308753, 0, 0,
          0.466203685, 0.43236573, 0.466203685, 0.43236573,
          -0.93240737, -0.86473146
        ),
      };
    case 'triangle': {
      // 3-4-5 直角三角形，三颗星从静止开始（1913 年 Burrau 研究过的问题）
      const scale = 0.45;
      return center({
        masses: [0.75, 1, 1.25],
        state: Float64Array.of(
          1 * scale, 3 * scale, -2 * scale, -1 * scale, 1 * scale, -1 * scale,
          0, 0, 0, 0, 0, 0
        ),
      });
    }
    case 'moon': {
      const masses: Masses = [3, 0.15, 0.005];
      const orbit = 1.35;
      const moonOrbit = 0.11;
      const speed = Math.sqrt((masses[0] + masses[1]) / orbit);
      const moonSpeed = Math.sqrt((masses[1] + masses[2]) / moonOrbit);
      return center({
        masses,
        state: Float64Array.of(
          0, 0, orbit, 0, orbit + moonOrbit, 0,
          0, 0, 0, speed, 0, speed + moonSpeed
        ),
      });
    }
    case 'random': {
      const state = new Float64Array(12);
      const turn = random() * Math.PI * 2;
      for (let i = 0; i < 3; i++) {
        const angle = turn + ((i + (random() - 0.5) * 0.6) * Math.PI * 2) / 3;
        const radius = 0.6 + random() * 0.6;
        const direction = random() * Math.PI * 2;
        const speed = random() * 0.55;
        state[2 * i] = Math.cos(angle) * radius;
        state[2 * i + 1] = Math.sin(angle) * radius;
        state[6 + 2 * i] = Math.cos(direction) * speed;
        state[7 + 2 * i] = Math.sin(direction) * speed;
      }
      const mass = () => 0.6 + random() * 0.9;
      return center({ masses: [mass(), mass(), mass()], state });
    }
  }
};
