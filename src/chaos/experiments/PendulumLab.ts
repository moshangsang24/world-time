import { divergenceCurve, REFINEMENTS } from '../core/divergence';
import { PENDULUM_STEP, pendulumTip, stepPendulum } from '../core/pendulum';
import { spectrum, TRIO, WHITE } from '../render/colors';
import { PENDULUM_MAP } from '../render/maps';
import type { Painter } from '../render/Painter';
import { Trails, veil, type Experiment, type Stage } from './types';

const DEGREE = Math.PI / 180;
const TRAIL_STEPS = 4;
const TRAIL_LENGTH = 26;
/** 三根主角的轨迹留约 5 秒 */
const LEADER_LENGTH = 310;
const LEADER_COLORS = [TRIO[1], TRIO[0], TRIO[2]];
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
  private readonly leaderTrails = new Trails(3, LEADER_LENGTH);
  /** 着重画的三根：两端和正中 */
  private readonly leaders: number[];

  constructor(private readonly count: number) {
    this.states = Array.from({ length: count }, () => new Float64Array(4));
    this.trails = new Trails(count, TRAIL_LENGTH);
    this.leaders = [0, count >> 1, count - 1];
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
    this.leaderTrails.clear();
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
        this.leaderTrails.advance();
        this.leaders.forEach((index, item) =>
          this.leaderTrails.set(item, ...pendulumTip(this.states[index]))
        );
      }
    }
  }

  draw(painter: Painter, stage: Stage) {
    const { cx, cy, radius } = stage;
    const arm = radius * 0.48;
    const tips = this.states.map(pendulumTip);
    // 根数少时间隔本来就大，换算成同样的密度
    const density = this.count / 420;

    this.states.forEach((state, index) => {
      const [tipX, tipY] = tips[index];
      const [nextX, nextY] = tips[index + 1] ?? tips[index - 1];
      const gap = Math.hypot(tipX - nextX, tipY - nextY) * arm * density;
      const strength = veil(gap, 0.24);
      const color = spectrum(index / (this.count - 1), 0.6);
      this.trails.forEach(index, (x0, y0, x1, y1, age) =>
        painter.line(
          cx + x0 * arm,
          cy + y0 * arm,
          cx + x1 * arm,
          cy + y1 * arm,
          1.2,
          color,
          strength * age * age
        )
      );
      const x = cx + Math.sin(state[0]) * arm;
      const y = cy + Math.cos(state[0]) * arm;
      const endX = cx + tipX * arm;
      const endY = cy + tipY * arm;
      painter.line(cx, cy, x, y, 1.4, color, strength * 0.16);
      painter.line(x, y, endX, endY, 1.4, color, strength * 0.4);
      painter.disc(endX, endY, 1.7, color, Math.max(0.1, strength * 2.4));
    });

    this.leaders.forEach((index, item) => {
      const color = LEADER_COLORS[item];
      this.leaderTrails.forEach(item, (x0, y0, x1, y1, age) => {
        const ends = [
          cx + x0 * arm,
          cy + y0 * arm,
          cx + x1 * arm,
          cy + y1 * arm,
        ] as const;
        painter.line(...ends, 8, color, 0.1 * age ** 2);
        painter.line(...ends, 1.9, color, 0.9 * age ** 1.7);
      });
      const state = this.states[index];
      const x = cx + Math.sin(state[0]) * arm;
      const y = cy + Math.cos(state[0]) * arm;
      const endX = cx + tips[index][0] * arm;
      const endY = cy + tips[index][1] * arm;
      painter.line(cx, cy, x, y, 2, color, 0.6);
      painter.line(x, y, endX, endY, 2, color, 0.6);
      painter.disc(x, y, 4, color, 1, 'solid');
      painter.disc(endX, endY, 26, color, 0.7, 'glow');
      painter.disc(endX, endY, 5.5, WHITE, 1, 'solid');
    });
    painter.disc(cx, cy, 4.5, [0.9, 0.93, 0.96], 1, 'solid');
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
