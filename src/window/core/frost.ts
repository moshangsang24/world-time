import { type Random } from './math';

// 窗上的冰花。很多枝尖同时从窗边往里长，隔一段向两侧约 60° 分叉，
// 碰到别的冰就停，所以会自然分成一片一片。
// 一次长完，每一段记下出生的时刻；画的时候按时刻显示，就能前后播放。

interface Tip {
  x: number;
  y: number;
  angle: number;
  life: number;
  width: number;
  depth: number;
  id: number;
  parent: number;
  bend: number;
  age: number;
  nextBranch: number;
}

export interface FrostSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  width: number;
  /** 冰有多厚，0–1 */
  thickness: number;
  /** 出生时刻，0–1 */
  birth: number;
}

const STEP = 2.6;
const CELL = 2.4;
const GENERATIONS = 340;
const THICKNESS = [1, 0.86, 0.7, 0.6];

export class FrostGrowth {
  private readonly columns: number;
  private readonly rows: number;
  private readonly occupied: Int32Array;
  private tips: Tip[] = [];
  private lastId = 0;
  private generation = 0;

  constructor(
    private readonly width: number,
    private readonly height: number,
    private readonly random: Random
  ) {
    this.columns = Math.ceil(width / CELL);
    this.rows = Math.ceil(height / CELL);
    this.occupied = new Int32Array(this.columns * this.rows);
    this.plant();
  }

  get done(): boolean {
    return this.tips.length === 0 || this.generation >= GENERATIONS;
  }

  /** 所有枝尖往前走一步 */
  grow(draw: (segment: FrostSegment) => void) {
    const { random } = this;
    const birth = this.generation++ / GENERATIONS;
    const next: Tip[] = [];
    for (const tip of this.tips) {
      tip.age++;
      tip.angle += tip.bend + (random() - 0.5) * 0.035;
      const x = tip.x + Math.cos(tip.angle) * STEP;
      const y = tip.y + Math.sin(tip.angle) * STEP;
      const left = 1 - tip.age / tip.life;
      if (left <= 0) continue;
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) continue;

      const cell =
        Math.floor(y / CELL) * this.columns + Math.floor(x / CELL);
      const owner = this.occupied[cell];
      const leavingParent = tip.age < 4 && owner === tip.parent;
      if (owner !== 0 && owner !== tip.id && !leavingParent) continue;
      this.occupied[cell] = tip.id;

      draw({
        x0: tip.x,
        y0: tip.y,
        x1: x,
        y1: y,
        width: Math.max(0.9, tip.width * (0.35 + 0.65 * left)),
        thickness: (0.42 + 0.5 * left) * THICKNESS[tip.depth],
        birth,
      });
      tip.x = x;
      tip.y = y;
      next.push(tip);
      if (tip.depth < 3 && tip.age >= tip.nextBranch) this.branch(tip, next);
    }
    this.tips = next;
  }

  private branch(tip: Tip, next: Tip[]) {
    const { random } = this;
    tip.nextBranch = tip.age + [3.4, 4.2, 5][tip.depth] + random() * 1.6;
    const life =
      (tip.life - tip.age) *
      [0.52, 0.42, 0.34][tip.depth] *
      (0.7 + 0.5 * random());
    if (life <= 3) return;
    for (const side of [-1, 1]) {
      if (random() > 0.93) continue;
      next.push({
        x: tip.x,
        y: tip.y,
        angle: tip.angle + side * (1 + 0.07 * random()),
        life,
        width: tip.width * 0.62,
        depth: tip.depth + 1,
        id: ++this.lastId,
        parent: tip.id,
        bend: tip.bend * 0.5 - side * 0.006,
        age: 0,
        nextBranch: 3 + random() * 3,
      });
    }
  }

  private plant() {
    const { width, height, random } = this;
    const long = Math.max(width, height);
    const count = Math.round((width + height) / 18);
    for (let index = 0; index < count; index++) {
      const along = random() * 2 * (width + height);
      let [x, y, inward] = [0, 0, 0];
      if (along < width) [x, y, inward] = [along, 2, Math.PI / 2];
      else if (along < 2 * width) {
        [x, y, inward] = [along - width, height - 3, -Math.PI / 2];
      } else if (along < 2 * width + height) {
        [x, y, inward] = [2, along - 2 * width, 0];
      } else {
        [x, y, inward] = [width - 3, along - 2 * width - height, Math.PI];
      }
      // 靠近窗角的长得更大，下面两个角最冷
      const corner =
        Math.min(
          Math.hypot(x, y - height),
          Math.hypot(x - width, y - height),
          1.25 * Math.hypot(x, y),
          1.25 * Math.hypot(x - width, y)
        ) / long;
      const toCenter = Math.atan2(height * 0.42 - y, width * 0.52 - x);
      const turn = Math.atan2(
        Math.sin(toCenter - inward),
        Math.cos(toCenter - inward)
      );
      this.tips.push({
        x,
        y,
        angle: inward + turn * 0.45 + (random() - 0.5) * 0.7,
        life:
          (48 + random() * 62) * Math.min(1, width / 1100) +
          Math.max(0, 0.36 - corner) * 0.31 * long * (0.35 + 0.65 * random()),
        width: 3.6,
        depth: 0,
        id: ++this.lastId,
        parent: 0,
        bend: (random() - 0.5) * 0.022,
        age: 0,
        nextBranch: 3 + random() * 2,
      });
    }
  }
}
