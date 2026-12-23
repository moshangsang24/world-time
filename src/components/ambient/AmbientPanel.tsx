import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import cityThumb from '@/assets/ambient/city.webp';
import earthriseThumb from '@/assets/ambient/earthrise.webp';
import farThumb from '@/assets/ambient/far.webp';
import moonThumb from '@/assets/ambient/moon.webp';
import sunriseThumb from '@/assets/ambient/sunrise.webp';
import terminatorThumb from '@/assets/ambient/terminator.webp';
import { GlobeScene } from '@components/visualization/globe/GlobeScene';
import { cloudDriftAt } from '@components/visualization/globe/astronomy';
import { enterLock } from '@hooks/useImmersive';
import { useMoon } from '@hooks/useMoon';
import { useSunPosition } from '@hooks/useSunPosition';
import { activeConfig, useAmbientStore } from '@store/ambientStore';
import { useSettingsStore } from '@store/settingsStore';
import { useTimeStore } from '@store/timeStore';
import { AmbientStage, type StageCue } from './AmbientStage';
import {
  MIN_BRIGHTNESS,
  PRESETS,
  SHOT_KINDS,
  TONE_FILTERS,
  playlist,
  type AmbientConfig,
  type EventKind,
  type InfoKind,
  type PresetId,
  type ShotKind,
} from './config';

const SHOT_INFO: Record<ShotKind, { label: string; image: string }> = {
  far: { label: '远景', image: farThumb },
  sunrise: { label: '日出', image: sunriseThumb },
  city: { label: '到访城市', image: cityThumb },
  terminator: { label: '晨昏线', image: terminatorThumb },
  moon: { label: '月面', image: moonThumb },
  earthrise: { label: '地球升起', image: earthriseThumb },
};

const PRESET_IMAGES: Record<PresetId, string> = {
  documentary: sunriseThumb,
  moonlit: moonThumb,
  minimal: terminatorThumb,
  instrument: cityThumb,
  sleep: earthriseThumb,
  analog: farThumb,
};

type Options<T extends string> = ReadonlyArray<{ value: T; label: string }>;

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <section className="py-3 border-t first:border-t-0 border-slate-800">
    <h3 className="mb-1 text-xs text-slate-400">{title}</h3>
    {children}
  </section>
);

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 min-h-[44px] py-1.5">
    <span className="text-sm whitespace-nowrap">{label}</span>
    {children}
  </div>
);

