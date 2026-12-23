import type { DivergenceCurve } from '../core/divergence';
import type { MapProgram, MapView } from '../render/GridMap';
import type { Painter } from '../render/Painter';

/** 实验画面的可用区域（CSS 像素）：中心、放得下的圆的半径，以及宽高的一半 */
export interface Stage {
  cx: number;
  cy: number;
  radius: number;
  halfWidth: number;
  halfHeight: number;
}

export interface Experiment {
  /** 每秒真实时间推进多少实验时间 */
  readonly speed: number;
  readonly time: number;
  /** 正被手指按住，时间先停下 */
  readonly held: boolean;
  /** 混沌地图；没有的实验省略 */
  readonly map?: {
    program: MapProgram;
    home: MapView;
    uniforms?: () => Record<string, number[]>;
  };
  /** 每个结局有多少个；最后一项是还没有结局的 */
  readonly tally?: number[];

  /** 从当前设定的起点重新开始，各次运行最多相差 difference（1、0.1、0.01……） */
  launch: (difference: number) => void;
  advance: (duration: number) => void;
  draw: (painter: Painter, stage: Stage) => void;
  curves: (difference: number) => DivergenceCurve[];

  /** 按下；返回 false 表示这里没有可拖的东西 */
  press: (x: number, y: number, stage: Stage) => boolean;
  drag: (x: number, y: number, stage: Stage) => void;
  /** 松手 */
  release: () => void;
  /** 鼠标停在能拖的东西上 */
  isGrabbable: (x: number, y: number, stage: Stage) => boolean;
}

/**
 * 一群几乎重合的东西该画多亮：离邻居越近越淡，叠在一起才不会过曝成一片白；
 * 离得很远、已经不成片时也变淡，退成背景里的细尘。gap 是到邻居的像素距离。
 */
export const veil = (gap: number, strongest: number, scatter = 70): number =>
  Math.min(strongest, 0.012 + gap * strongest * 0.45) /
  (1 + (gap / scatter) ** 2);

/** 环形轨迹：每个物体记最近 length 个位置 */
export class Trails {
  private readonly points: Float32Array;
  private head = -1;
  private filled = 0;

  constructor(
    readonly count: number,
    readonly length: number
  ) {
    this.points = new Float32Array(count * length * 2);
  }

  clear() {
    this.head = -1;
    this.filled = 0;
  }

  /** 每次采样先调用一次，再对每个物体调用 set */
  advance() {
    this.head = (this.head + 1) % this.length;
    this.filled = Math.min(this.length, this.filled + 1);
  }

  set(item: number, x: number, y: number) {
    const at = (item * this.length + this.head) * 2;
    this.points[at] = x;
    this.points[at + 1] = y;
  }

  /** 从旧到新依次给出线段；position 是线段末端在整条里的位置，1 为最新 */
  forEach(
    item: number,
    callback: (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      position: number
    ) => void
  ) {
    const { points, length, filled, head } = this;
    for (let i = 1; i < filled; i++) {
      const from =
        (item * length + ((head - filled + i + length) % length)) * 2;
      const to =
        (item * length + ((head - filled + i + 1 + length) % length)) * 2;
      callback(
        points[from],
        points[from + 1],
        points[to],
        points[to + 1],
        (length - filled + i + 1) / length
      );
    }
  }
}
