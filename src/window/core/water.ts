import { clamp, type Random } from './math';

// 玻璃上的水。坐标是像素，y 向下。
// 细小的水珠很多但不动，按格子存，一格一颗；大一点的才当作会动的水滴。

export interface Drop {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  /** 半径超过它才滑得动 */
  grip: number;
  /** 还要停多久（秒） */
  pause: number;
  /** 竖向拉长多少，1 是圆的 */
  stretch: number;
  /** 形状的随机相位 */
  phase: number;
  /** 离上次留下小水珠滑了多远 */
  travelled: number;
  /** 从雾里渗出来的，滑得慢 */
  lazy: boolean;
}

/** 每颗水珠 6 个数：x、y、横半径、竖半径、形状起伏、相位 */
export const BEAD_STRIDE = 6;
/** 每段擦痕 5 个数：起点、终点、半径 */
export const SWEEP_STRIDE = 5;

export interface WaterInput {
  rain: number;
  snow: number;
  /** 玻璃上的雾，0–1 */
  fog: number;
  /** 冻住了：不再滑，慢慢变干 */
  frozen: boolean;
}

const CELL = 9;
const HASH = 40;
const MAX_BEAD = 4.4;

export class GlassWater {
  drops: Drop[] = [];
  /** 上次取走之后新出现的小水珠 */
  newBeads: number[] = [];
  /** 上次取走之后被扫干净的地方；小水珠要擦掉 */
  sweeps: number[] = [];
  /** 其中连雾也带走的（大水滴滑过） */
  tracks: number[] = [];

  /** 以 1000 px 高的窗为准的缩放 */
  readonly unit: number;
  private readonly cell: number;
  private readonly columns: number;
  private readonly rows: number;
  /** 每格一颗：x、y、r、相位；r 为 0 表示空 */
  private readonly beads: Float32Array;
  private readonly buckets = new Map<number, Drop[]>();
  private spawnCarry = 0;
  private beadCarry = 0;
  /** 手指推着的水 */
  private pushed = 0;

  constructor(
    readonly width: number,
    readonly height: number,
    private readonly maxDrops: number,
    private readonly random: Random = Math.random
  ) {
    this.unit = clamp(height / 1000, 0.6, 1.6);
    this.cell = CELL * this.unit;
    this.columns = Math.max(1, Math.ceil(width / this.cell));
    this.rows = Math.max(1, Math.ceil(height / this.cell));
    this.beads = new Float32Array(this.columns * this.rows * 4);
  }

  update(dt: number, input: WaterInput) {
    this.updateBeads(dt, input);
    this.spawnDrops(dt, input);
    this.fillBuckets();
    for (const drop of this.drops) {
      if (drop.r > 0) this.moveDrop(drop, dt, input);
    }
    this.drops = this.drops.filter(drop => drop.r > 0);
    this.limitDrops();
  }

  /** 手指擦过。fog 越重，推出来的水越多 */
  wipe(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    radius: number,
    fog: number
  ) {
    const u = this.unit;
    const length = Math.hypot(bx - ax, by - ay);
    this.pushed += (length * fog * radius) / (u * u) / 26;
    this.pushed +=
      this.sweep(ax, ay, bx, by, radius, false) / u ** 3 / 14;
    for (const drop of this.drops) {
      if (segmentDistance(drop.x, drop.y, ax, ay, bx, by) < radius) {
        this.pushed += (drop.r / u) ** 3 / 14;
        drop.r = 0;
      }
    }
    this.drops = this.drops.filter(drop => drop.r > 0);

    // 笔画下沿积起一颗颗水珠
    while (this.pushed > 26) {
      this.pushed -= 11;
      const t = this.random();
      this.addDrop(
        ax + (bx - ax) * t + (this.random() - 0.5) * radius * 0.7,
        ay + (by - ay) * t + radius * (0.75 + 0.3 * this.random()),
        u * (2.6 + 3 * this.random())
      );
    }
  }

  /** 笔画结束：最后推着的水往下流 */
  release(x: number, y: number, radius: number) {
    if (this.pushed > 6) {
      this.addDrip(x, y + radius * 0.8, 6.5 + Math.min(5, this.pushed / 9));
    }
    this.pushed = 0;
  }

  /** 冰花化了，水从某处流下来 */
  addDrip(x: number, y: number, size: number) {
    const drop = this.addDrop(x, y, size * this.unit);
    drop.lazy = true;
    drop.grip = drop.r * (0.7 + 0.2 * this.random());
    drop.pause = 0.2 + this.random() * 1.2;
  }

  /** 所有小水珠，重建画布时用 */
  allBeads(): number[] {
    const out: number[] = [];
    for (let index = 0; index < this.beads.length; index += 4) {
      if (this.beads[index + 2] > 0) this.pushBead(out, index);
    }
    return out;
  }

