import type { Car, Walker } from '../core/traffic';
import { css, mix, type Color, type Look, type Palette } from './palette';
import { LAMPS, LAMP_X, fade, fillPolygon, type Context, type StreetView } from './street';

// 会动的东西：车、行人，还有和它们有前后遮挡的路灯杆。每帧画在一层透明画布上。

interface PropsInput {
  look: Look;
  palette: Palette;
  cars: readonly Car[];
  walkers: readonly Walker[];
  /** 下着雨或雪，行人打伞 */
  umbrellas: boolean;
}

/** 返回车灯的光源，格式同 paintStreet */
export const paintProps = (
  g: Context,
  view: StreetView,
  { look, palette, cars, walkers, umbrellas }: PropsInput
): number[] => {
  const lights: number[] = [];
  const items = [
    ...LAMPS.map(({ side, z }) => ({
      z,
      draw: () => paintLamp(g, view, side * LAMP_X, z, look, palette),
    })),
    ...walkers.map(walker => ({
      z: walker.z,
      draw: () => paintWalker(g, view, walker, umbrellas, look, palette),
    })),
    ...cars.map(car => ({
      z: car.z,
      draw: () => paintCar(g, view, car, look, palette, lights),
    })),
  ];
  items.sort((a, b) => b.z - a.z).forEach(item => item.draw());
  return lights;
};

const paintLamp = (
  g: Context,
  view: StreetView,
  x: number,
  z: number,
  look: Look,
  palette: Palette
) => {
  const iron = css(fade(mix([26, 28, 40], [58, 62, 72], palette.daylight), z, palette));
  const shape = (points: Array<[number, number]>, fill: string) =>
    fillPolygon(g, points.map(([dx, y]) => view.at(x + dx, y, z)), fill);
  shape([[-0.06, 0], [-0.045, 5.1], [0.045, 5.1], [0.06, 0]], iron);
  shape([[-0.16, 0], [-0.1, 0.7], [0.1, 0.7], [0.16, 0]], iron);
  const glass = mix(mix(palette.darkWindow, [200, 210, 220], 0.4), [255, 232, 178], palette.lamps);
  shape([[-0.26, 5.7], [0.26, 5.7], [0.17, 5], [-0.17, 5]], css(glass));
  shape([[-0.34, 5.7], [0, 6.02], [0.34, 5.7]], iron);
  if (look.snowCover > 0.05) {
    shape(
      [[-0.36, 5.72], [0, 6.04 + 0.16 * look.snowCover], [0.36, 5.72]],
      css(fade(palette.snow, z, palette), look.snowCover)
    );
  }
};

const paintWalker = (
  g: Context,
  view: StreetView,
  { x, z, phase, umbrella }: Walker,
  umbrellas: boolean,
  look: Look,
  palette: Palette
) => {
  const coat = css(fade(mix([22, 24, 38], mix(umbrella, [40, 40, 50], 0.65), palette.daylight), z * 0.8, palette));
  const bob = 0.025 * Math.abs(Math.sin(phase));
  const shape = (points: Array<[number, number]>, fill = coat) =>
    fillPolygon(g, points.map(([dx, y]) => view.at(x + dx, y + bob, z)), fill);
  for (const leg of [-1, 1]) {
    const lift = Math.max(0, 0.16 * Math.sin(phase) * leg);
    shape([
      [leg * 0.1 - 0.06, 0.13 + lift],
      [leg * 0.09 - 0.07, 0.8],
      [leg * 0.09 + 0.07, 0.8],
      [leg * 0.1 + 0.06, 0.13 + lift],
    ]);
  }
  shape([[-0.19, 0.7], [-0.2, 1.42], [0.2, 1.42], [0.19, 0.7]]);
  const [hx, hy] = view.at(x, 1.62 + bob, z);
  g.beginPath();
  g.arc(hx, hy, view.scale(z) * 0.13, 0, Math.PI * 2);
  g.fillStyle = coat;
  g.fill();
  if (!umbrellas) return;
  const dome = Array.from({ length: 13 }, (_, index): [number, number] => {
    const angle = (Math.PI * index) / 12;
    return [-0.72 * Math.cos(angle), 1.75 + 0.5 * Math.sin(angle)];
  });
  const cloth = mix(mix(umbrella, [24, 26, 52], 0.18 * (1 - palette.daylight)), palette.snow, 0.35 * look.snowCover);
  shape(dome, css(fade(cloth, z * 0.6, palette)));
};

