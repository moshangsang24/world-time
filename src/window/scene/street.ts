import { clamp, createRandom, type Random } from '../core/math';
import { css, mix, paletteFor, type Color, type Look, type Palette } from './palette';

// 一条画出来的小街，一点透视。不引用 DOM，要能在后台线程里跑。
// 单位是米：x 向右，y 向上，z 向前；视点在二楼窗口。

export type Context =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;
export type Point = [number, number];

/** 光源，给玻璃上的虚化光斑用。位置和半径都按画面宽、高归一化 */
export const LIGHT_STRIDE = 7;

const EYE = 4.6;
const HALF_ROAD = 5.4;
const WALL = 8.4;
const FAR = 130;
const SEED = 7;

/** 透视投影。静态街景和车、行人共用，保证对得上 */
export class StreetView {
  readonly cx: number;
  readonly horizon: number;
  readonly focal: number;
  /** 1 正常，-1 画水里的倒影 */
  flip = 1;

  constructor(
    readonly width: number,
    readonly height: number
  ) {
    this.cx = width * (width < height ? 0.5 : 0.55);
    this.horizon = height * 0.47;
    this.focal = Math.min(height, width * 1.15) * 0.95;
  }

  at(x: number, y: number, z: number): Point {
    return [
      this.cx + (this.focal * x) / z,
      this.horizon - (this.focal * (y * this.flip - EYE)) / z,
    ];
  }

  /** z 处的一米在画面上有多长 */
  scale(z: number): number {
    return this.focal / z;
  }
}

export const fillPolygon = (
  g: Context,
  points: Point[],
  fill: string | CanvasGradient
) => {
  g.beginPath();
  points.forEach(([x, y], index) =>
    index === 0 ? g.moveTo(x, y) : g.lineTo(x, y)
  );
  g.closePath();
  g.fillStyle = fill;
  g.fill();
};

/** 被空气染过的颜色：越远越接近 haze */
export const fade = (color: Color, z: number, palette: Palette): Color =>
  mix(color, palette.haze, 1 - Math.exp(-z / palette.visibility));

interface Shop {
  light: Color;
  trim: Color;
}

interface Building {
  side: -1 | 1;
  near: number;
  far: number;
  height: number;
  color: Color;
  shop: Shop;
  seed: number;
}

const WALL_COLORS: readonly Color[] = [
  [132, 74, 62],
  [150, 128, 104],
  [86, 100, 122],
  [122, 92, 84],
  [104, 116, 108],
  [158, 138, 122],
  [92, 80, 104],
];
const SHOPS: readonly Shop[] = [
  { light: [255, 176, 84], trim: [150, 42, 40] },
  { light: [255, 206, 128], trim: [36, 92, 82] },
  { light: [255, 150, 120], trim: [46, 62, 110] },
  { light: [255, 216, 150], trim: [128, 80, 34] },
  { light: [150, 226, 214], trim: [60, 60, 90] },
];
const WINDOW_LIGHTS: readonly Color[] = [
  [255, 196, 112],
  [255, 214, 150],
  [255, 170, 86],
  [255, 226, 180],
  [196, 220, 255],
];
const NIGHT: Color = [24, 26, 52];

const layOut = (): Building[] => {
  const random = createRandom(SEED);
  const buildings: Building[] = [];
  for (const side of [-1, 1] as const) {
    let near = side < 0 ? 5.2 : 4.6;
    for (let index = 0; near < 120; index++) {
      const depth = 7 + random() * 6;
      buildings.push({
        side,
        near,
        far: near + depth,
        height: 9 + random() * (near < 20 ? 6 : 12),
        color: WALL_COLORS[Math.floor(random() * WALL_COLORS.length)],
        shop: SHOPS[(index + (side > 0 ? 2 : 0)) % SHOPS.length],
        seed: Math.floor(random() * 1e9),
      });
      near += depth;
    }
  }
  return buildings.sort((a, b) => b.near - a.near);
};