  /** 取走这一帧的变化 */
  takeChanges() {
    const { sweeps, tracks } = this;
    // 同一帧里先出现又被扫掉的不能再画，否则会留下擦不掉的影子
    const newBeads = this.newBeads.filter((_, position, all) => {
      const at = position - (position % BEAD_STRIDE);
      const slot =
        Math.floor(all[at + 1] / this.cell) * this.columns +
        Math.floor(all[at] / this.cell);
      return this.beads[slot * 4 + 2] > 0;
    });
    this.newBeads = [];
    this.sweeps = [];
    this.tracks = [];
    return { newBeads, sweeps, tracks };
  }

  // ---------- 内部 ----------

  private pushBead(out: number[], index: number) {
    const [x, y, r, phase] = this.beads.subarray(index, index + 4);
    out.push(x, y, r, r, 0.25, phase);
  }

  private setBead(index: number, r: number) {
    const { beads, cell, random } = this;
    if (beads[index + 2] === 0) {
      const slot = index / 4;
      beads[index] = ((slot % this.columns) + 0.2 + 0.6 * random()) * cell;
      beads[index + 1] =
        (Math.floor(slot / this.columns) + 0.2 + 0.6 * random()) * cell;
      beads[index + 3] = random() * 6.283;
    }
    beads[index + 2] = r;
    this.pushBead(this.newBeads, index);
  }

  private clearBead(index: number) {
    const { beads } = this;
    const r = beads[index + 2];
    if (r === 0) return;
    beads[index + 2] = 0;
    const [x, y] = [beads[index], beads[index + 1]];
    this.sweeps.push(x, y, x, y, r * 1.4);
  }

  private updateBeads(dt: number, { rain, snow, fog, frozen }: WaterInput) {
    const { beads, random, unit } = this;
    const slots = beads.length / 4;
    const pick = () => Math.floor(random() * slots) * 4;

    // 雨把格子慢慢填满；填过的继续长大，直到变成会动的水滴
    const falling = frozen ? 0 : rain * 0.05 + snow * 0.01;
    const condensing = frozen ? 0 : fog * 0.012;
    this.beadCarry += slots * dt * (falling + condensing);
    const share = falling / (falling + condensing + 1e-6);
    for (; this.beadCarry >= 1; this.beadCarry--) {
      const index = pick();
      const r = beads[index + 2];
      const fromRain = random() < share;
      if (r === 0) {
        this.setBead(
          index,
          unit * (1.1 + (fromRain ? 2.3 : 0.9) * random() ** 2)
        );
      } else if (fromRain) {
        const grown = r + unit * (0.2 + 0.5 * random());
        if (grown > MAX_BEAD * unit) {
          const [x, y] = [beads[index], beads[index + 1]];
          this.clearBead(index);
          this.addDrop(x, y, grown);
        } else {
          this.setBead(index, grown);
        }
      }
    }

    // 不下雨也没雾时慢慢干掉
    const drying = frozen
      ? 0.12
      : Math.max(0, 0.05 - rain * 0.2 - fog * 0.06);
    for (let count = slots * dt * drying; count > 0; count--) {
      if (count >= 1 || random() < count) this.clearBead(pick());
    }
  }

  private spawnDrops(dt: number, { rain, fog, frozen }: WaterInput) {
    const { random, unit, width, height } = this;
    const area = (width * height) / (1600 * 1000 * unit * unit);
    this.spawnCarry += rain * 34 * area * dt;
    for (; this.spawnCarry >= 1; this.spawnCarry--) {
      this.addDrop(
        random() * width,
        random() * height,
        unit * (4.5 + 13 * random() ** 2.2)
      );
    }
    // 雾重时，偶尔有一颗自己流下来
    if (!frozen && random() < dt * 0.16 * clamp((fog - 0.55) / 0.4)) {
      this.addDrip(random() * width, random() * height * 0.45, 7);
    }
  }

  private addDrop(x: number, y: number, r: number): Drop {
    const { random, unit } = this;
    const drop: Drop = {
      x,
      y,
      r,
      vx: 0,
      vy: 0,
      grip: unit * (16 + 9 * random()),
      pause: 0,
      stretch: 1.08 + 0.12 * random(),
      phase: random() * 6.283,
      travelled: 0,
      lazy: false,
    };
    this.drops.push(drop);
    this.sweep(x, y, x, y, r * 1.1, false);
    return drop;
  }

  /** 清掉一段路上的小水珠；返回收走的水量（半径立方） */
  private sweep(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    radius: number,
    track: boolean
  ): number {
    const { cell, columns, rows, beads } = this;
    this.sweeps.push(ax, ay, bx, by, radius);
    if (track) this.tracks.push(ax, ay, bx, by, radius);
    let water = 0;
    const from = (value: number, limit: number) =>
      clamp(Math.floor((value - radius) / cell), 0, limit - 1);
    const to = (value: number, limit: number) =>
      clamp(Math.floor((value + radius) / cell), 0, limit - 1);
    const [x0, x1] = [Math.min(ax, bx), Math.max(ax, bx)];
    const [y0, y1] = [Math.min(ay, by), Math.max(ay, by)];
    for (let row = from(y0, rows); row <= to(y1, rows); row++) {
      for (let column = from(x0, columns); column <= to(x1, columns); column++) {
        const index = (row * columns + column) * 4;
        const r = beads[index + 2];
        if (r === 0) continue;
        const distance = segmentDistance(
          beads[index],
          beads[index + 1],
          ax,
          ay,
          bx,
          by
        );
        if (distance < radius + r * 0.4) {
          water += r ** 3;
          // 只擦掉一半的会留下残影，整颗清干净
          this.clearBead(index);
        }
      }
    }
    return water;
  }

