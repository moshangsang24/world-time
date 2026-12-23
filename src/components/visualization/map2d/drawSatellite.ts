import type { SunPosition } from '@/types/geography';
import type { MapViewport } from './projection';

// 卫星图样式。明暗公式与 globe/earthMaterial.ts 的着色器相同，
// 这样 2D 卷成地球时颜色能接上；改动时要一起改。

export interface SatelliteImages {
  day: HTMLImageElement;
  lights: HTMLImageElement;
  water: HTMLImageElement;
}

/** 与底图同尺寸的两张图：正午阳光下的地表，以及带城市灯光的夜晚 */
export interface SatelliteLayers {
  day: HTMLCanvasElement;
  night: HTMLCanvasElement;
}

type Rgb = readonly [number, number, number];

const GRID_WIDTH = 360;
const GRID_HEIGHT = 180;
const DEG_TO_RAD = Math.PI / 180;

const AMBIENT = 0.22;
const SUNLIGHT = 1.05;
const DAY_GAIN = 2.0 * (AMBIENT + SUNLIGHT);
const WATER_TINT: Rgb = [0.013, 0.055, 0.12];
const NIGHT_TINT: Rgb = [0.045, 0.065, 0.13];
const NIGHT_BASE: Rgb = [0.002, 0.004, 0.012];
const LIGHT_COLOR: Rgb = [1.7, 1.19, 0.578];

const toLinear = (value: number): number =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const toSrgb = (value: number): number =>
  value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;

// 逐像素计算只查表，几百万像素也只要几十毫秒
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => toLinear(i / 255));
const LIGHT = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 1.25);
const SRGB_STEPS = 4095;
const SRGB = Uint8ClampedArray.from({ length: SRGB_STEPS + 1 }, (_, i) =>
  Math.round(toSrgb(i / SRGB_STEPS) * 255)
);
const encode = (linear: number): number =>
  SRGB[Math.min(SRGB_STEPS, (linear * SRGB_STEPS + 0.5) | 0)];

const createCanvas = (width: number, height: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

const readPixels = (
  image: HTMLImageElement,
  width: number,
  height: number
): Uint8ClampedArray | null => {
  const ctx = createCanvas(width, height).getContext('2d', {
    willReadFrequently: true,
  });
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height).data;
};

/** 按给定像素尺寸生成两张图；只在尺寸或素材变化时调用 */
export const buildSatelliteLayers = (
  images: SatelliteImages,
  width: number,
  height: number
): SatelliteLayers | null => {
  const land = readPixels(images.day, width, height);
  const lights = readPixels(images.lights, width, height);
  const water = readPixels(images.water, width, height);
  const day = createCanvas(width, height);
  const night = createCanvas(width, height);
  const dayCtx = day.getContext('2d');
  const nightCtx = night.getContext('2d');
  if (!land || !lights || !water || !dayCtx || !nightCtx) return null;

  const dayImage = dayCtx.createImageData(width, height);
  const nightImage = nightCtx.createImageData(width, height);

  for (let i = 0; i < land.length; i += 4) {
    const wet = water[i] / 255;
    const light = LIGHT[lights[i]];
    for (let channel = 0; channel < 3; channel++) {
      const surface = LINEAR[land[i + channel]];
      dayImage.data[i + channel] = encode(
        surface * DAY_GAIN + wet * WATER_TINT[channel]
      );
      nightImage.data[i + channel] = encode(
        surface * NIGHT_TINT[channel] +
          NIGHT_BASE[channel] +
          light * LIGHT_COLOR[channel]
      );
    }
    dayImage.data[i + 3] = 255;
    nightImage.data[i + 3] = 255;
  }

  dayCtx.putImageData(dayImage, 0, 0);
  nightCtx.putImageData(nightImage, 0, 0);
  return { day, night };
};

/** 白天底图所占比例：太阳低于约 6° 为 0，高于约 9° 为 1 */
export const daylightAmount = (sinAltitude: number): number => {
  const t = Math.max(0, Math.min(1, (sinAltitude + 0.105) / 0.26));
  return t * t * (3 - 2 * t);
};

/** 太阳斜照时要压暗多少（叠加黑色的不透明度），正午直射为 0 */
export const shadeAmount = (sinAltitude: number): number => {
  const brightness =
    (AMBIENT + SUNLIGHT * Math.max(0, sinAltitude)) / (AMBIENT + SUNLIGHT);
  return 1 - brightness ** (1 / 2.2);
};

interface Grid {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  image: ImageData;
}

const createGrid = (): Grid | null => {
  const canvas = createCanvas(GRID_WIDTH, GRID_HEIGHT);
  const ctx = canvas.getContext('2d');
  return ctx
    ? { canvas, ctx, image: ctx.createImageData(GRID_WIDTH, GRID_HEIGHT) }
    : null;
};

let shadeGrid: Grid | null = null;
let nightGrid: Grid | null = null;
let nightCanvas: HTMLCanvasElement | null = null;

/** 在已经贴好白天底图的画布上，叠加斜照的明暗和夜半球 */
export const drawSatelliteNight = (
  ctx: CanvasRenderingContext2D,
  viewport: MapViewport,
  sunPosition: SunPosition,
  night: HTMLCanvasElement
) => {
  shadeGrid ??= createGrid();
  nightGrid ??= createGrid();
  nightCanvas ??= document.createElement('canvas');
  const nightCtx = nightCanvas.getContext('2d');
  if (!shadeGrid || !nightGrid || !nightCtx) return;

  const sinDec = Math.sin(sunPosition.declination * DEG_TO_RAD);
  const cosDec = Math.cos(sunPosition.declination * DEG_TO_RAD);
  const cosHourAngle = Float64Array.from({ length: GRID_WIDTH }, (_, column) =>
    Math.cos((column - 179.5 - sunPosition.longitude) * DEG_TO_RAD)
  );

  for (let row = 0; row < GRID_HEIGHT; row++) {
    const latitude = (89.5 - row) * DEG_TO_RAD;
    const sinTerm = Math.sin(latitude) * sinDec;
    const cosTerm = Math.cos(latitude) * cosDec;
    for (let column = 0; column < GRID_WIDTH; column++) {
      const sinAltitude = sinTerm + cosTerm * cosHourAngle[column];
      const alpha = (row * GRID_WIDTH + column) * 4 + 3;
      shadeGrid.image.data[alpha] = shadeAmount(sinAltitude) * 255;
      nightGrid.image.data[alpha] = (1 - daylightAmount(sinAltitude)) * 255;
    }
  }
  shadeGrid.ctx.putImageData(shadeGrid.image, 0, 0);
  nightGrid.ctx.putImageData(nightGrid.image, 0, 0);

  // 夜晚底图只保留夜半球
  if (nightCanvas.width !== night.width || nightCanvas.height !== night.height) {
    nightCanvas.width = night.width;
    nightCanvas.height = night.height;
  }
  nightCtx.globalCompositeOperation = 'copy';
  nightCtx.drawImage(night, 0, 0);
  nightCtx.globalCompositeOperation = 'destination-in';
  nightCtx.imageSmoothingQuality = 'high';
  nightCtx.drawImage(nightGrid.canvas, 0, 0, night.width, night.height);

  const { x, y, width, height } = viewport;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(shadeGrid.canvas, x, y, width, height);
  ctx.drawImage(nightCanvas, x, y, width, height);
  ctx.restore();
};