const BUILDINGS = layOut();
export const LAMPS: ReadonlyArray<{ side: -1 | 1; z: number }> = Array.from(
  { length: 8 },
  (_, index) => 9.5 + index * 13
).flatMap(z => [
  { side: -1 as const, z },
  { side: 1 as const, z: z + 5 },
]);
export const LAMP_X = 5.9;
const STRINGS = [17, 31, 47];

class StreetPainter {
  readonly lights: number[] = [];
  private readonly palette: Palette;

  constructor(
    private readonly g: Context,
    private readonly view: StreetView,
    private readonly look: Look
  ) {
    this.palette = paletteFor(look);
  }

  /** 天空、楼、路。倒影也用它，所以路面只在正向时画 */
  paint() {
    this.sky();
    this.farEnd();
    if (this.view.flip > 0) this.ground();
    for (const building of BUILDINGS) this.building(building);
  }

  /** 灯光的光晕和横跨街道的灯串，叠在倒影之上 */
  paintLights() {
    const { palette } = this;
    if (palette.lamps <= 0) return;
    for (const { side, z } of LAMPS) {
      this.glow(side * LAMP_X, 5.35, z, 4.2, [255, 190, 104], 0.95 * palette.lamps);
      this.light(
        side * LAMP_X,
        5.35,
        z,
        0.62,
        [255, 200, 120],
        Math.min(1, 18 / z) * palette.lamps
      );
    }
    for (const z of STRINGS) this.stringLights(z);
  }

  // ---------- 内部 ----------

  private glow(
    x: number,
    y: number,
    z: number,
    radius: number,
    color: Color,
    alpha: number
  ) {
    const { g, view } = this;
    // 远处的灯挤在一起，不收敛会糊成一片白
    const strength = alpha * Math.min(1, 0.1 + 13 / (z + 3)) * 0.82;
    if (strength < 0.01) return;
    const [px, py] = view.at(x, y, z);
    const size = view.scale(z) * radius;
    const gradient = g.createRadialGradient(px, py, 0, px, py, size);
    gradient.addColorStop(0, css(color, strength));
    gradient.addColorStop(0.25, css(color, strength * 0.35));
    gradient.addColorStop(1, css(color, 0));
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = gradient;
    g.fillRect(px - size, py - size, size * 2, size * 2);
    g.globalCompositeOperation = 'source-over';
  }

  private light(
    x: number,
    y: number,
    z: number,
    radius: number,
    color: Color,
    alpha: number
  ) {
    const { view } = this;
    if (view.flip < 0 || alpha < 0.03) return;
    const [px, py] = view.at(x, y, z);
    this.lights.push(
      px / view.width,
      py / view.height,
      (view.scale(z) * radius) / view.width,
      color[0] / 255,
      color[1] / 255,
      color[2] / 255,
      alpha
    );
  }

  private sky() {
    const { g, view, palette, look } = this;
    const gradient = g.createLinearGradient(0, 0, 0, view.horizon);
    [0, 0.55, 0.85, 1].forEach((stop, index) =>
      gradient.addColorStop(stop, css(palette.sky[index]))
    );
    g.fillStyle = view.flip > 0 ? gradient : css(palette.sky[3]);
    g.fillRect(0, 0, view.width, view.flip > 0 ? view.horizon + 4 : view.height);
    if (view.flip < 0) return;

    const random = createRandom(11);
    if (look.overcast < 0.35 && palette.daylight < 0.25) {
      for (let index = 0; index < 90; index++) {
        const x = random() * view.width;
        const y = random() ** 1.6 * view.horizon * 0.75;
        g.fillStyle = css(
          [230, 236, 255],
          (0.35 + 0.5 * random()) *
            (1 - look.overcast / 0.35) *
            (1 - palette.daylight * 4)
        );
        const size = view.height * (0.0009 + 0.0012 * random());
        g.fillRect(x, y, size, size);
      }
    }
    const dark = mix(palette.sky[0], palette.haze, 0.35);
    const bright = mix(palette.sky[3], [255, 255, 255], 0.12 + 0.3 * palette.daylight);
    const cover = 0.06 + 0.2 * look.overcast;
    for (let index = 0; index < 46; index++) {
      const x = random() * view.width;
      const y = random() * view.horizon * 0.8;
      const r = view.width * (0.05 + random() * 0.13);
      const color = mix(dark, bright, y / view.horizon);
      const cloud = g.createRadialGradient(x, y, 0, x, y, r);
      cloud.addColorStop(0, css(color, cover));
      cloud.addColorStop(1, css(color, 0));
      g.save();
      g.translate(0, y * 0.62);
      g.scale(1, 0.38);
      g.fillStyle = cloud;
      g.fillRect(x - r, y - r, r * 2, r * 2);
      g.restore();
    }
  }