  private fillBuckets() {
    this.buckets.clear();
    for (const drop of this.drops) {
      const key = this.bucketKey(drop.x, drop.y);
      const bucket = this.buckets.get(key);
      if (bucket) bucket.push(drop);
      else this.buckets.set(key, [drop]);
    }
  }

  private bucketKey(x: number, y: number, dx = 0, dy = 0): number {
    const size = HASH * this.unit;
    return (Math.floor(y / size) + dy) * 4096 + Math.floor(x / size) + dx;
  }

  private moveDrop(drop: Drop, dt: number, { rain, frozen }: WaterInput) {
    const { random, unit } = this;
    if (rain < 0.02 || frozen) {
      drop.r -= unit * dt * (frozen ? 1.1 : 0.2);
      if (drop.r < unit * 1.6) {
        drop.r = 0;
        return;
      }
    }
    drop.pause = Math.max(0, drop.pause - dt);

    const excess = (drop.r - drop.grip) / unit;
    const sliding = excess > 0 && drop.pause === 0 && !frozen;
    const goal = sliding
      ? unit * (drop.lazy ? 46 + 10 * excess : 90 + 55 * excess)
      : 0;
    drop.vy += (goal - drop.vy) * (1 - Math.exp(-dt * (sliding ? 5 : 12)));
    if (drop.vy < unit * 0.6) {
      drop.vy = 0;
      this.absorbNeighbours(drop);
      return;
    }

    drop.vx = drop.vx * Math.exp(-dt * 3) + (random() - 0.5) * unit * 60 * dt;
    const fromX = drop.x;
    const fromY = drop.y;
    drop.x += drop.vx * dt * 6;
    drop.y += drop.vy * dt;
    drop.stretch +=
      (1.2 + clamp(drop.vy / (unit * 420), 0, 0.5) - drop.stretch) *
      Math.min(1, dt * 6);
    // 遇到不平的地方会停一下
    if (random() < dt * (drop.lazy ? 0.9 : 0.5)) {
      drop.pause = 0.15 + random() * (drop.lazy ? 1.5 : 0.7);
    }
    if (drop.y - drop.r * 2 > this.height) {
      drop.r = 0;
      return;
    }

    const water = this.sweep(
      fromX,
      fromY,
      drop.x,
      drop.y,
      drop.r * 0.82,
      true
    );
    drop.r = Math.cbrt(drop.r ** 3 + water * 0.55);
    this.absorbNeighbours(drop);

    // 身后留下一串小水珠，自己越来越小
    drop.travelled += drop.y - fromY;
    if (drop.travelled > drop.r * (1.1 + 1.6 * random())) {
      drop.travelled = 0;
      const size = drop.r * (0.14 + 0.2 * random());
      const column = clamp(
        Math.floor((drop.x + (random() - 0.5) * drop.r * 0.6) / this.cell),
        0,
        this.columns - 1
      );
      const row = Math.floor((drop.y - drop.r * 1.7) / this.cell);
      if (row >= 0 && row < this.rows) {
        this.setBead(
          (row * this.columns + column) * 4,
          Math.min(size, MAX_BEAD * unit)
        );
      }
      drop.r = Math.cbrt(
        Math.max(0, drop.r ** 3 - size ** 3 * (drop.lazy ? 7 : 5))
      );
    }
  }

  private absorbNeighbours(drop: Drop) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = this.buckets.get(
          this.bucketKey(drop.x, drop.y, dx, dy)
        );
        if (!bucket) continue;
        for (const other of bucket) {
          if (other === drop || other.r <= 0 || other.r > drop.r) continue;
          const reach = (drop.r + other.r) * 0.82;
          if (Math.hypot(other.x - drop.x, other.y - drop.y) > reach) continue;
          const total = drop.r ** 3 + other.r ** 3;
          // 往重心挪一点，不要跳过去
          drop.x += ((other.x - drop.x) * other.r ** 3) / total;
          drop.r = Math.cbrt(total);
          drop.pause *= 0.3;
          other.r = 0;
        }
      }
    }
  }

  private limitDrops() {
    if (this.drops.length <= this.maxDrops) return;
    this.drops.sort((a, b) => b.r - a.r);
    this.drops.length = this.maxDrops;
  }
}

export const segmentDistance = (
  x: number,
  y: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number => {
  const [dx, dy] = [bx - ax, by - ay];
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : clamp(((x - ax) * dx + (y - ay) * dy) / lengthSquared);
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
};