const paintCar = (
  g: Context,
  view: StreetView,
  { x, z, heading, color }: Car,
  look: Look,
  palette: Palette,
  lights: number[]
) => {
  const length = 4;
  const half = 0.88;
  const side = x > 0 ? -1 : 1;
  const { daylight, snow } = palette;
  const lit = (strength: number): Color => {
    const power = strength * (1 + 0.55 * daylight);
    return [color[0] * power, color[1] * power, color[2] * power];
  };
  const paint = (tone: Color, reach = 0.8) => css(fade(tone, z * reach, palette));
  const shape = (points: Array<[number, number, number]>, fill: string) =>
    fillPolygon(g, points.map(([dx, y, dz]) => view.at(x + dx, y, z + dz)), fill);
  // 停着的车顶上积雪，开着的积不住
  const cover = heading === 0 ? look.snowCover : look.snowCover * 0.25;
  const top = paint(mix(lit(0.95), snow, cover), 1);
  const glass = (strength: number) =>
    paint(mix([58 * strength, 76 * strength, 116 * strength], [150, 175, 200], 0.45 * daylight));

  shape([[-half, 0.02, 0], [half, 0.02, 0], [half, 0.02, length], [-half, 0.02, length]], 'rgba(8,8,20,.45)');
  // 湿路面上拖长的灯影
  const rear: Color = [255, 42, 34];
  const front: Color = [255, 244, 214];
  const beam = heading < 0 ? front : rear;
  const power = heading === 0 ? 0 : 1 - 0.8 * daylight;
  if (power > 0) {
    for (const lamp of [-0.66, 0.66]) {
      const [px, py] = view.at(x + lamp, 0, z);
      const size = view.scale(z);
      const reach = size * (1.1 + 1.6 * look.wet);
      const streak = g.createLinearGradient(0, py, 0, py + reach);
      streak.addColorStop(0, css(beam, 0.42 * power * (0.3 + 0.7 * look.wet)));
      streak.addColorStop(1, css(beam, 0));
      g.fillStyle = streak;
      g.fillRect(px - size * 0.16, py, size * 0.32, reach);
    }
  }

  const s = side * half;
  shape([[s, 0.24, 0], [s, 0.92, 0], [s, 0.92, length], [s, 0.24, length]], paint(lit(0.48)));
  shape([[-half, 0.92, 0], [half, 0.92, 0], [half, 0.92, length], [-half, 0.92, length]], top);
  for (const wheel of [0.75, length - 1]) {
    const w = side * (half + 0.01);
    shape([[w, 0.05, wheel - 0.33], [w, 0.5, wheel - 0.28], [w, 0.5, wheel + 0.28], [w, 0.05, wheel + 0.33]], 'rgb(12,12,20)');
  }
  shape([[side * 0.8, 0.92, 0.35], [side * 0.68, 1.46, 0.85], [side * 0.68, 1.46, 2.6], [side * 0.8, 0.92, 3.1]], glass(0.75));
  shape([[-0.8, 0.92, 0.35], [-0.68, 1.46, 0.85], [0.68, 1.46, 0.85], [0.8, 0.92, 0.35]], glass(1.05));
  shape([[-0.68, 1.46, 0.85], [0.68, 1.46, 0.85], [0.68, 1.46, 2.6], [-0.68, 1.46, 2.6]], top);
  shape([[-half, 0.24, 0], [-half, 0.92, 0], [half, 0.92, 0], [half, 0.24, 0]], paint(lit(0.66)));
  shape([[-0.3, 0.42, 0], [-0.3, 0.58, 0], [0.3, 0.58, 0], [0.3, 0.42, 0]], paint([200, 200, 206], 1));

  for (const lamp of [-0.66, 0.66]) {
    const [px, py] = view.at(x + lamp, 0.74, z);
    const size = view.scale(z);
    g.beginPath();
    g.arc(px, py, size * 0.11, 0, Math.PI * 2);
    g.fillStyle = css(heading === 0 ? [120, 30, 30] : beam);
    g.fill();
    if (power === 0) continue;
    const reach = size * (heading < 0 ? 2.2 : 1.3);
    const halo = g.createRadialGradient(px, py, 0, px, py, reach);
    halo.addColorStop(0, css(beam, 0.75 * power));
    halo.addColorStop(0.25, css(beam, 0.24 * power));
    halo.addColorStop(1, css(beam, 0));
    g.fillStyle = halo;
    g.fillRect(px - reach, py - reach, reach * 2, reach * 2);
    lights.push(
      px / view.width,
      py / view.height,
      (size * 0.4) / view.width,
      beam[0] / 255,
      beam[1] / 255,
      beam[2] / 255,
      power,
    );
  }
};
