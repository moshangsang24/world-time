import React from 'react';
import { Pause, Play } from 'lucide-react';
import {
  MAX_TEMPERATURE,
  MIN_TEMPERATURE,
  PRESETS,
  describePrecipitation,
  formatHour,
} from './core/climate';
import type { WindowScene, WindowState } from './WindowScene';

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  text: string;
  onChange: (value: number) => void;
  children?: React.ReactNode;
}

const Slider: React.FC<SliderProps> = ({
  label,
  value,
  min,
  max,
  step,
  text,
  onChange,
  children,
}) => {
  const filled = ((value - min) / (max - min)) * 100;
  return (
    <label className="flex min-w-0 items-center gap-2 text-[13px] text-[#c9b9ae]">
      <span className="whitespace-nowrap">{label}</span>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={text}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={event => onChange(Number(event.target.value))}
        className="window-slider min-w-0 flex-1 lg:w-14 min-[1500px]:w-24 short:w-12"
        style={{ '--filled': `${filled}%` } as React.CSSProperties}
      />
      <span className="w-[3.2em] whitespace-nowrap tabular-nums text-[#ffe2c4]">
        {text}
      </span>
      {children}
    </label>
  );
};

/** 窗台上的操作条 */
export const Controls: React.FC<{ scene: WindowScene; state: WindowState }> = ({
  scene,
  state,
}) => {
  const { weather, preset, clockRunning } = state;
  const temperature = Math.round(weather.temperature);
  return (
    <div
      role="group"
      aria-label="天气"
      className="flex max-w-full flex-col gap-2 rounded-2xl border border-[#ffdcbe]/15 bg-[#120f16]/70 px-3 py-2.5
                 lg:flex-row lg:items-center lg:gap-3.5 xl:gap-5 xl:px-5 short:flex-row short:items-center short:gap-3 short:py-1.5"
    >
      <div role="radiogroup" aria-label="场景" className="flex justify-between gap-0.5">
        {PRESETS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={preset === id}
            onClick={() => scene.setPreset(id)}
            className={`whitespace-nowrap rounded-full px-3 py-1 text-[13px] transition lg:px-2.5-colors ${
              preset === id
                ? 'bg-[#ffc48c]/25 text-[#ffe2c4]'
                : 'text-[#c9b9ae] hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <Slider
        label="气温"
        value={weather.temperature}
        min={MIN_TEMPERATURE}
        max={MAX_TEMPERATURE}
        step={0.5}
        text={`${temperature < 0 ? '−' : ''}${Math.abs(temperature)}°`}
        onChange={value => scene.setWeather({ temperature: value })}
      />
      <Slider
        label="雨雪"
        value={weather.precipitation}
        min={0}
        max={1}
        step={0.01}
        text={describePrecipitation(weather)}
        onChange={precipitation => scene.setWeather({ precipitation })}
      />
      <Slider
        label="时间"
        value={weather.hour}
        min={0}
        max={23.98}
        step={0.02}
        text={formatHour(weather.hour)}
        onChange={hour => scene.setWeather({ hour })}
      >
        <button
          type="button"
          onClick={() => scene.setClockRunning(!clockRunning)}
          aria-label={clockRunning ? '让时间停住' : '让时间走'}
          title={clockRunning ? '让时间停住' : '让时间走'}
          className="-ml-1 rounded p-1 text-[#c9b9ae] hover:text-white"
        >
          {clockRunning ? (
            <Pause className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
        </button>
      </Slider>
    </div>
  );
};
