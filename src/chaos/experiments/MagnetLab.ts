import { divergenceCurve, REFINEMENTS } from '../core/divergence';
import {
  DEFAULT_MAGNETS,
  MAGNET_STEP,
  capturedBy,
  stepMagnets,
  type Point,
} from '../core/magnets';
import { TRIO, WHITE } from '../render/colors';
import { MAGNET_MAP } from '../render/maps';
import type { Painter, Rgb } from '../render/Painter';
import { Trails, type Experiment, type Stage } from './types';

const BALLS = 60;
const SAMPLE_STEPS = 3;
/** 画面从中心到边是多少单位 */
export const MAGNET_HALF = 2.1;
const MAGNET_LIMIT = 1.75;
const GRAB_RADIUS = 28;
const OUTLINE: Rgb = [0.02, 0.03, 0.06];

/** 六十个摆锤几乎从同一处放手，看各自停在哪块磁铁上 */
export class MagnetLab implements Experiment {
  readonly speed = 1.6;
  readonly map = {
    program: MAGNET_MAP,
    home: { x: 0, y: 0, half: MAGNET_HALF },
    uniforms: () => ({ magnets: this.magnets.flat() }),
  };
  magnets: Point[] = DEFAULT_MAGNETS.map(([x, y]) => [x, y]);
  start: Point = [-1.695, 0.127];

  private steps = 0;
  private leftover = 0;
  private difference = 0.001;
  private balls: Array<{ state: Float64Array; result: number }> = [];
  private readonly trails = new Trails(BALLS, 60);
  private grabbed: { magnet: number } | 'start' | null = null;

  constructor() {
    this.launch(this.difference);
  }

  get time() {
    return this.steps * MAGNET_STEP;
  }
  get held() {
    return this.grabbed !== null;
  }
  get tally(): number[] {
    const counts = [0, 0, 0, 0];
    for (const { result } of this.balls) counts[result < 0 ? 3 : result]++;
    return counts;
  }

  resetMagnets() {
    this.magnets = DEFAULT_MAGNETS.map(([x, y]) => [x, y]);
  }

  launch(difference: number) {
    this.difference = difference;
    this.steps = 0;
    this.leftover = 0;
    this.trails.clear();
    this.balls = Array.from({ length: BALLS }, (_, index) => ({
      state: Float64Array.of(
        this.start[0] + (index / (BALLS - 1) - 0.5) * difference,
        this.start[1],
        0,
        0
      ),
      result: -1,
    }));
  }

  advance(duration: number) {
    this.leftover += duration;
    while (this.leftover >= MAGNET_STEP) {
      this.leftover -= MAGNET_STEP;
      this.steps++;
      const sampling = this.steps % SAMPLE_STEPS === 0;
      if (sampling) this.trails.advance();
      this.balls.forEach((ball, index) => {
        stepMagnets(ball.state, this.magnets, MAGNET_STEP);
        if (ball.result < 0) {
          ball.result = capturedBy(ball.state, this.magnets);
        }
        if (sampling) this.trails.set(index, ball.state[0], ball.state[1]);
      });
    }
  }

  draw(painter: Painter, stage: Stage) {
    const { cx, cy, radius } = stage;
    const scale = radius / MAGNET_HALF;
    // 小屏幕上画小一点
    const size = Math.max(0.6, Math.min(1, radius / 230));
    this.magnets.forEach(([x, y], index) => {
      const screenX = cx + x * scale;
      const screenY = cy - y * scale;
      painter.disc(screenX, screenY, 17 * size, OUTLINE, 0.85, 'solid');
      painter.disc(screenX, screenY, 14.5 * size, WHITE, 1, 'solid');
      painter.disc(screenX, screenY, 11 * size, TRIO[index], 1, 'solid');
    });
    this.balls.forEach(({ state, result }, index) => {
      const color = result < 0 ? WHITE : TRIO[result];
      this.trails.forEach(index, (x0, y0, x1, y1, age) =>
        painter.line(
          cx + x0 * scale,
          cy - y0 * scale,
          cx + x1 * scale,
          cy - y1 * scale,
          1.4,
          color,
          0.42 * age * age
        )
      );
      const x = cx + state[0] * scale;
      const y = cy - state[1] * scale;
      painter.disc(x, y, 4.6 * size, OUTLINE, 0.8, 'solid');
      painter.disc(x, y, 3.2 * size, WHITE, 1, 'solid');
    });
    // 起点
    const startX = cx + this.start[0] * scale;
    const startY = cy - this.start[1] * scale;
    painter.disc(startX, startY, 24, WHITE, 0.4, 'glow');
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      painter.line(
        startX + dx * 6,
        startY + dy * 6,
        startX + dx * 13,
        startY + dy * 13,
        1.6,
        WHITE,
        0.9
      );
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
              const count = Math.round(duration / MAGNET_STEP);
              for (let i = 0; i < count; i++) {
                stepMagnets(state, this.magnets, MAGNET_STEP);
              }
            },
            position: () => [state[0], state[1]],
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
    const magnet = this.magnetAt(x, y, stage);
    if (magnet >= 0) {
      this.grabbed = { magnet };
      return true;
    }
    const [px, py] = this.toPlace(x, y, stage);
    if (Math.max(Math.abs(px), Math.abs(py)) > MAGNET_HALF) return false;
    this.grabbed = 'start';
    this.drag(x, y, stage);
    return true;
  }

  drag(x: number, y: number, stage: Stage) {
    if (this.grabbed === null) return;
    const [px, py] = this.toPlace(x, y, stage);
    const limit = this.grabbed === 'start' ? MAGNET_HALF - 0.05 : MAGNET_LIMIT;
    const place: Point = [
      Math.max(-limit, Math.min(limit, px)),
      Math.max(-limit, Math.min(limit, py)),
    ];
    if (this.grabbed === 'start') this.start = place;
    else this.magnets[this.grabbed.magnet] = place;
    this.launch(this.difference);
  }

  release() {
    this.grabbed = null;
  }

  isGrabbable(x: number, y: number, stage: Stage) {
    return this.magnetAt(x, y, stage) >= 0;
  }

  private toPlace(x: number, y: number, { cx, cy, radius }: Stage): Point {
    const scale = MAGNET_HALF / radius;
    return [(x - cx) * scale, (cy - y) * scale];
  }

  private magnetAt(x: number, y: number, stage: Stage): number {
    const [px, py] = this.toPlace(x, y, stage);
    const reach = (GRAB_RADIUS * MAGNET_HALF) / stage.radius;
    return this.magnets.findIndex(
      ([mx, my]) => Math.hypot(mx - px, my - py) < reach
    );
  }
}
