import type { SunPosition } from '@/types/geography';
import { BACKGROUND, FIELD_OF_VIEW } from './framing';

// 3D 加载期间的占位地球：用很小的内嵌贴图逐像素画，视角和昼夜与真地球一致。
// 明暗公式是 earthMaterial.ts 的简化版（没有地形和海面反光）。不能引用 three。

type Vec3 = [number, number, number];

const NIGHT_TINT: Vec3 = [0.045, 0.065, 0.13];
const NIGHT_BASE: Vec3 = [0.002, 0.004, 0.012];
const LIGHT_COLOR: Vec3 = [1, 0.7, 0.34];
const RIM_COLOR: Vec3 = [0.26, 0.55, 1];
const GLOW_COLOR: Vec3 = [0.28, 0.58, 1];

const RADIANS = Math.PI / 180;
/** 与 earthMaterial.ts 的 ATMOSPHERE_RADIUS 相同 */
const OUTER = 1.11;

/** 地理坐标系：X 指向 (0°, 0°)，Y 指向 (0°, 90°E)，Z 指向北极 */
const toVector = (latitude: number, longitude: number): Vec3 => {
  const lat = latitude * RADIANS;
  const lng = longitude * RADIANS;
  return [
    Math.cos(lat) * Math.cos(lng),
    Math.cos(lat) * Math.sin(lng),
    Math.sin(lat),
  ];
};
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const toLinear = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const toSrgb = (value: number) =>
  value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;

/** 半径为 radius 的球在画面里的半径，单位是半个画面高 */
const apparentRadius = (radius: number, distance: number) =>
  radius /
  Math.sqrt(distance ** 2 - radius ** 2) /
  Math.tan((FIELD_OF_VIEW / 2) * RADIANS);

/** 占位图（含大气）的半边长，单位是半个画面高 */
export const posterExtent = (distance: number) =>
  apparentRadius(OUTER, distance);

/** 以 (azimuth, elevation) 为中心看地球；x 向右、y 向上，单位是半个画面高 */
export const createPosterRay = (
  view: { azimuth: number; elevation: number },
  distance: number
) => {
  const toward = toVector(view.elevation, view.azimuth);
  const east = toVector(0, view.azimuth + 90);
  const north = toVector(view.elevation + 90, view.azimuth);
  const camera = toward.map(value => value * distance) as Vec3;
  const scale = Math.tan((FIELD_OF_VIEW / 2) * RADIANS);

  /** hit：是否打在地球上；point：交点，或视线离地心最近的点 */
  return (x: number, y: number): { hit: boolean; point: Vec3; ray: Vec3 } => {
    // 每个像素都要算一次，写开比 map 和 hypot 快得多
    const right = x * scale;
    const up = y * scale;
    const length = Math.sqrt(1 + right * right + up * up);
    const along = (i: 0 | 1 | 2) =>
      (right * east[i] + up * north[i] - toward[i]) / length;
    const ray: Vec3 = [along(0), along(1), along(2)];
    const nearest = -dot(camera, ray);
    const depth = 1 - (distance * distance - nearest * nearest);
    const travel = depth > 0 ? nearest - Math.sqrt(depth) : nearest;
    return {
      hit: depth > 0,
      point: [
        camera[0] + ray[0] * travel,
        camera[1] + ray[1] * travel,
        camera[2] + ray[2] * travel,
      ],
      ray,
    };
  };
};

/** 双线性取样：256 像素宽的贴图不这样取会看到方块 */
const sample = (
  pixels: Uint8ClampedArray,
  size: number,
  top: number,
  u: number,
  v: number,
  channel: number
) => {
  const height = size / 2;
  const x = u * size - 0.5;
  const y = Math.min(height - 1, Math.max(0, v * height - 0.5));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const at = (column: number, row: number) =>
    pixels[((top + row) * size + ((column + size) % size)) * 4 + channel];
  return (
    ((at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
      (at(x0, y1) * (1 - fx) + at(x0 + 1, y1) * fx) * fy) /
    255
  );
};

/** texture 上半是白天、下半是灯光，各为 2:1；画到边长 size 的方形画布上 */
export const drawPoster = (
  canvas: HTMLCanvasElement,
  texture: HTMLImageElement,
  options: {
    size: number;
    view: { azimuth: number; elevation: number };
    distance: number;
    sun: SunPosition;
  }
) => {
  const { size, view, distance } = options;
  const width = texture.naturalWidth;
  const source = document.createElement('canvas');
  source.width = width;
  source.height = width;
  const sourceCtx = source.getContext('2d', { willReadFrequently: true });
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!sourceCtx || !ctx) return;
  sourceCtx.drawImage(texture, 0, 0);
  const pixels = sourceCtx.getImageData(0, 0, width, width).data;

  const sun = toVector(options.sun.declination, options.sun.longitude);
  const extent = posterExtent(distance);
  const castRay = createPosterRay(view, distance);
  const background = [16, 8, 0].map(shift =>
    toLinear(((BACKGROUND >> shift) & 255) / 255)
  );
  const image = ctx.createImageData(size, size);
  const color: Vec3 = [0, 0, 0];

  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const { hit, point, ray } = castRay(
        ((column + 0.5) / size) * 2 * extent - extent,
        extent - ((row + 0.5) / size) * 2 * extent
      );
      if (hit) {
        const sinAltitude = dot(point, sun);
        const daylight = smoothstep(-0.105, 0.155, sinAltitude);
        const u = Math.atan2(point[1], point[0]) / (2 * Math.PI) + 0.5;
        const v = 0.5 - Math.asin(point[2]) / Math.PI;
        const light = sample(pixels, width, width / 2, u, v, 0) ** 1.25 * 1.7;
        const sunlight = 2 * (0.22 + 1.05 * Math.max(sinAltitude, 0));
        const rim =
          (1 - Math.max(0, -dot(point, ray))) ** 3.4 *
          (0.05 + 0.48 * smoothstep(-0.2, 0.4, sinAltitude));
        for (let i = 0; i < 3; i++) {
          const land = toLinear(sample(pixels, width, 0, u, v, i));
          const night =
            land * NIGHT_TINT[i] +
            NIGHT_BASE[i] +
            light * LIGHT_COLOR[i];
          color[i] =
            night +
            (land * sunlight - night) * daylight +
            rim * RIM_COLOR[i];
        }
      } else {
        const height = Math.hypot(...point);
        const glow =
          Math.max(0, (OUTER - height) / (OUTER - 1)) ** 3 *
          (0.04 + 0.7 * smoothstep(-0.25, 0.35, dot(point, sun) / height));
        for (let i = 0; i < 3; i++) {
          color[i] = background[i] + glow * GLOW_COLOR[i];
        }
      }
      const index = (row * size + column) * 4;
      for (let i = 0; i < 3; i++) {
        image.data[index + i] = toSrgb(color[i]) * 255;
      }
      image.data[index + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
};
