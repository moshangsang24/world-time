import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { DateTime } from 'luxon';
import type { CityTimeData } from '@/types/time';
import { MoonPhaseIcon } from '@components/common/MoonPhaseIcon';
import type { GlobeScene } from '@components/visualization/globe/GlobeScene';
import {
  formatCoordinates,
  type TextAnchor,
} from '@components/visualization/globe/shots';
import { useMoon } from '@hooks/useMoon';
import { useSunPosition } from '@hooks/useSunPosition';
import { useTimeStore } from '@store/timeStore';
import { TimeCalculator } from '@utils/timeCalculations';
import { AmbientClock } from './AmbientClock';
import {
  TONE_FILTERS,
  isMoonShot,
  type AmbientConfig,
  type ShotKind,
} from './config';
import {
  AmbientDirector,
  type AmbientContext,
  type AmbientEvent,
  type AmbientView,
} from './director';

/** 预览时让舞台马上放某个镜头或动作；每次新对象触发一次 */
export type StageCue =
  | { shot: ShotKind }
  | { event: AmbientEvent }
  | { meteor: true };

interface AmbientStageProps {
  scene: GlobeScene;
  config: AmbientConfig;
  active: boolean;
  /** 画面已经还给用户 */
  onStopped?: () => void;
  /** 预览画面小，不值得下 8K 图 */
  preview?: boolean;
  cue?: StageCue | null;
}

const CLOCK_SIZES = { s: 78, m: 112, l: 168 };

const partOfDay = (hour: number): string => {
  if (hour < 5) return '凌晨';
  if (hour < 8) return '清晨';
  if (hour < 11) return '上午';
  if (hour < 13) return '中午';
  if (hour < 17) return '下午';
  if (hour < 19) return '傍晚';
  return hour < 23 ? '晚上' : '深夜';
};

const describeCity = (
  city: CityTimeData,
  timezone: string,
  baseName: string
): string => {
  const part = partOfDay(city.currentTime.hour);
  const { hours } = TimeCalculator.differenceFromZone(
    city.currentTime,
    timezone
  );
  if (hours === 0) return part;
  const amount = Math.abs(hours);
  const whole = Math.floor(amount);
  const minutes = Math.round((amount - whole) * 60);
  const text = [whole && `${whole} 小时`, minutes && `${minutes} 分钟`]
    .filter(Boolean)
    .join(' ');
  return `比${baseName}${hours > 0 ? '早' : '晚'} ${text}，${part}`;
};

/** 时钟那一块贴着哪条边。竖屏没有左右之分，一律放上方 */
const placement = (
  anchor: TextAnchor | 'center' | 'bottom-left',
  portrait: boolean,
  unit: number
): React.CSSProperties => {
  const edge = 62 * unit;
  if (anchor === 'center') {
    return {
      left: 0,
      right: 0,
      top: portrait ? '16%' : '13%',
      alignItems: 'center',
      textAlign: 'center',
    };
  }
  if (anchor === 'bottom-left') return { left: edge, bottom: edge };
  if (portrait || anchor === 'top-left') return { left: edge, top: edge };
  if (anchor === 'top-right') {
    return {
      right: edge,
      top: edge,
      alignItems: 'flex-end',
      textAlign: 'right',
    };
  }
  return {
    [anchor]: edge * 1.4,
    top: '50%',
    transform: 'translateY(-55%)',
  };
};

