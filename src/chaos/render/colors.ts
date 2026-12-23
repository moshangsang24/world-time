import type { Rgb } from './Painter';

/** 三颗星、三块磁铁共用：黄、蓝、红 */
export const TRIO: readonly Rgb[] = [
  [1, 0.77, 0.36],
  [0.38, 0.75, 1],
  [1, 0.44, 0.52],
];
export const WHITE: Rgb = [1, 1, 1];

export const toCss = ([r, g, b]: Rgb): string =>
  `rgb(${[r, g, b].map(value => Math.round(value * 255)).join(' ')})`;

/** 蓝 → 紫 → 粉，按 0–1 取色 */
export const spectrum = (position: number, lightness = 0.62): Rgb => {
  const hue = ((205 + position * 150) % 360) / 30;
  const chroma = 0.92 * Math.min(lightness, 1 - lightness);
  const channel = (n: number) => {
    const k = (n + hue) % 12;
    return lightness - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
};
