type Rgb = readonly [number, number, number];

/** 太阳高度角（度）→ 天色，从深夜到正午 */
const SKY_STOPS: ReadonlyArray<readonly [number, Rgb]> = [
  [-18, [13, 18, 46]],
  [-10, [28, 34, 84]],
  [-5, [92, 62, 120]],
  [-1, [226, 120, 84]],
  [4, [247, 186, 110]],
  [12, [122, 178, 226]],
  [35, [96, 170, 236]],
];

export const skyColor = (altitude: number): Rgb => {
  const next = SKY_STOPS.findIndex(([limit]) => altitude <= limit);
  if (next === 0) return SKY_STOPS[0][1];
  if (next === -1) return SKY_STOPS[SKY_STOPS.length - 1][1];

  const [lowerAltitude, lower] = SKY_STOPS[next - 1];
  const [upperAltitude, upper] = SKY_STOPS[next];
  const t = (altitude - lowerAltitude) / (upperAltitude - lowerAltitude);
  const mix = (channel: 0 | 1 | 2) =>
    Math.round(lower[channel] + (upper[channel] - lower[channel]) * t);
  return [mix(0), mix(1), mix(2)];
};
