// 锁屏动画的配置与预设。首屏包会引用这里，不能引用 three。

export type ShotKind =
  | 'far'
  | 'sunrise'
  | 'city'
  | 'terminator'
  | 'moon'
  | 'earthrise';
export type InfoKind = 'seconds' | 'date' | 'city' | 'place' | 'moon' | 'data';
export type EventKind = 'sun' | 'hour' | 'meteor';
export type ClockStyle =
  | 'thin'
  | 'bold'
  | 'serif'
  | 'mono'
  | 'analog'
  | 'none';

export interface AmbientConfig {
  shots: ShotKind[];
  /** 晚上（基准城市日落到日出）放什么 */
  night: 'moon' | 'mix' | 'same';
  pace: 'slow' | 'normal' | 'fast' | 'still';
  tone: 'natural' | 'cool' | 'warm' | 'mono';
  /** 0.2–1 */
  brightness: number;
  /** 晚上在 brightness 的基础上再乘这个数 */
  nightBrightness: number;
  clock: ClockStyle;
  clockSize: 's' | 'm' | 'l';
  /** auto：按镜头换位置，不挡主角，也不会一直停在一处烧屏 */
  clockPosition: 'auto' | 'top-left' | 'center' | 'bottom-left';
  show: InfoKind[];
  events: EventKind[];
  quality: 'smooth' | 'saver';
}

export const SHOT_KINDS: readonly ShotKind[] = [
  'far',
  'sunrise',
  'city',
  'terminator',
  'moon',
  'earthrise',
];
const MOON_SHOTS: readonly ShotKind[] = ['moon', 'earthrise'];
export const isMoonShot = (kind: ShotKind) => MOON_SHOTS.includes(kind);

export const MIN_BRIGHTNESS = 0.2;

const DOCUMENTARY: AmbientConfig = {
  shots: [...SHOT_KINDS],
  night: 'moon',
  pace: 'normal',
  tone: 'natural',
  brightness: 1,
  nightBrightness: 0.7,
  clock: 'thin',
  clockSize: 'm',
  clockPosition: 'auto',
  show: ['date', 'city', 'place', 'moon'],
  events: ['sun', 'hour', 'meteor'],
  quality: 'smooth',
};

export type PresetId =
  | 'documentary'
  | 'moonlit'
  | 'minimal'
  | 'instrument'
  | 'sleep'
  | 'analog';

export const PRESETS: ReadonlyArray<{
  id: PresetId;
  label: string;
  config: AmbientConfig;
}> = [
  { id: 'documentary', label: '纪录片', config: DOCUMENTARY },
  {
    id: 'moonlit',
    label: '月夜',
    config: { ...DOCUMENTARY, shots: [...MOON_SHOTS], night: 'same' },
  },
  {
    id: 'minimal',
    label: '极简',
    config: {
      ...DOCUMENTARY,
      // 居中的大字会压住远景里的地球
      shots: ['sunrise', 'terminator'],
      night: 'same',
      tone: 'mono',
      brightness: 0.8,
      clock: 'bold',
      clockSize: 'l',
      clockPosition: 'center',
      show: [],
      events: [],
    },
  },
  {
    id: 'instrument',
    label: '仪表',
    config: {
      ...DOCUMENTARY,
      shots: ['sunrise', 'city', 'terminator'],
      night: 'same',
      clock: 'mono',
      clockPosition: 'top-left',
      show: ['seconds', 'date', 'place', 'moon', 'data'],
    },
  },
  {
    id: 'sleep',
    label: '安睡',
    config: {
      ...DOCUMENTARY,
      shots: [...MOON_SHOTS],
      night: 'same',
      pace: 'slow',
      tone: 'warm',
      brightness: 0.45,
      nightBrightness: 0.8,
      show: [],
      events: [],
      quality: 'saver',
    },
  },
  {
    id: 'analog',
    label: '钟表',
    config: { ...DOCUMENTARY, shots: ['far', 'moon'], clock: 'analog' },
  },
];

export const DEFAULT_PRESET: PresetId = 'documentary';

export const presetConfig = (id: PresetId): AmbientConfig =>
  PRESETS.find(preset => preset.id === id)?.config ?? DOCUMENTARY;

/** 每个镜头停留多久（秒）。不换镜头时用来决定来回移动的快慢 */
export const SHOT_SECONDS: Record<AmbientConfig['pace'], number> = {
  slow: 120,
  normal: 60,
  fast: 25,
  still: 90,
};

export const TONE_FILTERS: Record<AmbientConfig['tone'], string> = {
  natural: '',
  cool: 'saturate(0.7) hue-rotate(10deg)',
  warm: 'sepia(1) saturate(1.6) hue-rotate(-18deg)',
  mono: 'grayscale(1) contrast(1.1)',
};

/** 此刻轮流放哪些镜头。至少返回一个 */
export const playlist = (
  { shots, night }: Pick<AmbientConfig, 'shots' | 'night'>,
  isNight: boolean
): ShotKind[] => {
  const ordered = SHOT_KINDS.filter(kind => shots.includes(kind));
  if (ordered.length === 0) return ['far'];
  if (night === 'same' || (night === 'mix' && isNight)) return ordered;
  const wanted = ordered.filter(kind => isMoonShot(kind) === isNight);
  return wanted.length > 0 ? wanted : ordered;
};

const oneOf = <T>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;

const listOf = <T>(
  value: unknown,
  options: readonly T[],
  fallback: readonly T[]
): T[] =>
  Array.isArray(value)
    ? options.filter(option => value.includes(option))
    : [...fallback];

const level = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(MIN_BRIGHTNESS, value))
    : fallback;

/** 浏览器里存的数据可能来自旧版本或被改坏，逐项校验 */
export const sanitizeConfig = (value: unknown): AmbientConfig => {
  const raw = (value ?? {}) as Partial<Record<keyof AmbientConfig, unknown>>;
  const base = DOCUMENTARY;
  const shots = listOf(raw.shots, SHOT_KINDS, base.shots);
  return {
    shots: shots.length > 0 ? shots : [...base.shots],
    night: oneOf(raw.night, ['moon', 'mix', 'same'], base.night),
    pace: oneOf(raw.pace, ['slow', 'normal', 'fast', 'still'], base.pace),
    tone: oneOf(raw.tone, ['natural', 'cool', 'warm', 'mono'], base.tone),
    brightness: level(raw.brightness, base.brightness),
    nightBrightness: level(raw.nightBrightness, base.nightBrightness),
    clock: oneOf(
      raw.clock,
      ['thin', 'bold', 'serif', 'mono', 'analog', 'none'],
      base.clock
    ),
    clockSize: oneOf(raw.clockSize, ['s', 'm', 'l'], base.clockSize),
    clockPosition: oneOf(
      raw.clockPosition,
      ['auto', 'top-left', 'center', 'bottom-left'],
      base.clockPosition
    ),
    show: listOf(
      raw.show,
      ['seconds', 'date', 'city', 'place', 'moon', 'data'],
      base.show
    ),
    events: listOf(raw.events, ['sun', 'hour', 'meteor'], base.events),
    quality: oneOf(raw.quality, ['smooth', 'saver'], base.quality),
  };
};
