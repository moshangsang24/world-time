import { divergenceCurve, REFINEMENTS } from '../core/divergence';
import {
  CHAOTIC_RHO,
  LORENZ_STEP,
  advanceCloud,
  lorenzStart,
} from '../core/lorenz';
import { TRIO, WHITE, spectrum } from '../render/colors';
import type { Painter } from '../render/Painter';
import type { Experiment, Stage } from './types';

const TRAIL_STEPS = 4;
const SHAPE_POINTS = 5200;
/** 吸引子的大致尺寸，差别按它的比例算 */
const SIZE = 10;
const MIDDLE = 25;
const COLOR_BANDS = 64;

/** 几万个粒子从一小团出发，铺满洛伦兹吸引子 */
export class LorenzLab implements Experiment {
  readonly speed = 1;
  readonly held = false;
  rho = CHAOTIC_RHO;

  private steps = 0;
  private leftover = 0;
  private azimuth = 0.55;
  private elevation = 0.12;
  private grip: { x: number; y: number } | null = null;
  private readonly origin = lorenzStart();
  private readonly cloud: Float64Array;
  private readonly colors = Array.from({ length: COLOR_BANDS }, (_, index) =>
    spectrum(index / (COLOR_BANDS - 1), 0.6)
  );
  /** 一条很长的轨迹，淡淡地衬出整体形状 */
  private readonly shape: Float64Array;
  /** 前两个粒子的轨迹，三维 */
  private history: Array<[number, number, number]>[] = [[], []];

  constructor(private readonly count: number) {
    this.cloud = new Float64Array(count * 3);
    this.shape = new Float64Array(SHAPE_POINTS * 3);
    const point = Float64Array.from(this.origin);
    for (let i = 0; i < SHAPE_POINTS; i++) {
      advanceCloud(point, CHAOTIC_RHO, LORENZ_STEP * 2);
      this.shape.set(point, i * 3);
    }
    this.launch(0.001);
  }

  get time() {
    return this.steps * LORENZ_STEP;
  }

  launch(difference: number) {
    this.steps = 0;
    this.leftover = 0;
    this.history = [[], []];
    const { cloud, count, origin } = this;
    for (let i = 0; i < count; i++) {
      // 沿 x 均匀排开，另外两个方向随机，好让颜色对应起点
      const along = i / (count - 1) - 0.5;
      cloud[i * 3] = origin[0] + along * difference * SIZE;
      cloud[i * 3 + 1] =
        origin[1] + (Math.random() - 0.5) * difference * SIZE;
      cloud[i * 3 + 2] =
        origin[2] + (Math.random() - 0.5) * difference * SIZE;
    }
  }

  advance(duration: number) {
    this.leftover += duration;
    if (!this.grip) this.azimuth += duration * 0.07;
    while (this.leftover >= LORENZ_STEP) {
      this.leftover -= LORENZ_STEP;
      this.steps++;
      advanceCloud(this.cloud, this.rho, LORENZ_STEP);
      if (this.steps % TRAIL_STEPS === 0) {
        this.leaders().forEach((index, item) => {
          const list = this.history[item];
          list.push([
            this.cloud[index * 3],
            this.cloud[index * 3 + 1],
            this.cloud[index * 3 + 2],
          ]);
          if (list.length > 70) list.shift();
        });
      }
    }
  }

  /** 着重画的两个粒子：最两端的 */
  private leaders(): [number, number] {
    return [0, this.count - 1];
  }

  private projector({ cx, cy, radius }: Stage) {
    const scale = radius / 27;
    const cosine = Math.cos(this.azimuth);
    const sine = Math.sin(this.azimuth);
    const up = Math.cos(this.elevation);
    const tilt = Math.sin(this.elevation);
    return (x: number, y: number, z: number): [number, number] => {
      const depth = x * sine + y * cosine;
      return [
        cx + (x * cosine - y * sine) * scale,
        cy - ((z - MIDDLE) * up - depth * tilt) * scale,
      ];
    };
  }

  draw(painter: Painter, stage: Stage) {
    const project = this.projector(stage);
    const { shape, cloud, count } = this;
    if (this.rho === CHAOTIC_RHO) {
      let [lastX, lastY] = project(shape[0], shape[1], shape[2]);
      for (let i = 3; i < shape.length; i += 3) {
        const [x, y] = project(shape[i], shape[i + 1], shape[i + 2]);
        painter.line(lastX, lastY, x, y, 1, [0.45, 0.62, 0.9], 0.085);
        lastX = x;
        lastY = y;
      }
    }
    const alpha = 0.34 * Math.min(1.6, 20_000 / count);
    for (let i = 0; i < count; i++) {
      const [x, y] = project(
        cloud[i * 3],
        cloud[i * 3 + 1],
        cloud[i * 3 + 2]
      );
      const band = Math.floor((i / count) * COLOR_BANDS);
      painter.disc(x, y, 1.15, this.colors[band], alpha);
    }
    this.leaders().forEach((index, item) => {
      const color = TRIO[item === 0 ? 1 : 2];
      const path = this.history[item].map(point => project(...point));
      for (let i = 1; i < path.length; i++) {
        painter.line(...path[i - 1], ...path[i], 2.2, color, 0.85 * (i / path.length) ** 2);
      }
      const [x, y] = project(
        cloud[index * 3],
        cloud[index * 3 + 1],
        cloud[index * 3 + 2]
      );
      painter.disc(x, y, 20, color, 0.9, 'glow');
      painter.disc(x, y, 4.2, WHITE, 1, 'solid');
    });
  }

  curves(difference: number) {
    return REFINEMENTS.map(refinement =>
      divergenceCurve(
        offset => {
          const point = Float64Array.from(this.origin);
          point[0] += offset;
          return {
            advance: duration => {
              const count = Math.round(duration / LORENZ_STEP);
              for (let i = 0; i < count; i++) {
                advanceCloud(point, this.rho, LORENZ_STEP);
              }
            },
            position: () => Array.from(point),
          };
        },
        difference * SIZE,
        refinement,
        60,
        SIZE
      )
    );
  }

  /** 拖动任何地方都是转动视角，粒子照常走 */
  press(x: number, y: number) {
    this.grip = { x, y };
    return true;
  }
  drag(x: number, y: number) {
    if (!this.grip) return;
    this.azimuth += (x - this.grip.x) * 0.008;
    this.elevation = Math.max(
      -1.4,
      Math.min(1.4, this.elevation + (y - this.grip.y) * 0.006)
    );
    this.grip = { x, y };
  }
  release() {
    this.grip = null;
  }
  isGrabbable() {
    return true;
  }
}