  /** 街尽头的一排楼和教堂 */
  private farEnd() {
    const { g, view, palette, look } = this;
    const random = createRandom(3);
    const body = css(fade(mix([70, 72, 104], [150, 150, 160], palette.daylight), 70, palette));
    const box = (x0: number, x1: number, y0: number, y1: number, z: number, fill: string) =>
      fillPolygon(
        g,
        [view.at(x0, y0, z), view.at(x0, y1, z), view.at(x1, y1, z), view.at(x1, y0, z)],
        fill
      );
    for (let index = 0; index < 9; index++) {
      const x = -16 + index * 4;
      const height = 12 + random() * 12;
      box(x, x + 4, 0, height, 128, body);
      for (let count = 0; count < 10; count++) {
        const [a, b, chance] = [random(), random(), random()];
        if (chance > palette.lit) continue;
        const [wx, wy] = [x + 0.4 + a * 3, 2 + b * (height - 4)];
        box(wx, wx + 0.7, wy, wy + 1, 127, css([255, 206, 140], 0.55));
      }
    }
    const tower = css(fade(mix([60, 62, 96], [140, 140, 150], palette.daylight), 60, palette));
    fillPolygon(
      g,
      [
        view.at(-1.6, 0, 126),
        view.at(-1.6, 26, 126),
        view.at(0, 36, 126),
        view.at(1.6, 26, 126),
        view.at(1.6, 0, 126),
      ],
      tower
    );
    if (look.snowCover > 0.05) {
      fillPolygon(
        g,
        [view.at(-1.6, 26, 125), view.at(0, 36, 125), view.at(0.5, 33, 125), view.at(-0.6, 26, 125)],
        css(fade(palette.snow, 70, palette), look.snowCover)
      );
    }
    this.glow(0, 24, 125, 3, [255, 220, 160], palette.lamps);
  }

  private ground() {
    const { g, view, palette, look } = this;
    const down = (far: Color, near: Color) => {
      const gradient = g.createLinearGradient(0, view.horizon, 0, view.height);
      gradient.addColorStop(0, css(mix(palette.haze, far, 0.5)));
      gradient.addColorStop(0.3, css(far));
      gradient.addColorStop(1, css(near));
      return gradient;
    };
    const strip = (x0: number, x1: number, y: number, fill: CanvasGradient) =>
      fillPolygon(
        g,
        [view.at(x0, y, FAR), view.at(x1, y, FAR), view.at(x1, y, 3.5), view.at(x0, y, 3.5)],
        fill
      );
    strip(-9, 9, 0, down(palette.roadFar, palette.roadNear));
    const walk = down(mix(palette.haze, palette.sidewalk, 0.5), palette.sidewalk);
    for (const side of [-1, 1]) {
      strip(side * HALF_ROAD, side * 30, 0.15, walk);
      fillPolygon(
        g,
        [
          view.at(side * HALF_ROAD, 0, FAR),
          view.at(side * HALF_ROAD, 0.17, FAR),
          view.at(side * HALF_ROAD, 0.17, 3.5),
          view.at(side * HALF_ROAD, 0, 3.5),
        ],
        css(mix(palette.sidewalk, [255, 255, 255], 0.12))
      );
    }

    const lines = 0.5 * (1 - look.snowCover);
    if (lines > 0.02) {
      for (let z = 8; z < 110; z += 5) {
        fillPolygon(
          g,
          [view.at(-0.09, 0, z), view.at(0.09, 0, z), view.at(0.09, 0, z + 2), view.at(-0.09, 0, z + 2)],
          css(fade([210, 205, 190], z, palette), lines)
        );
      }
    }
    // 积雪上的车辙
    if (look.snowCover > 0.05) {
      const track = g.createLinearGradient(0, view.horizon, 0, view.height);
      const color = mix([64, 74, 116], [150, 160, 184], palette.daylight);
      track.addColorStop(0, css(color, 0));
      track.addColorStop(1, css(color, 0.65 * look.snowCover));
      for (const x of [-3.3, -1.7, 1.5, 3.1]) strip(x, x + 0.32, 0, track);
    }
  }

