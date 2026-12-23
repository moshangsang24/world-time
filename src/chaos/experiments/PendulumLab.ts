import { divergenceCurve, REFINEMENTS } from '../core/divergence';
import { PENDULUM_STEP, pendulumTip, stepPendulum } from '../core/pendulum';
import { spectrum, WHITE } from '../render/colors';
import { PENDULUM_MAP } from '../render/maps';
import type { Painter } from '../render/Painter';
import { Trails, type Experiment, type Stage } from './types';

const DEGREE = Math.PI / 180;
const TRAIL_STEPS = 4;
const TRAIL_LENGTH = 26;
const GRAB_RADIUS = 34;

const wrap = (angle: number) =>
  angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2));

/** 几百根双摆叠在一起放手 */
export class PendulumLab implements Experiment {
  readonly speed = 1;
  readonly map = {
    program: PENDULUM_MAP,
    home: { x: 0, y: 0, half: Math.PI },
  };
  /** 上摆、下摆的起始角度（弧度） */
  start: [number, number] = [2.05, 2.45];

  private steps = 0;
  private difference = 0.1;
  private grabbed: 0 | 1 | null = null;
  private readonly states: Float64Array[];
  private readonly trails: Trails;

  constructor(private readonly count: number) {
    this.states = Array.from({ length: count }, () => new Float64Array(4));
    this.trails = new Trails(count, TRAIL_LENGTH);
  }

  get time() {
    return this.steps * PENDULUM_STEP;
  }
  get held() {
    return this.grabbed !== null;
  }

  launch(difference: number) {
    this.difference = difference;
    this.steps = 0;
    this.trails.clear();
    this.states.forEach((state, index) => {
      state.fill(0);
      state[0] =
        this.start[0] +
        (index / (this.count - 1) - 0.5) * difference * DEGREE;
      state[1] = this.start[1];
    });
  }

  private leftover = 0;
  advance(duration: number) {
    this.leftover += duration;
    while (this.leftover >= PENDULUM_STEP) {
      this.leftover -= PENDULUM_STEP;
      this.steps++;
      for (const state of this.states) stepPendulum(state, PENDULUM_STEP);
      if (this.steps % TRAIL_STEPS === 0) {
        this.trails.advance();
        this.states.forEach((state, index) =>
          this.trails.set(index, ...pendulumTip(state))
        );
      }
    }
  }

  draw(painter: Painter, stage: Stage) {
    const { cx, cy, radius } = stage;
    const arm = radius * 0.48;
    // 根数少时每根亮一点；画面小时线挤在一起，要暗一点
    const strength = (420 / this.count) * Math.min(1, radius / 230);
    this.states.forEach((state, index) => {
      const position = index / (this.count - 1);
      const color = spectrum(position, 0.6);
      this.trails.forEach(index, (x0, y0, x1, y1, age) =>
        painter.line(
          cx + x0 * arm,
          cy + y0 * arm,
          cx + x1 * arm,
          cy + y1 * arm,
          1.3,
          color,
          0.3 * strength * age * age
        )
      );
      const x = cx + Math.sin(state[0]) * arm;
      const y = cy + Math.cos(state[0]) * arm;
      const [tipX, tipY] = pendulumTip(state);
      const endX = cx + tipX * arm;
      const endY = cy + tipY * arm;
      painter.line(cx, cy, x, y, 1.7, color, 0.11 * strength);
      painter.line(x, y, endX, endY, 1.7, color, 0.11 * strength);
      painter.disc(x, y, 2.6, color, 0.3 * strength);
      painter.disc(endX, endY, 2.9, spectrum(position, 0.7), 0.7 * strength);
    });
    painter.disc(cx, cy, 5, [0.9, 0.93, 0.96], 1, 'solid');
    if (this.time === 0) {
      // 还没放手：圈出可以拖的两个摆锤
      for (const [x, y] of this.bobs(stage)) {
        painter.disc(x, y, 26, WHITE, 0.35, 'glow');
      }
    }
  }

  curves(difference: number) {
    return REFINEMENTS.map(refinement =>
      divergenceCurve(
        offset => {
          const state = Float64Array.of(
            this.start[0] + offset,
            this.start[1],
            0,
            0
          );
          return {
            advance: duration => {
              const count = Math.round(duration / PENDULUM_STEP);
              for (let i = 0; i < count; i++) stepPendulum(state, PENDULUM_STEP);
            },
            position: () => pendulumTip(state),
          };
        },
        difference * DEGREE,
        refinement,
        40,
        2
      )
    );
  }

  /** 从地图上选的角度放手 */
  setStart(upper: number, lower: number) {
    this.start = [wrap(upper), wrap(lower)];
  }

  press(x: number, y: number, stage: Stage) {
    const nearest = this.nearestBob(x, y, stage);
    if (nearest === null) return false;
    this.grabbed = nearest;
    const middle = this.states[this.count >> 1];
    this.setStart(middle[0], middle[1]);
    this.launch(this.difference);
    this.drag(x, y, stage);
    return true;
  }

  drag(x: number, y: number, { cx, cy, radius }: Stage) {
    if (this.grabbed === null) return;
    const [upper, lower] = this.start;
    if (this.grabbed === 0) {
      this.setStart(Math.atan2(x - cx, y - cy), lower);
    } else {
      const arm = radius * 0.48;
      this.setStart(
        upper,
        Math.atan2(
          x - cx - Math.sin(upper) * arm,
          y - cy - Math.cos(upper) * arm
        )
      );
    }
    this.launch(this.difference);
  }

  release() {
    this.grabbed = null;
  }

  isGrabbable(x: number, y: number, stage: Stage) {
    return this.nearestBob(x, y, stage) !== null;
  }

  private bobs({ cx, cy, radius }: Stage): Array<[number, number]> {
    const arm = radius * 0.48;
    const state = this.states[this.count >> 1];
    const [tipX, tipY] = pendulumTip(state);
    return [
      [cx + Math.sin(state[0]) * arm, cy + Math.cos(state[0]) * arm],
      [cx + tipX * arm, cy + tipY * arm],
    ];
  }

  private nearestBob(x: number, y: number, stage: Stage): 0 | 1 | null {
    const [upper, lower] = this.bobs(stage).map(([bobX, bobY]) =>
      Math.hypot(bobX - x, bobY - y)
    );
    if (Math.min(upper, lower) > GRAB_RADIUS) return null;
    return lower <= upper ? 1 : 0;
  }
}
