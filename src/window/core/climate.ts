import { clamp, lerp, smoothstep } from './math';

// 天气的因果都在这里：用户只调气温、雨雪和时间，
// 下的是雨还是雪、玻璃起不起雾、结不结冰、地上积不积雪，都由它们推出来。

export interface Weather {
  /** 室外气温，-15 到 30 °C */
  temperature: number;
  /** 雨雪大小，0–1 */
  precipitation: number;
  /** 0–24 */
  hour: number;
}

export type PresetId = 'clear' | 'rain' | 'fog' | 'snow' | 'storm';

export const PRESETS: ReadonlyArray<{
  id: PresetId;
  label: string;
  weather: Weather;
}> = [
  {
    id: 'clear',
    label: '晴夜',
    weather: { temperature: 16, precipitation: 0, hour: 20.8 },
  },
  {
    id: 'rain',
    label: '雨夜',
    weather: { temperature: 14, precipitation: 0.6, hour: 19.4 },
  },
  {
    id: 'fog',
    label: '起雾',
    weather: { temperature: 5, precipitation: 0, hour: 18.9 },
  },
  {
    id: 'snow',
    label: '初雪',
    weather: { temperature: -8, precipitation: 0.4, hour: 20.2 },
  },
  {
    id: 'storm',
    label: '雷雨',
    weather: { temperature: 19, precipitation: 0.95, hour: 21 },
  },
];

export const MIN_TEMPERATURE = -15;
export const MAX_TEMPERATURE = 30;

export interface Forcing {
  rain: number;
  snow: number;
  /** 玻璃会起多少雾：边缘和中间 */
  fogEdge: number;
  fogCenter: number;
  /** 冰花最终长到多大 */
  frost: number;
  thunder: boolean;
}

export const forcingOf = ({
  temperature,
  precipitation,
}: Weather): Forcing => {
  // 零度上下是雨夹雪
  const liquid = smoothstep(-0.8, 2.4, temperature);
  const rain = precipitation * liquid;
  const snow = precipitation - rain;
  // 室外冷到 5 °C 左右时雾最重；再冷水汽就直接结成冰了
  const condensing = Math.exp(-(((temperature - 5) / 5.5) ** 2));
  const cold = smoothstep(1, -5, temperature);
  return {
    rain,
    snow,
    fogEdge: Math.max(condensing, 0.86 * Math.sqrt(rain), 0.62 * cold),
    fogCenter: Math.max(condensing * (1 - 0.45 * rain), 0.46 * Math.sqrt(rain)),
    frost: smoothstep(-0.5, -8, temperature),
    thunder: precipitation > 0.85 && temperature > 3,
  };
};

/** 慢慢变化的东西：天气变了，它们要过一会儿才跟上 */
export interface Surface {
  fogEdge: number;
  fogCenter: number;
  frost: number;
  snowCover: number;
  wet: number;
}

/** 直接跳到这种天气持续很久之后的样子 */
export const settledSurface = (weather: Weather): Surface => {
  const forcing = forcingOf(weather);
  return {
    fogEdge: forcing.fogEdge,
    fogCenter: forcing.fogCenter,
    frost: forcing.frost,
    snowCover: weather.temperature < 1 && forcing.snow > 0.05 ? 1 : 0,
    wet: forcing.rain > 0.02 ? 1 : 0,
  };
};

const approach = (value: number, goal: number, rate: number, dt: number) =>
  value + clamp(goal - value, -rate * dt, rate * dt);

export const advanceSurface = (
  surface: Surface,
  weather: Weather,
  dt: number
): Surface => {
  const { rain, snow, fogEdge, fogCenter, frost } = forcingOf(weather);
  const { temperature } = weather;
  const ease = 1 - Math.exp(-dt / 5);
  const melting = smoothstep(0.5, 12, temperature) + rain * 0.6;
  const snowGoal = snow > 0.03 && temperature < 1 ? 1 : 0;
  return {
    fogEdge: lerp(surface.fogEdge, fogEdge, ease),
    fogCenter: lerp(surface.fogCenter, fogCenter, ease),
    // 长得慢，化得快
    frost: approach(
      surface.frost,
      frost,
      frost > surface.frost ? 1 / 22 : 1 / 10,
      dt
    ),
    snowCover: snowGoal
      ? approach(surface.snowCover, 1, (0.35 + snow) / 32, dt)
      : temperature > 0.5
        ? approach(surface.snowCover, 0, 0.012 + melting / 22, dt)
        : surface.snowCover,
    wet:
      rain > 0.02
        ? approach(surface.wet, 1, 0.05 + rain / 6, dt)
        : // 化雪的路面也是湿的
          approach(
            surface.wet,
            temperature > 0.5 && surface.snowCover > 0.05 ? 0.8 : 0,
            1 / 40,
            dt
          ),
  };
};

export const formatHour = (hour: number): string => {
  const minutes = Math.floor((((hour % 24) + 24) % 24) * 60);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
};

export const describePrecipitation = (weather: Weather): string => {
  const { precipitation } = weather;
  if (precipitation < 0.03) return '停了';
  const { rain, snow } = forcingOf(weather);
  if (rain > 0.05 && snow > 0.05) return '雨夹雪';
  const size =
    precipitation < 0.35 ? '小' : precipitation < 0.7 ? '中' : '大';
  return `${size}${snow > rain ? '雪' : '雨'}`;
};