  private building({ side, near, far, height, color, shop, seed }: Building) {
    const { g, view, palette, look } = this;
    const random = createRandom(seed);
    const { daylight } = palette;
    const x = side * WALL;
    const outer = side * 30;
    const snow = look.snowCover;
    const shade = (tone: Color, z: number, dark = 0.38) =>
      fade(
        mix(mix(tone, NIGHT, dark * (1 - daylight)), [255, 255, 255], 0.16 * daylight),
        z,
        palette
      );
    /** 沿街墙面上的一块。out 是往街心伸出多少 */
    const wall = (
      z0: number,
      z1: number,
      y0: number,
      y1: number,
      fill: string | CanvasGradient,
      out = 0
    ) =>
      fillPolygon(
        g,
        [
          view.at(x - side * out, y0, z0),
          view.at(x - side * out, y1, z0),
          view.at(x - side * out, y1, z1),
          view.at(x - side * out, y0, z1),
        ],
        fill
      );

    // 朝着镜头的侧墙
    fillPolygon(
      g,
      [view.at(x, 0, near), view.at(x, height, near), view.at(outer, height, near), view.at(outer, 0, near)],
      css(fade(mix(color, [10, 14, 30], 0.62 - 0.36 * daylight), near, palette))
    );
    const slices = Math.max(1, Math.round(far - near));
    const depth = far - near;
    for (let index = 0; index < slices; index++) {
      const a = near + (depth * index) / slices;
      const b = near + (depth * (index + 1)) / slices;
      wall(a, b + 0.02, 0, height, css(shade(color, (a + b) / 2)));
    }
    const pale = mix(color, [255, 255, 255], 0.16);
    wall(near, far, height - 0.5, height, css(shade(pale, near, 0.2)), 0.25);
    if (snow > 0.05) {
      const depthOfSnow = 0.45 * snow;
      const edge = x - side * 0.35;
      const face = css(fade(palette.snow, near * 0.7, palette));
      wall(near, far, height, height + depthOfSnow, face, 0.35);
      fillPolygon(
        g,
        [
          view.at(edge, height, near),
          view.at(edge, height + depthOfSnow, near),
          view.at(outer, height + depthOfSnow, near),
          view.at(outer, height, near),
        ],
        css(fade(mix(palette.snow, NIGHT, 0.18), near * 0.7, palette))
      );
    }

    this.windows({ near, depth, height, color, wall, shade, random, side });
    this.shopFront({ near, far, shop, wall, random, side });
  }