export const AmbientStage: React.FC<AmbientStageProps> = ({
  scene,
  config,
  active,
  onStopped,
  preview = false,
  cue = null,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const directorRef = useRef<AmbientDirector | null>(null);
  const [view, setView] = useState<AmbientView>({ shot: null, covered: false });
  const [size, setSize] = useState({ width: 0, height: 0 });

  const cities = useTimeStore(state => state.cities);
  const baseTime = useTimeStore(state => state.baseTime);
  const baseZone = useTimeStore(state => state.baseZone);
  const { sunPosition } = useSunPosition();
  const { moonPosition, moonPhase } = useMoon();

  const baseCity = cities.find(city => city.id === baseZone.cityId);
  const isNight = baseCity
    ? !baseCity.isDaytime
    : baseTime.hour < 6 || baseTime.hour >= 18;
  const context: AmbientContext = {
    config,
    cities,
    baseCityId: baseZone.cityId,
    home: baseCity ?? { latitude: 30, longitude: baseTime.offset / 4 },
    isNight,
    hour: baseTime.hour,
    minute: baseTime.minute,
    sun: sunPosition,
    moon: moonPosition,
  };
  const latest = useRef({ context, onStopped });
  latest.current = { context, onStopped };

  useEffect(() => {
    const director = new AmbientDirector(scene, latest.current.context, {
      // 换镜头时场景马上要用到新标签的元素，所以同步更新
      onView: next => flushSync(() => setView(next)),
      onStopped: () => latest.current.onStopped?.(),
      label: () => labelRef.current,
      finest: !preview,
    });
    directorRef.current = director;
    return () => {
      directorRef.current = null;
      director.dispose();
      scene.setAmbient(null);
      scene.canvas.style.filter = '';
    };
  }, [scene, preview]);

  useEffect(() => {
    // 放到下一个任务里：flushSync 不能在 effect 里调用
    const timer = setTimeout(() => {
      if (active) directorRef.current?.start();
      else directorRef.current?.stop();
    });
    return () => clearTimeout(timer);
  }, [active, scene, preview]);

  useEffect(() => {
    const timer = setTimeout(() =>
      directorRef.current?.update(latest.current.context)
    );
    return () => clearTimeout(timer);
  }, [baseTime, cities, config]);

  useEffect(() => {
    if (!cue) return;
    const timer = setTimeout(() => {
      if ('meteor' in cue) scene.launchMeteor();
      else if ('event' in cue) directorRef.current?.playEvent(cue.event);
      else directorRef.current?.play({ kind: cue.shot });
    });
    return () => clearTimeout(timer);
  }, [cue, scene]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const update = () =>
      setSize({ width: root.clientWidth, height: root.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const { shot, covered } = view;
  const brightness =
    config.brightness * (isNight ? config.nightBrightness : 1);
  const filter = shot
    ? `${TONE_FILTERS[config.tone]} brightness(${brightness.toFixed(3)})`
    : '';
  useEffect(() => {
    scene.canvas.style.filter = filter;
  }, [scene, filter]);

  const portrait = size.width < size.height;
  // 以 1440 × 900 为准等比缩放，预览小窗和真正的全屏比例一致
  const unit = portrait
    ? size.width / 640
    : Math.min(size.width / 1440, size.height / 820);
  const text = 17 * Math.max(unit, preview ? 0 : 0.78);
  const { show } = config;
  const baseName = baseZone.label.replace(/时间$/, '');
  const lunar = shot ? isMoonShot(shot.plan.kind) : false;
  const city = cities.find(item => item.id === shot?.cityId);
  const anchor =
    config.clockPosition === 'auto'
      ? shot?.plan.text ?? 'top-left'
      : config.clockPosition;
  // 每个镜头错开几个像素，固定位置的时钟也不会烧屏
  const jitter = shot ? [(shot.id * 7) % 13, (shot.id * 5) % 11] : [0, 0];

  const subtitle = [
    show.includes('date') &&
      baseTime.toFormat('M月d日 cccc', { locale: 'zh' }),
    show.includes('city') && baseName,
  ].filter(Boolean);
  const caption = describeEvent(shot?.event ?? null, city, baseTime);

  return (
    <div
      ref={rootRef}
      // 盖住地球：第一下点击只用来唤醒，不会选中城市
      className={`absolute inset-0 z-30 overflow-hidden text-white select-none ${
        active || shot ? '' : 'pointer-events-none'
      }`}
      style={{
        textShadow: '0 0 3px rgba(0,0,0,.55), 0 1px 18px rgba(0,0,0,.6)',
        fontSize: text,
        // 暖色调是给夜里看的，白字太刺眼
        color: config.tone === 'warm' ? '#f0a070' : undefined,
      }}
      data-ambient={shot?.plan.kind ?? ''}
    >
      <div
        className="absolute inset-0 bg-[#02040b] ease-in-out transition-opacity"
        style={{
          opacity: covered ? 1 : 0,
          transitionDuration: `${active ? 850 : 200}ms`,
        }}
      />

      {shot && (
        <div
          className="absolute inset-0 transition-opacity duration-700"
          style={{ opacity: covered ? 0 : textOpacity(brightness) }}
        >
          <div
            key={shot.id}
            className="absolute flex flex-col"
            style={{
              ...placement(anchor, portrait, unit),
              // 表盘是圆的，文字放在它正下方
              ...(config.clock === 'analog' && { alignItems: 'center' }),
              marginLeft: jitter[0],
              marginTop: jitter[1],
            }}
          >
            <AmbientClock
              time={baseTime}
              style={config.clock}
              seconds={show.includes('seconds')}
              // 贴着侧边时旁边是大片空白，可以大一些
              size={
                CLOCK_SIZES[config.clockSize] *
                unit *
                (!portrait && (anchor === 'left' || anchor === 'right') ? 1.3 : 1)
              }
            />
            {subtitle.length > 0 && (
              <div
                className="opacity-80 tracking-wider whitespace-nowrap"
                style={{ marginTop: '0.9em' }}
              >
                {subtitle.join('　')}
              </div>
            )}
            {show.includes('moon') && lunar && (
              <div
                className="flex items-center opacity-80 tracking-wider whitespace-nowrap"
                style={{ marginTop: '1.2em', gap: '0.5em' }}
              >
                <MoonPhaseIcon
                  elongation={moonPhase.elongation}
                  className="w-[1.4em] h-[1.4em]"
                />
                {moonPhase.name}，亮了 {Math.round(moonPhase.fraction * 100)}%
              </div>
            )}
            {show.includes('data') && (
              <Readout scene={scene} time={baseTime} />
            )}
          </div>

          {caption ? (
            <div className="absolute inset-x-0 text-center" style={{ bottom: '8%' }}>
              <div className="tracking-widest" style={{ fontSize: '1.8em' }}>
                {caption.title}
              </div>
              <div className="opacity-80 tracking-wider">{caption.detail}</div>
            </div>
          ) : (
            show.includes('place') &&
            shot.plan.caption && (
              <div
                className="absolute opacity-90 tracking-wider"
                style={{ right: 48 * unit, bottom: 38 * unit }}
              >
                {shot.plan.caption}
              </div>
            )
          )}

          {city && (
            <div
              key={`${shot.id}-label`}
              ref={labelRef}
              className="invisible absolute left-0 top-0"
            >
              <span className="absolute -left-1 -top-1 w-2 h-2 rounded-full bg-amber-200 shadow-[0_0_14px_4px_rgba(251,191,36,.6)]" />
              <span className="ambient-ripple absolute rounded-full border border-amber-200/60" />
              {!shot.event && show.includes('place') && (
                <div
                  className="absolute whitespace-nowrap"
                  style={{ left: '3em', top: '-2.6em' }}
                >
                  {/* 城市灯光上面直接写字看不清，垫一团暗 */}
                  <div
                    className="absolute -z-10 bg-[radial-gradient(closest-side,rgba(2,4,11,.75),transparent)]"
                    style={{ inset: '-2.2em -3.5em' }}
                  />
                  <div className="font-medium" style={{ fontSize: '1.45em' }}>
                    {city.name}
                  </div>
                  <div
                    className="tabular-nums font-extralight leading-tight"
                    style={{ fontSize: '2.5em' }}
                  >
                    {city.currentTime.toFormat('HH:mm')}
                  </div>
                  <div className="opacity-80" style={{ fontSize: '0.85em' }}>
                    {describeCity(city, baseZone.timezone, baseName)}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/** 画面调暗时文字也跟着暗，但不能暗到看不清 */
const textOpacity = (brightness: number) => 0.45 + 0.55 * brightness;

const describeEvent = (
  event: AmbientEvent | null,
  city: CityTimeData | undefined,
  time: DateTime
): { title: string; detail: string } | null => {
  if (!event) return null;
  if (event.type === 'hour') {
    return { title: `${time.hour} 点整`, detail: '看地球转过一整天' };
  }
  if (!city) return null;
  return {
    title: `${city.name}，${event.type === 'sunrise' ? '日出' : '日落'}`,
    detail: `当地 ${city.currentTime.toFormat('HH:mm')}`,
  };
};

/** 仪表：每秒随时间刷新一次 */
const Readout: React.FC<{ scene: GlobeScene; time: DateTime }> = ({
  scene,
  time,
}) => {
  const { sunPosition } = useSunPosition();
  const camera = scene.describeAmbient();
  const rows = [
    ['UTC', time.toUTC().toFormat('HH:mm:ss')],
    [
      '太阳直射点',
      formatCoordinates({
        latitude: sunPosition.declination,
        longitude: sunPosition.longitude,
      }),
    ],
    ...(camera
      ? [
          ['镜头位置', camera.place],
          ['镜头高度', `${Math.round(camera.heightKm)} km`],
        ]
      : []),
  ];
  return (
    <dl
      className="grid grid-cols-[auto_auto] tabular-nums text-left leading-loose"
      style={{
        marginTop: '1em',
        columnGap: '2.5em',
        fontFamily:
          "ui-monospace, 'SF Mono', Menlo, 'Cascadia Mono', Consolas, monospace",
        fontSize: '0.9em',
      }}
    >
      {rows.map(([label, value]) => (
        <React.Fragment key={label}>
          <dt className="opacity-60">{label}</dt>
          <dd className="text-right">{value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
};
