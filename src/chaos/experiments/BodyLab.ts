import {
  advanceBodies,
  center,
  cloneSystem,
  createBodies,
  escapedBody,
  type BodyPreset,
  type BodySystem,
} from '../core/bodies';
import { divergenceCurve, REFINEMENTS } from '../core/divergence';
import { TRIO, WHITE } from '../render/colors';
import type { Painter } from '../render/Painter';
import { Trails, veil, type Experiment, type Stage } from './types';

const WORLDS = 50;
const SAMPLE_INTERVAL = 0.0125;
const GHOST_EVERY = 4;
const GRAB_RADIUS = 30;
/** 拖出的箭头换算成速度 */
const PUSH_SCALE = 0.5;
const MAX_PUSH = 0.8;
const MIN_VIEW = 1.4;
const MAX_VIEW = 4;
/** 飞到这么远的平行世界不再算 */
const GONE = 14;

/** 三体：一个主世界加五十个只差一点点的平行世界 */
export class BodyLab implements Experiment {
  readonly speed = 1.25;
  time = 0;
  preset: BodyPreset = 'eight';

  private initial: BodySystem = createBodies('eight');
  private main: BodySystem = cloneSystem(this.initial);
  private ghosts: Array<{ system: BodySystem; escaped: number }> = [];
  private readonly mainTrails = new Trails(3, 480);
  private readonly ghostTrails = new Trails(WORLDS * 3, 46);
  private difference = 0.001;
  private viewRadius = MIN_VIEW;
  private samples = 0;
  private leftover = 0;
  private pull: { body: number; x: number; y: number } | null = null;

  constructor() {
    this.launch(this.difference);
  }

  get held() {
    return this.pull !== null;
  }
  get masses() {
    return this.initial.masses;
  }

  /** 黄、蓝、红星被甩出去的世界数，以及还没分出来的 */
  get tally(): number[] {
    const counts = [0, 0, 0, 0];
    for (const { escaped } of this.ghosts) counts[escaped < 0 ? 3 : escaped]++;
    return counts;
  }

  load(preset: BodyPreset) {
    this.preset = preset;
    this.initial = createBodies(preset);
    this.viewRadius = MIN_VIEW;
  }

  /** 从现在的位置接着走，但换了质量或被推了一下 */
  private branch(change: (system: BodySystem) => void) {
    const next = cloneSystem(this.main);
    change(next);
    this.initial = center(next);
    const { viewRadius } = this;
    this.launch(this.difference);
    this.viewRadius = viewRadius;
  }

  setMass(body: number, mass: number) {
    this.branch(({ masses }) => {
      masses[body] = mass;
    });
  }

  /** 随便挑一颗星，朝随便一个方向轻推 */
  nudge() {
    const body = Math.floor(Math.random() * 3);
    const angle = Math.random() * Math.PI * 2;
    this.push(body, Math.cos(angle) * 0.25, Math.sin(angle) * 0.25);
  }

  private push(body: number, vx: number, vy: number) {
    this.branch(({ state }) => {
      state[6 + 2 * body] += vx;
      state[7 + 2 * body] += vy;
    });
  }

  launch(difference: number) {
    this.difference = difference;
    this.time = 0;
    this.samples = 0;
    this.leftover = 0;
    this.main = cloneSystem(this.initial);
    this.ghosts = Array.from({ length: WORLDS }, (_, index) => {
      const system = cloneSystem(this.initial);
      system.state[0] += (index / (WORLDS - 1) - 0.5) * difference;
      return { system, escaped: -1 };
    });
    this.mainTrails.clear();
    this.ghostTrails.clear();
  }

  advance(duration: number) {
    this.leftover += duration;
    while (this.leftover >= SAMPLE_INTERVAL) {
      this.leftover -= SAMPLE_INTERVAL;
      this.time += SAMPLE_INTERVAL;
      this.samples++;
      advanceBodies(this.main, SAMPLE_INTERVAL);
      this.mainTrails.advance();
      for (let i = 0; i < 3; i++) {
        this.mainTrails.set(
          i,
          this.main.state[2 * i],
          this.main.state[2 * i + 1]
        );
      }
      if (this.samples % GHOST_EVERY === 0) this.advanceGhosts();
    }
    this.followView(duration);
  }

  private advanceGhosts() {
    this.ghostTrails.advance();
    this.ghosts.forEach((ghost, index) => {
      const { system } = ghost;
      const { state } = system;
      const { escaped } = ghost;
      const gone =
        escaped >= 0 &&
        Math.hypot(state[2 * escaped], state[2 * escaped + 1]) > GONE;
      if (!gone) {
        advanceBodies(system, SAMPLE_INTERVAL * GHOST_EVERY);
        if (escaped < 0) ghost.escaped = escapedBody(system);
      }
      for (let i = 0; i < 3; i++) {
        this.ghostTrails.set(index * 3 + i, state[2 * i], state[2 * i + 1]);
      }
    });
  }

  /** 镜头慢慢拉远，跟上还没飞走的星 */
  private followView(duration: number) {
    const { state } = this.main;
    let extent = 0;
    for (let i = 0; i < 3; i++) {
      extent = Math.max(extent, Math.hypot(state[2 * i], state[2 * i + 1]));
    }
    const target = Math.min(MAX_VIEW, Math.max(MIN_VIEW, extent * 1.2));
    // 拉远快、推近慢，免得忽大忽小
    const rate = target > this.viewRadius ? 1.6 : 0.12;
    this.viewRadius +=
      (target - this.viewRadius) * (1 - Math.exp(-duration * rate));
  }