  private windows({
    near,
    depth,
    height,
    color,
    wall,
    shade,
    random,
    side,
  }: {
    near: number;
    depth: number;
    height: number;
    color: Color;
    wall: Wall;
    shade: (tone: Color, z: number, dark?: number) => Color;
    random: Random;
    side: number;
  }) {
    const { palette, look } = this;
    const columns = Math.max(2, Math.floor(depth / 2.5));
    const step = depth / columns;
    for (let y = 4.6; y < height - 2.2; y += 3.1) {
      for (let column = 0; column < columns; column++) {
        // 随机数一次取全，灯亮不亮都不影响后面的窗户
        const [chance, tint, power, curtain] = [random(), random(), random(), random()];
        const a = near + step * (column + 0.24);
        const b = near + step * (column + 0.76);
        const z = (a + b) / 2;
        const lit = chance < palette.lit;
        const lamp = WINDOW_LIGHTS[Math.floor(tint * WINDOW_LIGHTS.length)];
        wall(a - 0.14, b + 0.14, y - 0.14, y + 1.98, css(shade(mix(color, [255, 250, 240], 0.24), z)), 0.03);
        const glass = lit
          ? fade(mix([0, 0, 0], lamp, 0.72 + 0.28 * power), z * 0.45, palette)
          : fade(palette.darkWindow, z, palette);
        wall(a, b, y, y + 1.85, css(glass), 0.04);
        if (lit && curtain < 0.55) {
          const width = (b - a) * 0.3;
          const cloth = css(fade(mix(lamp, [120, 50, 30], 0.45), z * 0.5, palette));
          wall(a, a + width, y, y + 1.85, cloth, 0.05);
          wall(b - width, b, y, y + 1.85, cloth, 0.05);
        }
        const bar = css(shade(mix(color, [20, 20, 30], 0.5), z));
        wall(z - 0.04, z + 0.04, y, y + 1.85, bar, 0.06);
        wall(a, b, y + 0.95, y + 1.03, bar, 0.06);
        if (lit && tint * 7 % 1 < 0.5) {
          this.light(side * WALL, y + 0.9, z, 0.75, lamp, 0.5 * (1 - palette.daylight));
        }
        const sill = mix(shade(mix(color, [255, 255, 255], 0.3), z), fade(palette.snow, z, palette), look.snowCover);
        wall(a - 0.2, b + 0.2, y - 0.3, y - 0.14 + 0.08 * look.snowCover, css(sill), 0.18);
      }
    }
  }

  private shopFront({
    near,
    far,
    shop,
    wall,
    random,
    side,
  }: {
    near: number;
    far: number;
    shop: Shop;
    wall: Wall;
    random: Random;
    side: number;
  }) {
    const { g, view, palette, look } = this;
    const { daylight, shops } = palette;
    const middle = (near + far) / 2;
    const dim = (color: Color, dark: number): Color =>
      mix(mix(color, NIGHT, dark * (1 - daylight)), [255, 255, 255], 0.1 * daylight);
    wall(near + 0.2, far - 0.2, 0.1, 3.7, css(fade(dim(shop.trim, 0.35), middle, palette)), 0.06);

    const power = shops * (1 - 0.45 * daylight);
    const parts = 3;
    const step = (far - near - 1.2) / parts;
    const glassOff = mix(palette.darkWindow, [20, 24, 40], 0.3);
    for (let index = 0; index < parts; index++) {
      const start = near + 0.6 + step * index;
      const top = view.at(side * WALL, 3, start)[1];
      const bottom = view.at(side * WALL, 0.6, start)[1];
      const gradient = g.createLinearGradient(0, top, 0, bottom);
      gradient.addColorStop(0, css(fade(mix(glassOff, [255, 238, 200], power), middle * 0.3, palette)));
      gradient.addColorStop(
        1,
        css(fade(mix(glassOff, mix(shop.light, [90, 40, 20], 0.25), power), middle * 0.3, palette))
      );
      const door = index === 1;
      wall(start + 0.12, start + step - 0.12, door ? 0.15 : 0.75, 2.95, gradient, 0.08);
      for (let item = 0; item < 4; item++) {
        const [at, tall, tone] = [random(), random(), random()];
        if (door) continue;
        const z = start + 0.3 + at * (step - 0.8);
        const goods = mix(glassOff, mix(shop.light, [60, 20, 20], 0.4 + 0.5 * tone), 0.3 + 0.7 * power);
        wall(z, z + 0.32, 0.75, 1.15 + tall * 0.8, css(fade(goods, middle * 0.4, palette)), 0.09);
      }
    }

    // 条纹雨棚，积雪后变白
    const stripes = 8;
    const wallX = side * WALL;
    const edgeX = side * 6.9;
    const cream: Color = [238, 226, 206];
    for (let index = 0; index < stripes; index++) {
      const a = near + 0.3 + ((far - near - 0.6) * index) / stripes;
      const b = near + 0.3 + ((far - near - 0.6) * (index + 1)) / stripes;
      const cloth = index % 2 ? shop.trim : cream;
      const lift = 0.12 * look.snowCover;
      fillPolygon(
        g,
        [
          view.at(wallX, 3.75 + lift, a),
          view.at(wallX, 3.75 + lift, b),
          view.at(edgeX, 3.05 + lift, b),
          view.at(edgeX, 3.05 + lift, a),
        ],
        css(
          fade(
            mix(dim(mix([0, 0, 0], cloth, 0.86), 0.2), palette.snow, look.snowCover * 0.94),
            a,
            palette
          )
        )
      );
      fillPolygon(
        g,
        [view.at(edgeX, 3.05 + lift, a), view.at(edgeX, 3.05 + lift, b), view.at(edgeX, 2.78, b), view.at(edgeX, 2.78, a)],
        css(fade(dim(cloth, 0.14), a, palette))
      );
    }
    this.glow(side * 7.6, 1.9, middle, 3.6, shop.light, 0.42 * power * (1 - 0.8 * daylight));
    this.light(
      wallX,
      1.8,
      middle,
      1.15,
      shop.light,
      0.85 * Math.min(1, 16 / middle) * power * (1 - 0.9 * daylight)
    );
  }