const Choice = <T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Options<T>;
  onChange: (value: T) => void;
}) => (
  <Row label={label}>
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex p-0.5 rounded-lg bg-slate-800"
    >
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={`px-2.5 sm:px-3 py-1 rounded-md text-[13px] whitespace-nowrap transition-colors ${
            value === option.value
              ? 'bg-slate-500 text-white'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  </Row>
);

const Chips = <T extends string>({
  label,
  values,
  options,
  onToggle,
}: {
  label: string;
  values: readonly T[];
  options: Options<T>;
  onToggle: (value: T, on: boolean) => void;
}) => (
  <Row label={label}>
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap sm:justify-end gap-1.5"
    >
      {options.map(option => {
        const on = values.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(option.value, !on)}
            className={`px-3 py-1 rounded-full border text-[13px] whitespace-nowrap transition-colors ${
              on
                ? 'border-blue-500 bg-blue-700/40 text-blue-100'
                : 'border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  </Row>
);

const Slider: React.FC<{
  label: string;
  value: number;
  onChange: (value: number) => void;
}> = ({ label, value, onChange }) => (
  <Row label={label}>
    <span className="flex items-center gap-3">
      <input
        type="range"
        aria-label={label}
        min={MIN_BRIGHTNESS * 100}
        max={100}
        step={5}
        value={Math.round(value * 100)}
        onChange={event => onChange(Number(event.target.value) / 100)}
        className="w-40 sm:w-48 accent-blue-500"
      />
      <span className="w-10 text-right text-[13px] text-slate-400 tabular-nums">
        {Math.round(value * 100)}%
      </span>
    </span>
  </Row>
);

const Thumb: React.FC<{
  label: string;
  image: string;
  selected: boolean;
  dimmed?: boolean;
  filter?: string;
  toggle?: boolean;
  onClick: () => void;
}> = ({ label, image, selected, dimmed, filter, toggle, onClick }) => (
  <button
    type="button"
    {...(toggle
      ? { 'aria-pressed': selected }
      : { role: 'radio', 'aria-checked': selected })}
    onClick={onClick}
    className="group min-w-0 text-center outline-none"
  >
    <span
      className={`block rounded-lg overflow-hidden ring-offset-2 ring-offset-slate-950 transition
                  group-focus-visible:ring-2 group-focus-visible:ring-white ${
                    selected ? 'ring-2 ring-blue-500' : 'ring-1 ring-slate-700'
                  } ${dimmed ? 'opacity-45 group-hover:opacity-80' : ''}`}
    >
      <img
        src={image}
        alt=""
        className="w-full aspect-[16/9] object-cover"
        style={{ filter }}
      />
    </span>
    <span
      className={`block mt-2 text-xs truncate ${
        selected ? 'text-white' : 'text-slate-400'
      }`}
    >
      {label}
    </span>
  </button>
);

/** 预览用自己的场景，不影响后面的地球 */
const Preview: React.FC<{ config: AmbientConfig; cue: StageCue | null }> = ({
  config,
  cue,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<GlobeScene | null>(null);
  const [error, setError] = useState(false);
  const { sunPosition } = useSunPosition();
  const { moonPosition } = useMoon();
  const cloudDrift = useTimeStore(state =>
    cloudDriftAt(state.baseTime.toMillis())
  );
  const showClouds = useSettingsStore(state => state.showClouds);
  const initial = useRef({
    sun: sunPosition,
    moon: moonPosition,
    mode: 'earth' as const,
    home: { azimuth: 0, elevation: 0 },
    showMoon: false,
    showClouds,
    cloudDrift,
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let created: GlobeScene;
    try {
      created = new GlobeScene(host, initial.current, {
        onReady: () => setScene(created),
        onError: () => setError(true),
        onMorphEnd: () => undefined,
      });
    } catch {
      setError(true);
      return;
    }
    const updateSize = () =>
      created.resize(host.clientWidth, host.clientHeight);
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(host);
    return () => {
      observer.disconnect();
      setScene(null);
      created.dispose();
    };
  }, []);

  useEffect(
    () => scene?.setSky(sunPosition, moonPosition, cloudDrift),
    [scene, sunPosition, moonPosition, cloudDrift]
  );

  return (
    <div className="relative w-full aspect-[16/10] rounded-xl overflow-hidden bg-[#02040b]">
      <div ref={hostRef} className="absolute inset-0" />
      {scene && !error && (
        <AmbientStage scene={scene} config={config} active preview cue={cue} />
      )}
      {error && (
        <p className="absolute inset-0 grid place-items-center text-sm text-slate-400">
          浏览器不支持 3D，看不了预览
        </p>
      )}
    </div>
  );
};

interface AmbientPanelProps {
  onClose: () => void;
}

const AmbientPanel: React.FC<AmbientPanelProps> = ({ onClose }) => {
  const enabled = useAmbientStore(state => state.enabled);
  const style = useAmbientStore(state => state.style);
  const custom = useAmbientStore(state => state.custom);
  const { setEnabled, setStyle, update, reset } = useAmbientStore.getState();
  const config = React.useMemo(
    () => activeConfig({ style, custom }),
    [style, custom]
  );
  const [cue, setCue] = useState<StageCue | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const isNight = () => {
    const { cities, baseZone } = useTimeStore.getState();
    return cities.find(city => city.id === baseZone.cityId)?.isDaytime === false;
  };
  const chooseStyle = (next: PresetId | 'custom') => {
    setStyle(next);
    const { shots, night } = activeConfig({ style: next, custom });
    setCue({ shot: playlist({ shots, night }, isNight())[0] });
  };
  const toggleShot = (kind: ShotKind) => {
    const on = !config.shots.includes(kind);
    const shots = on
      ? [...config.shots, kind]
      : config.shots.filter(item => item !== kind);
    if (shots.length === 0) return; // 至少留一个
    update({ shots });
    if (on) setCue({ shot: kind });
  };
  const toggleShow = (kind: InfoKind, on: boolean) =>
    update({
      show: on
        ? [...config.show, kind]
        : config.show.filter(item => item !== kind),
    });
  const toggleEvent = (kind: EventKind, on: boolean) => {
    update({
      events: on
        ? [...config.events, kind]
        : config.events.filter(item => item !== kind),
    });
    // 打开时演示一次
    if (!on) return;
    if (kind === 'meteor') setCue({ meteor: true });
    else if (kind === 'hour') setCue({ event: { type: 'hour' } });
    else {
      const [city] = useTimeStore.getState().cities;
      if (city) setCue({ event: { type: 'sunrise', cityId: city.id } });
    }
  };

  const handleEnter = () => {
    useTimeStore.getState().resetToRealTime();
    useSettingsStore.getState().setPreferredView('3d');
    enterLock();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ambient-title"
      className="fixed inset-0 z-50 bg-slate-950 [color-scheme:dark] text-slate-100 overflow-y-auto lg:overflow-hidden lg:flex"
    >
      <div className="lg:flex-1 lg:min-w-0 lg:h-full lg:overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-4xl space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 id="ambient-title" className="text-lg font-bold">
              锁屏
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭锁屏设置"
              className="p-1.5 rounded text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <Preview config={config} cue={cue} />

          <div
            role="radiogroup"
            aria-label="风格"
            className="grid grid-cols-3 sm:grid-cols-6 gap-x-3.5 gap-y-3"
          >
            {PRESETS.map(({ id, label, config: preset }) => (
              <Thumb
                key={id}
                label={label}
                image={PRESET_IMAGES[id]}
                filter={`${TONE_FILTERS[preset.tone]} brightness(${Math.max(
                  0.6,
                  preset.brightness
                )})`}
                selected={style === id}
                onClick={() => chooseStyle(id)}
              />
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm">
            <button
              type="button"
              onClick={handleEnter}
              className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 transition-colors"
            >
              进入锁屏
            </button>
            {custom && (
              <button
                type="button"
                aria-pressed={style === 'custom'}
                onClick={() => chooseStyle('custom')}
                className={`px-5 py-2.5 rounded-lg border transition-colors ${
                  style === 'custom'
                    ? 'border-blue-500 text-white'
                    : 'border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                我的风格
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                reset();
                setCue(null);
              }}
              className="px-5 py-2.5 rounded-lg border border-slate-700 text-slate-300 hover:text-white transition-colors"
            >
              恢复默认
            </button>
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            在任意风格上改动，结果都会存成“我的风格”，覆盖上一次存的。
            画面里的昼夜和月相都是此刻真实的。
          </p>
        </div>
      </div>

      <div className="lg:w-[560px] lg:h-full lg:overflow-y-auto bg-slate-900 lg:border-l border-slate-800 px-4 sm:px-6 py-3">
        <Section title="镜头（可多选，轮流出现）">
          <div className="grid grid-cols-3 gap-x-3.5 gap-y-3 py-2">
            {SHOT_KINDS.map(kind => (
              <Thumb
                key={kind}
                toggle
                label={SHOT_INFO[kind].label}
                image={SHOT_INFO[kind].image}
                selected={config.shots.includes(kind)}
                dimmed={!config.shots.includes(kind)}
                onClick={() => toggleShot(kind)}
              />
            ))}
          </div>
          <Choice
            label="晚上"
            value={config.night}
            onChange={night => update({ night })}
            options={[
              { value: 'moon', label: '只放月亮' },
              { value: 'mix', label: '混着放' },
              { value: 'same', label: '和白天一样' },
            ]}
          />
          <Choice
            label="换镜头"
            value={config.pace}
            onChange={pace => update({ pace })}
            options={[
              { value: 'slow', label: '慢' },
              { value: 'normal', label: '适中' },
              { value: 'fast', label: '快' },
              { value: 'still', label: '不换' },
            ]}
          />
        </Section>

        <Section title="画面">
          <Choice
            label="色调"
            value={config.tone}
            onChange={tone => update({ tone })}
            options={[
              { value: 'natural', label: '原色' },
              { value: 'cool', label: '冷' },
              { value: 'warm', label: '暖' },
              { value: 'mono', label: '黑白' },
            ]}
          />
          <Slider
            label="亮度"
            value={config.brightness}
            onChange={brightness => update({ brightness })}
          />
          <Slider
            label="晚上再调暗到"
            value={config.nightBrightness}
            onChange={nightBrightness => update({ nightBrightness })}
          />
        </Section>

        <Section title="时钟">
          <Choice
            label="样式"
            value={config.clock}
            onChange={clock => update({ clock })}
            options={[
              { value: 'thin', label: '细' },
              { value: 'bold', label: '粗' },
              { value: 'serif', label: '衬线' },
              { value: 'mono', label: '等宽' },
              { value: 'analog', label: '指针' },
              { value: 'none', label: '不显示' },
            ]}
          />
          <Choice
            label="大小"
            value={config.clockSize}
            onChange={clockSize => update({ clockSize })}
            options={[
              { value: 's', label: '小' },
              { value: 'm', label: '中' },
              { value: 'l', label: '大' },
            ]}
          />
          <Choice
            label="位置"
            value={config.clockPosition}
            onChange={clockPosition => update({ clockPosition })}
            options={[
              { value: 'auto', label: '跟着镜头' },
              { value: 'top-left', label: '左上' },
              { value: 'center', label: '居中' },
              { value: 'bottom-left', label: '左下' },
            ]}
          />
          <Chips
            label="显示"
            values={config.show}
            onToggle={toggleShow}
            options={[
              { value: 'seconds', label: '秒' },
              { value: 'date', label: '日期' },
              { value: 'city', label: '城市' },
              { value: 'place', label: '地点说明' },
              { value: 'moon', label: '月相' },
              { value: 'data', label: '仪表数据' },
            ]}
          />
        </Section>

        <Section title="动作">
          <Chips
            label="隔一段时间"
            values={config.events}
            onToggle={toggleEvent}
            options={[
              { value: 'sun', label: '城市日出日落' },
              { value: 'hour', label: '整点快转一天' },
              { value: 'meteor', label: '流星' },
            ]}
          />
          <Choice
            label="流畅度"
            value={config.quality}
            onChange={quality => update({ quality })}
            options={[
              { value: 'smooth', label: '流畅' },
              { value: 'saver', label: '省电' },
            ]}
          />
          <Choice
            label="全屏静止后自动开始"
            value={enabled ? 'on' : 'off'}
            onChange={value => setEnabled(value === 'on')}
            options={[
              { value: 'on', label: '开' },
              { value: 'off', label: '关' },
            ]}
          />
        </Section>
      </div>
    </div>
  );
};

export default AmbientPanel;