  /** 每单位多少像素。轨道多是扁的，横向放得下就把纵向撑满一些 */
  private scale({ halfWidth, halfHeight }: Stage): number {
    return Math.min(halfWidth, halfHeight * 1.45) / this.viewRadius;
  }

  private toScreen(stage: Stage, x: number, y: number) {
    const scale = this.scale(stage);
    return [stage.cx + x * scale, stage.cy - y * scale] as const;
  }

  draw(painter: Painter, stage: Stage) {
    const scale = this.scale(stage);
    const { cx, cy } = stage;
    const strands = (
      trails: Trails,
      item: number,
      width: number,
      alpha: number
    ) => {
      const color = TRIO[item % 3];
      trails.forEach(item, (x0, y0, x1, y1, age) =>
        painter.line(
          cx + x0 * scale,
          cy - y0 * scale,
          cx + x1 * scale,
          cy - y1 * scale,
          width * (0.35 + 0.65 * age),
          color,
          alpha * age ** 1.6
        )
      );
    };

    this.ghosts.forEach(({ system: { state } }, index) => {
      const near = (this.ghosts[index + 1] ?? this.ghosts[index - 1]).system
        .state;
      for (let i = 0; i < 3; i++) {
        const gap =
          Math.hypot(
            state[2 * i] - near[2 * i],
            state[2 * i + 1] - near[2 * i + 1]
          ) * scale;
        const strength = veil(gap, 0.42, 400);
        strands(this.ghostTrails, index * 3 + i, 1.1, strength);
        const [x, y] = this.toScreen(stage, state[2 * i], state[2 * i + 1]);
        painter.disc(x, y, 2, TRIO[i], Math.min(0.9, strength * 2.2));
      }
    });

    for (let i = 0; i < 3; i++) {
      strands(this.mainTrails, i, 9, 0.12);
      strands(this.mainTrails, i, 2.4, 0.9);
      const [x, y] = this.toScreen(
        stage,
        this.main.state[2 * i],
        this.main.state[2 * i + 1]
      );
      const size = 2.6 + 3.9 * Math.cbrt(this.main.masses[i]);
      painter.disc(x, y, size * 6, TRIO[i], 0.9, 'glow');
      painter.disc(x, y, size, WHITE, 1, 'solid');
    }

    if (this.pull) this.drawArrow(painter, stage, this.pull);
  }

  private drawArrow(
    painter: Painter,
    stage: Stage,
    { body, x, y }: { body: number; x: number; y: number }
  ) {
    const { state } = this.main;
    const [fromX, fromY] = this.toScreen(
      stage,
      state[2 * body],
      state[2 * body + 1]
    );
    const [toX, toY] = this.toScreen(stage, x, y);
    const length = Math.hypot(toX - fromX, toY - fromY);
    if (length < 8) return;
    const ux = (toX - fromX) / length;
    const uy = (toY - fromY) / length;
    painter.line(fromX, fromY, toX, toY, 2, WHITE, 0.9);
    for (const side of [1, -1]) {
      painter.line(
        toX,
        toY,
        toX - ux * 11 + uy * 7 * side,
        toY - uy * 11 - ux * 7 * side,
        2,
        WHITE,
        0.9
      );
    }
  }

  curves(difference: number) {
    return REFINEMENTS.map(refinement =>
      divergenceCurve(
        offset => {
          const system = cloneSystem(this.initial);
          system.state[0] += offset;
          return {
            advance: duration => advanceBodies(system, duration),
            position: () => Array.from(system.state.subarray(0, 6)),
          };
        },
        difference,
        refinement,
        60,
        1
      )
    );
  }

  press(x: number, y: number, stage: Stage) {
    const body = this.bodyAt(x, y, stage);
    if (body < 0) return false;
    this.pull = {
      body,
      x: this.main.state[2 * body],
      y: this.main.state[2 * body + 1],
    };
    return true;
  }

  drag(x: number, y: number, stage: Stage) {
    if (!this.pull) return;
    const { cx, cy } = stage;
    const scale = 1 / this.scale(stage);
    const { body } = this.pull;
    const fromX = this.main.state[2 * body];
    const fromY = this.main.state[2 * body + 1];
    let dx = (x - cx) * scale - fromX;
    let dy = (cy - y) * scale - fromY;
    const longest = MAX_PUSH / PUSH_SCALE;
    const shrink = Math.min(1, longest / Math.max(1e-9, Math.hypot(dx, dy)));
    dx *= shrink;
    dy *= shrink;
    this.pull = { body, x: fromX + dx, y: fromY + dy };
  }

  release() {
    if (!this.pull) return;
    const { body, x, y } = this.pull;
    this.pull = null;
    const vx = (x - this.main.state[2 * body]) * PUSH_SCALE;
    const vy = (y - this.main.state[2 * body + 1]) * PUSH_SCALE;
    if (Math.hypot(vx, vy) > 0.01) this.push(body, vx, vy);
  }

  isGrabbable(x: number, y: number, stage: Stage) {
    return this.bodyAt(x, y, stage) >= 0;
  }

  private bodyAt(x: number, y: number, stage: Stage): number {
    let nearest = -1;
    let distance = GRAB_RADIUS;
    for (let i = 0; i < 3; i++) {
      const [bodyX, bodyY] = this.toScreen(
        stage,
        this.main.state[2 * i],
        this.main.state[2 * i + 1]
      );
      const gap = Math.hypot(bodyX - x, bodyY - y);
      if (gap < distance) {
        nearest = i;
        distance = gap;
      }
    }
    return nearest;
  }
}