  private stringLights(z: number) {
    const { g, view, palette } = this;
    const heightAt = (t: number) => 7.4 - 1.5 * Math.sin(Math.PI * t);
    g.strokeStyle = css(fade([20, 22, 34], z, palette));
    g.lineWidth = Math.max(1, view.scale(z) * 0.02);
    g.beginPath();
    for (let index = 0; index <= 40; index++) {
      const [px, py] = view.at(-8.2 + (16.4 * index) / 40, heightAt(index / 40), z);
      if (index === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.stroke();
    const colors: Color[] = [
      [255, 214, 130],
      [255, 170, 100],
      [255, 236, 190],
    ];
    for (let index = 1; index < 20; index++) {
      const x = -8.2 + (16.4 * index) / 20;
      const y = heightAt(index / 20) - 0.1;
      const color = colors[index % 3];
      const [px, py] = view.at(x, y, z);
      g.beginPath();
      g.arc(px, py, view.scale(z) * 0.065, 0, Math.PI * 2);
      g.fillStyle = css(color, palette.lamps);
      g.fill();
      this.glow(x, y, z, 0.7, color, 0.6 * palette.lamps);
      if (index % 2) this.light(x, y, z, 0.2, color, 0.9 * palette.lamps);
    }
  }
}

type Wall = (
  z0: number,
  z1: number,
  y0: number,
  y1: number,
  fill: string | CanvasGradient,
  out?: number
) => void;

/** 画整条静态的街，返回光源列表 */
export const paintStreet = (
  g: Context,
  width: number,
  height: number,
  look: Look,
  createContext: (width: number, height: number) => Context
): Float32Array => {
  const view = new StreetView(width, height);
  const painter = new StreetPainter(g, view, look);
  painter.paint();

  // 湿路面：把街倒过来画一遍，竖着拉糊，叠在路上
  const shine = look.wet * (1 - look.snowCover * 0.85);
  if (shine > 0.03) {
    // 倒影糊得厉害，半分辨率足够
    const [w, h] = [Math.ceil(width / 2), Math.ceil(height / 2)];
    const mirror = createContext(w, h);
    const mirrorView = new StreetView(w, h);
    mirrorView.flip = -1;
    new StreetPainter(mirror, mirrorView, look).paint();
    new StreetPainter(mirror, mirrorView, look).paintLights();
    const smear = createContext(w, h);
    for (let index = 0; index < 21; index++) {
      smear.globalAlpha = 1 / (index + 1);
      smear.drawImage(mirror.canvas, 0, (index - 10) * h * 0.0054);
    }
    g.save();
    g.beginPath();
    [
      view.at(-WALL, 0, FAR),
      view.at(WALL, 0, FAR),
      view.at(WALL, 0, 3.5),
      view.at(-WALL, 0, 3.5),
    ].forEach(([x, y], index) => (index === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
    g.clip();
    g.globalAlpha = 0.6 * clamp(shine);
    g.globalCompositeOperation = 'screen';
    g.drawImage(smear.canvas, 0, 0, width, height);
    g.restore();
  }
  painter.paintLights();
  return new Float32Array(painter.lights);
};
