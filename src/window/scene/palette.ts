import { clamp, lerp, smoothstep } from '../core/math';

export type Color = readonly [number, number, number];

export const mix = (a: Color, b: Color, t: number): Color => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

export const css = (color: Color, alpha = 1): string =>
  `rgba(${color.map(v => Math.round(clamp(v, 0, 255))).join(',')},${alpha})`;

/** 街景由这几个量决定；都能传给后台线程 */
export interface Look {
  hour: number;
  /** 0 晴，1 阴 */
  overcast: number;
  snowCover: number;
  wet: number;
}

export interface Palette {
  /** 从天顶到地平线 */
  sky: [Color, Color, Color, Color];
  haze: Color;
  /** 看多远会被空气染成 haze 的颜色（米） */
  visibility: number;
  /** 0 夜里，1 白天 */
  daylight: number;
  lamps: number;
  /** 亮着灯的窗户比例 */
  lit: number;
  shops: number;
  roadFar: Color;
  roadNear: Color;
  sidewalk: Color;
  snow: Color;
  darkWindow: Color;
}

type SkyKey = [number, Color, Color, Color, Color, Color];

// 时刻、天顶、中、低、地平线、空气
const SKY: readonly SkyKey[] = [
  [0, [13, 18, 46], [28, 36, 80], [56, 60, 106], [84, 82, 126], [48, 56, 98]],
  [5, [15, 21, 52], [34, 42, 90], [72, 70, 116], [110, 98, 134], [56, 62, 106]],
  [
    6.6,
    [48, 62, 112],
    [116, 110, 152],
    [222, 156, 140],
    [250, 200, 154],
    [134, 122, 150],
  ],
  [
    8.6,
    [92, 134, 186],
    [138, 172, 208],
    [186, 204, 220],
    [226, 222, 214],
    [178, 192, 208],
  ],
  [
    12,
    [82, 134, 196],
    [126, 170, 214],
    [176, 204, 226],
    [214, 226, 232],
    [180, 200, 218],
  ],
  [
    16.4,
    [92, 130, 180],
    [152, 168, 194],
    [214, 196, 184],
    [244, 214, 176],
    [190, 184, 186],
  ],
  [
    18.2,
    [40, 50, 100],
    [92, 78, 126],
    [190, 112, 110],
    [240, 162, 106],
    [92, 80, 118],
  ],
  [19.4, [18, 25, 60], [52, 48, 96], [128, 82, 106], [198, 120, 96], [54, 50, 88]],
  [21, [14, 20, 52], [36, 46, 96], [76, 78, 126], [106, 100, 142], [54, 64, 112]],
  [24, [13, 18, 46], [28, 36, 80], [56, 60, 106], [84, 82, 126], [48, 56, 98]],
];

const curve = (
  points: ReadonlyArray<readonly [number, number]>,
  x: number
): number => {
  const next = points.findIndex(([at]) => at > x);
  if (next <= 0) return points[next === 0 ? 0 : points.length - 1][1];
  const [x0, y0] = points[next - 1];
  const [x1, y1] = points[next];
  return lerp(y0, y1, (x - x0) / (x1 - x0));
};

export const daylightAt = (hour: number): number =>
  smoothstep(5.6, 8.4, hour) * (1 - smoothstep(16.6, 19.2, hour));

export const paletteFor = ({
  hour: rawHour,
  overcast,
  snowCover,
}: Look): Palette => {
  const hour = ((rawHour % 24) + 24) % 24;
  const index = Math.max(1, SKY.findIndex(([at]) => at > hour));
  const from = SKY[index - 1];
  const to = SKY[index];
  const t = (hour - from[0]) / (to[0] - from[0]);
  const daylight = daylightAt(hour);
  const at = (slot: 1 | 2 | 3 | 4 | 5) => mix(from[slot], to[slot], t);

  const clearHaze = at(5);
  // 阴天：天空往空气的灰色靠，白天更明显
  const grey = mix(clearHaze, [118, 128, 146], 0.55 * daylight);
  const dull = (color: Color, amount: number) =>
    mix(color, grey, overcast * amount * (0.45 + 0.4 * daylight));
  const haze = dull(clearHaze, 0.9);

  const roadNear = mix([20, 23, 40], [92, 96, 108], daylight);
  const snow = mix([150, 162, 206], [240, 244, 252], daylight);
  const buried = (color: Color, amount: number) =>
    mix(color, mix([96, 108, 158], [214, 222, 238], daylight), snowCover * amount);

  return {
    sky: [dull(at(1), 0.8), dull(at(2), 0.9), dull(at(3), 1), dull(at(4), 1)],
    haze,
    visibility: 78 - 24 * overcast,
    daylight,
    lamps: 1 - smoothstep(0.25, 0.6, daylight),
    lit: curve(
      [
        [0, 0.24],
        [2, 0.08],
        [5, 0.06],
        [6.6, 0.3],
        [8.5, 0.08],
        [16.5, 0.08],
        [18.5, 0.42],
        [20.5, 0.6],
        [22.5, 0.46],
        [24, 0.24],
      ],
      hour
    ),
    shops: smoothstep(6.8, 7.6, hour) * (1 - 0.75 * smoothstep(22, 23, hour)),
    roadFar: buried(mix(haze, roadNear, 0.25), 0.7),
    roadNear: buried(roadNear, 0.92),
    sidewalk: buried(mix([48, 48, 70], [142, 142, 146], daylight), 1),
    snow,
    darkWindow: mix([32, 44, 80], mix(at(2), [70, 90, 120], 0.45), daylight),
  };
};
