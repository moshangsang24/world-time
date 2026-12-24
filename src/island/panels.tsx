import React from 'react';
import {
  ArrowRightFromLine,
  Clock,
  CloudRain,
  Dices,
  Download,
  Droplet,
  Eye,
  Mountain,
  Orbit,
  RotateCcw,
  Shovel,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import { siteUrl } from '@utils/siteUrl';
import type { IslandState, Tool } from './IslandController';

const PANEL =
  'absolute rounded-2xl border border-white/10 bg-[#0c1624]/85 text-slate-200';
const SLIDER = 'h-5 w-full cursor-pointer accent-sky-400 disabled:cursor-default';

const TOOLS: ReadonlyArray<{ value: Tool; label: string; icon: LucideIcon }> = [
  { value: 'raise', label: '隆起', icon: Mountain },
  { value: 'dig', label: '下挖', icon: Shovel },
  { value: 'smooth', label: '抹平', icon: Waves },
  { value: 'push', label: '推动', icon: ArrowRightFromLine },
  { value: 'look', label: '看看', icon: Eye },
];

interface ToolPanelProps {
  tool: Tool;
  brushSize: number;
  onToolChange: (tool: Tool) => void;
  onBrushSizeChange: (size: number) => void;
}

/** 电脑和手机横屏在左侧竖排，手机竖屏在底部横排 */
export const ToolPanel: React.FC<ToolPanelProps> = ({
  tool,
  brushSize,
  onToolChange,
  onBrushSizeChange,
}) => (
  <div
    data-panel
    className={`${PANEL} inset-x-3 bottom-[92px] p-1.5
                md:inset-x-auto md:bottom-auto md:left-6 md:top-1/2 md:-translate-y-1/2 md:p-2
                short:inset-x-auto short:bottom-auto short:left-3 short:top-1/2 short:-translate-y-1/2 short:p-1`}
  >
    <div
      role="radiogroup"
      aria-label="工具"
      className="flex justify-between gap-1 md:flex-col short:flex-col short:gap-0"
    >
      {TOOLS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={tool === value}
          aria-label={label}
          title={label}
          onClick={() => onToolChange(value)}
          className={`flex h-[52px] flex-1 flex-col items-center justify-center gap-1 rounded-[10px] text-xs
                      transition-colors md:h-[58px] md:w-[62px] md:flex-none
                      short:h-10 short:w-11 short:flex-none ${
                        tool === value
                          ? 'bg-slate-100 font-semibold text-slate-900'
                          : 'text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
        >
          <Icon className="h-5 w-5" />
          <span className="short:hidden">{label}</span>
        </button>
      ))}
    </div>
    {tool !== 'look' && (
      <label
        className="mt-1.5 flex items-center gap-3 border-t border-white/10 px-2 pt-1.5 text-[11px] text-slate-400
                   md:w-[62px] md:flex-col md:gap-0 md:px-0 md:text-center
                   short:w-11 short:px-0 short:pt-0.5"
      >
        <span className="whitespace-nowrap short:hidden">笔刷大小</span>
        <input
          type="range"
          aria-label="笔刷大小"
          min={0}
          max={1}
          step={0.05}
          value={brushSize}
          onChange={event => onBrushSizeChange(Number(event.target.value))}
          className={SLIDER}
        />
      </label>
    )}
  </div>
);

interface ActionBarProps {
  onRandomize: () => void;
  onClear: () => void;
  onSaveImage: () => void;
}

export const ActionBar: React.FC<ActionBarProps> = ({
  onRandomize,
  onClear,
  onSaveImage,
}) => {
  const style = `flex h-10 items-center gap-1.5 rounded-[10px] border border-white/15 bg-[#0c1624]/85
                 px-2 text-[13px] text-slate-200 transition-colors hover:bg-slate-700/80 hover:text-white sm:px-2.5 lg:px-3.5
                 short:h-9`;
  const buttons = [
    { label: '随机一座', icon: Dices, onClick: onRandomize, always: true },
    { label: '重新开始', icon: RotateCcw, onClick: onClear },
    { label: '存成图片', icon: Download, onClick: onSaveImage },
  ];
  return (
    <div data-panel className="flex gap-1 sm:gap-1.5 md:gap-2">
      {buttons.map(({ label, icon: Icon, onClick, always }) => (
        <button
          key={label}
          type="button"
          onClick={onClick}
          aria-label={label}
          title={label}
          className={style}
        >
          <Icon className="h-4 w-4" />
          <span className={always ? 'hidden sm:inline' : 'hidden lg:inline'}>
            {label}
          </span>
        </button>
      ))}
      <a
        href={siteUrl('island', 'chaos')}
        aria-label="混沌实验室"
        title="混沌实验室"
        className={style}
      >
        <Orbit className="h-4 w-4" />
        <span className="hidden lg:inline">混沌</span>
      </a>
      <a
        href={siteUrl('island', 'window')}
        aria-label="窗外"
        title="窗外"
        className={style}
      >
        <CloudRain className="h-4 w-4" />
        <span className="hidden lg:inline">窗外</span>
      </a>
      <a href={siteUrl('island', 'main')} aria-label="世界时间" title="世界时间" className={style}>
        <Clock className="h-4 w-4" />
        <span className="hidden lg:inline">世界时间</span>
      </a>
    </div>
  );
};

const formatDrops = (drops: number): string =>
  drops >= 10_000
    ? `${Number((drops / 10_000).toFixed(1))} 万滴雨`
    : `${drops} 滴雨`;

interface RainPanelProps {
  state: IslandState;
  onToggleRain: () => void;
  onStepChange: (step: number) => void;
}

export const RainPanel: React.FC<RainPanelProps> = ({
  state,
  onToggleRain,
  onStepChange,
}) => {
  const { raining, rainProgress, drops, step, steps, stats, ready } = state;
  const label = raining ? '雨停' : drops > 0 ? '继续下' : '下雨';
  const Icon = raining ? CloudRain : Droplet;
  return (
    <div
      data-panel
      className={`${PANEL} inset-x-3 bottom-3 flex items-center gap-3 p-2.5 pr-4
                  md:inset-x-auto md:bottom-6 md:left-1/2 md:w-[600px] md:max-w-[calc(100vw-232px)] md:-translate-x-1/2 md:gap-5
                  short:inset-x-auto short:bottom-2 short:left-1/2 short:w-[440px] short:-translate-x-1/2 short:p-1.5 short:pr-4`}
    >
      <button
        type="button"
        onClick={onToggleRain}
        disabled={!ready || stats.landRatio === 0}
        className="flex h-11 shrink-0 items-center gap-2 rounded-[10px] bg-sky-500 px-4 text-[15px] font-semibold
                   text-white transition-colors hover:bg-sky-400 disabled:bg-slate-600 disabled:text-slate-400
                   md:px-5 short:h-9"
      >
        <Icon className="h-[18px] w-[18px]" />
        {label}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex justify-between gap-2 whitespace-nowrap text-xs text-slate-300">
          <span className="tabular-nums">
            {drops > 0 ? `已落下 ${formatDrops(drops)}` : '还没下过雨'}
          </span>
          <span className="truncate text-slate-400">
            {raining
              ? `${Math.round(rainProgress * 100)}%`
              : steps > 1
                ? step < steps - 1
                  ? '从这里可以重新开始改'
                  : '拖回去看以前的样子'
                : ''}
          </span>
        </div>
        <input
          type="range"
          aria-label={raining ? '这场雨的进度' : '时间线'}
          min={0}
          max={raining ? 1 : Math.max(1, steps - 1)}
          step={raining ? 0.001 : 1}
          value={raining ? rainProgress : step}
          disabled={raining || steps < 2}
          onChange={event => onStepChange(Number(event.target.value))}
          className={`${SLIDER} mt-0.5 block`}
        />
      </div>
    </div>
  );
};

export const InfoPanel: React.FC<{ state: IslandState }> = ({ state }) => {
  const rows = [
    ['陆地', `${Math.round(state.stats.landRatio * 100)}%`],
    ['最高峰', `${Math.round(state.stats.peak)} 米`],
    ...(state.drops > 0
      ? [['最大流域', `${Math.round(state.largestBasin * 100)}%`]]
      : []),
  ];
  return (
    <dl
      data-panel
      title="最大流域：最长的那条河，收集了岛上多少比例的雨水"
      className={`${PANEL} right-6 top-1/2 hidden w-44 -translate-y-1/2 grid-cols-[1fr_auto] gap-x-2 gap-y-2
                  px-4 py-3.5 text-[13px] lg:grid short:hidden`}
    >
      {rows.map(([name, value]) => (
        <React.Fragment key={name}>
          <dt className="text-slate-400">{name}</dt>
          <dd className="tabular-nums">{value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
};
