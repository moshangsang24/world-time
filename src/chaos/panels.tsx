import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, Pause, Play, RotateCcw } from 'lucide-react';
import type { ChaosLab, LabState } from './ChaosLab';
import type { BodyPreset } from './core/bodies';
import { CALM_RHO, CHAOTIC_RHO } from './core/lorenz';
import { Graph } from './Graph';
import type { LabTab } from './layout';
import { TRIO, toCss } from './render/colors';

export const PANEL =
  'rounded-2xl border border-white/10 bg-[#0b1424]/90 text-slate-200';
const SLIDER = 'h-5 w-full cursor-pointer accent-sky-400';
const SIDE = `${PANEL} absolute right-6 top-[76px] z-10 hidden max-h-[calc(100vh-272px)] w-[228px] overflow-y-auto p-4 md:block short:hidden`;

const TABS: ReadonlyArray<{ value: LabTab; label: string }> = [
  { value: 'pendulum', label: '双摆' },
  { value: 'bodies', label: '三体' },
  { value: 'magnets', label: '磁铁摆' },
  { value: 'lorenz', label: '洛伦兹' },
];

export const TabBar: React.FC<{
  tab: LabTab;
  onChange: (tab: LabTab) => void;
}> = ({ tab, onChange }) => (
  <div
    data-panel
    role="radiogroup"
    aria-label="实验"
    className="absolute inset-x-3 top-[52px] z-20 flex rounded-xl border border-white/10 bg-[#0b1424]/90 p-1
               md:inset-x-auto md:left-1/2 md:top-5 md:-translate-x-1/2
               short:inset-x-auto short:left-1/2 short:top-1.5 short:-translate-x-1/2"
  >
    {TABS.map(({ value, label }) => (
      <button
        key={value}
        type="button"
        role="radio"
        aria-checked={tab === value}
        onClick={() => onChange(value)}
        className={`flex-1 whitespace-nowrap rounded-[9px] px-2 py-1.5 text-sm transition-colors md:px-4 short:px-3 short:py-1 ${
          tab === value
            ? 'bg-slate-100 font-semibold text-slate-900'
            : 'text-slate-300 hover:text-white'
        }`}
      >
        {label}
      </button>
    ))}
  </div>
);

const FRACTIONS = [
  '十分之一',
  '百分之一',
  '千分之一',
  '万分之一',
  '十万分之一',
  '百万分之一',
  '千万分之一',
  '亿分之一',
  '十亿分之一',
];

const DIFFERENCE: Record<LabTab, { title: string; unit: string }> = {
  pendulum: { title: '这些摆的起始角度，最多相差', unit: '度' },
  bodies: { title: '50 个平行世界里，黄星的位置相差', unit: '' },
  magnets: { title: '60 个摆锤的起点，最多相差', unit: '' },
  lorenz: { title: '所有粒子的起点，最多相差', unit: '' },
};

export const Dock: React.FC<{ lab: ChaosLab; state: LabState }> = ({
  lab,
  state,
}) => {
  const { tab, running, precision, seconds } = state;
  const { title, unit } = DIFFERENCE[tab];
  const value = `${FRACTIONS[precision - 1]}${unit}`;
  return (
    <div
      data-panel
      className={`${PANEL} absolute inset-x-3 bottom-3 z-10 flex flex-wrap items-stretch gap-x-3.5 gap-y-3 p-3.5
                  md:inset-x-6 md:bottom-5 md:flex-nowrap md:gap-6 md:px-5 md:py-4
                  short:inset-x-3 short:bottom-2 short:flex-nowrap short:items-center short:gap-4 short:p-2`}
    >
      <div className="flex w-[92px] flex-col gap-2 md:w-28 short:w-auto short:flex-row">
        <button
          type="button"
          onClick={() => lab.restart()}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-[11px] bg-sky-500 px-2 text-[15px] font-semibold
                     text-white transition-colors hover:bg-sky-400 short:h-9 short:px-4"
        >
          <RotateCcw className="h-4 w-4" />
          重来
        </button>
        <button
          type="button"
          onClick={() => lab.toggleRunning()}
          className="flex h-9 items-center justify-center gap-1.5 rounded-[11px] border border-white/15 text-[13px]
                     text-slate-200 transition-colors hover:bg-white/10 short:px-4"
        >
          {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          {running ? '暂停' : '继续'}
        </button>
      </div>
      <label className="block min-w-0 flex-1 md:w-[264px] md:flex-none">
        <span className="block truncate text-xs text-slate-400 short:hidden">
          {title}
        </span>
        <span className="block text-lg font-semibold leading-8 md:text-xl md:leading-9 short:text-sm short:leading-5">
          <span className="hidden font-normal text-slate-400 short:inline">
            相差{' '}
          </span>
          {value}
        </span>
        <input
          type="range"
          aria-label="起点相差多少"
          aria-valuetext={value}
          min={1}
          max={9}
          step={1}
          value={precision}
          onChange={event => lab.setPrecision(Number(event.target.value))}
          className={`${SLIDER} block`}
        />
        <span className="flex justify-between text-[11px] text-slate-500 short:hidden">
          <span>差很多</span>
          <span>几乎一样</span>
        </span>
      </label>
      <div className="flex w-full md:w-auto md:min-w-0 md:flex-1 short:hidden">
        <Graph curves={state.curves} seconds={seconds} speed={state.speed} />
      </div>
    </div>
  );
};

const BODY_NAMES = ['黄星', '蓝星', '红星'];
const MAGNET_NAMES = ['黄磁铁', '蓝磁铁', '红磁铁'];
const PENDING = '#56677c';

const TallyBar: React.FC<{ tally: number[] }> = ({ tally }) => (
  <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
    {tally.map((count, index) =>
      count > 0 ? (
        <i
          key={index}
          style={{
            flex: count,
            background: index < 3 ? toCss(TRIO[index]) : PENDING,
          }}
        />
      ) : null
    )}
  </div>
);

const Tally: React.FC<{ title: string; names: string[]; tally: number[] }> = ({
  title,
  names,
  tally,
}) => (
  <div>
    <div className="text-xs text-slate-400">{title}</div>
    <div className="my-2.5">
      <TallyBar tally={tally} />
    </div>
    <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-[13px]">
      {tally.map((count, index) => (
        <React.Fragment key={index}>
          <dt className="flex items-center gap-2">
            <i
              className="h-2 w-2 rounded-full"
              style={{ background: index < 3 ? toCss(TRIO[index]) : PENDING }}
            />
            {names[index]}
          </dt>
          <dd className="tabular-nums">{count}</dd>
        </React.Fragment>
      ))}
    </dl>
  </div>
);

const PRESETS: ReadonlyArray<{ value: BodyPreset; label: string }> = [
  { value: 'eight', label: '8 字舞' },
  { value: 'triangle', label: '直角三角' },
  { value: 'moon', label: '日地月' },
  { value: 'random', label: '随机' },
];

const chip = (active: boolean) =>
  `whitespace-nowrap rounded-[10px] border px-3 py-2 text-[13px] transition-colors ${
    active
      ? 'border-transparent bg-slate-100 font-semibold text-slate-900'
      : 'border-white/15 bg-[#0b1424]/80 text-slate-200 hover:bg-white/10'
  }`;

/** 手机上放在切换栏下面的一排按钮；横屏时竖着放在右边 */
const ChipRow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div
    data-panel
    className="absolute inset-x-3 top-[102px] z-10 flex gap-1.5 overflow-x-auto md:hidden
               short:inset-x-auto short:right-3 short:top-12 short:flex short:w-36 short:flex-col"
  >
    {children}
  </div>
);

// 质量按对数调：0.005 到 5
const toSlider = (mass: number) => Math.log10(mass / 0.005) / 3;
const fromSlider = (position: number) => 0.005 * 10 ** (position * 3);

export const BodyPanel: React.FC<{ lab: ChaosLab; state: LabState }> = ({
  lab,
  state,
}) => {
  const buttons = (
    <>
      {PRESETS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          aria-pressed={state.preset === value}
          onClick={() => lab.loadBodies(value)}
          className={chip(state.preset === value)}
        >
          {label}
        </button>
      ))}
    </>
  );
  const nudge = (
    <button
      type="button"
      onClick={() => lab.nudge()}
      className="whitespace-nowrap rounded-[10px] border border-sky-400/60 bg-sky-500/15 px-3 py-2 text-[13px]
                 text-sky-200 transition-colors hover:bg-sky-500/30"
    >
      推一下
    </button>
  );
  return (
    <>
      <ChipRow>
        {buttons}
        {nudge}
      </ChipRow>
      <div data-panel className={SIDE}>
        <div className="text-xs text-slate-400">从哪里开始</div>
        <div className="mt-2 grid grid-cols-2 gap-1.5">{buttons}</div>
        <div className="mt-1.5 grid">{nudge}</div>
        <div className="mt-4 text-xs text-slate-400">三颗星的质量</div>
        {state.masses.map((mass, index) => (
          <label
            key={index}
            className="mt-1.5 flex items-center gap-2 text-[13px]"
          >
            <span className="w-8 shrink-0">{BODY_NAMES[index]}</span>
            <input
              type="range"
              aria-label={`${BODY_NAMES[index]}的质量`}
              aria-valuetext={mass.toPrecision(2)}
              min={0}
              max={1}
              step={0.01}
              value={toSlider(mass)}
              onChange={event =>
                lab.setMass(index, fromSlider(Number(event.target.value)))
              }
              style={{ accentColor: toCss(TRIO[index]) }}
              className="h-5 min-w-0 flex-1 cursor-pointer"
            />
            <span className="w-9 shrink-0 text-right tabular-nums text-slate-400">
              {Number(mass.toPrecision(2))}
            </span>
          </label>
        ))}
        <div className="mt-4">
          <Tally
            title="50 个平行世界的结局"
            names={[...BODY_NAMES.map(name => `${name}被甩出去`), '还没分出来']}
            tally={state.tally}
          />
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-4 bottom-[262px] z-10 md:hidden short:hidden">
        <TallyBar tally={state.tally} />
      </div>
    </>
  );
};

export const MagnetPanel: React.FC<{ lab: ChaosLab; state: LabState }> = ({
  lab,
  state,
}) => {
  const hostRef = useMapHost(lab);
  const reset = (
    <button
      type="button"
      onClick={() => lab.resetMagnets()}
      className={chip(false)}
    >
      磁铁归位
    </button>
  );
  return (
    <>
      {/* 位置由 ChaosLab.placeStage 决定，与摆锤的坐标重合 */}
      <div
        ref={hostRef}
        className="pointer-events-none absolute z-0 overflow-hidden rounded-2xl border border-white/10"
      >
        {state.mapUnavailable && <MapFallback />}
      </div>
      <ChipRow>{reset}</ChipRow>
      <div data-panel className={SIDE}>
        <Tally
          title="60 个摆锤停在哪里"
          names={[...MAGNET_NAMES, '还在晃']}
          tally={state.tally}
        />
        <p className="mt-4 text-xs leading-5 text-slate-400">
          底色是答案：从那里放手，最后停在同色的磁铁上，越亮停得越快。颜色搅在一起的地方，差一丝结果就不同。
        </p>
        <div className="mt-3 grid">{reset}</div>
      </div>
      <div className="pointer-events-none absolute inset-x-4 bottom-[262px] z-10 md:hidden short:hidden">
        <TallyBar tally={state.tally} />
      </div>
    </>
  );
};

export const LorenzPanel: React.FC<{ lab: ChaosLab; state: LabState }> = ({
  lab,
  state,
}) => {
  const buttons = [
    { rho: CHAOTIC_RHO, label: '混沌' },
    { rho: CALM_RHO, label: '平静' },
  ].map(({ rho, label }) => (
    <button
      key={rho}
      type="button"
      aria-pressed={state.rho === rho}
      onClick={() => lab.setRho(rho)}
      className={chip(state.rho === rho)}
    >
      {label}
    </button>
  ));
  return (
    <>
      <ChipRow>{buttons}</ChipRow>
      <div data-panel className={SIDE}>
        <div className="text-xs text-slate-400">加热的强度</div>
        <div className="mt-2 grid grid-cols-2 gap-1.5">{buttons}</div>
        <p className="mt-4 text-xs leading-5 text-slate-400">
          {state.rho === CHAOTIC_RHO
            ? '1963 年，气象学家洛伦兹用三个方程模拟空气对流。单个粒子去哪儿没法预测，但所有粒子合起来，总是这对翅膀。'
            : '加热弱一些，同样的方程就不混沌了：所有粒子转着圈，停到同一个点上。'}
        </p>
      </div>
    </>
  );
};

const MapFallback: React.FC = () => (
  <div className="grid h-full place-items-center px-4 text-center text-xs text-slate-400">
    这台设备的显卡画不了混沌地图，实验照常可以玩
  </div>
);

/** 把地图画布挂进返回的 ref */
const useMapHost = (lab: ChaosLab) => {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    lab.attachMap(hostRef.current);
    return () => lab.attachMap(null);
  }, [lab]);
  return hostRef;
};

export const PendulumPanel: React.FC<{ lab: ChaosLab; state: LabState }> = ({
  lab,
  state,
}) => {
  const hostRef = useMapHost(lab);
  const [expanded, setExpanded] = useState(false);
  const { mapView, pendulumStart, mapUnavailable } = state;
  const zoomed = mapView.half < Math.PI * 0.999;

  const locate = (event: { clientX: number; clientY: number }) => {
    const rect = hostRef.current!.getBoundingClientRect();
    return [
      (event.clientX - rect.left) / rect.width,
      (event.clientY - rect.top) / rect.height,
    ] as const;
  };

  // React 的 onWheel 是被动监听，拦不住页面滚动
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = host.getBoundingClientRect();
      lab.zoomMap(
        (event.clientX - rect.left) / rect.width,
        (event.clientY - rect.top) / rect.height,
        event.deltaY > 0 ? 1.35 : 1 / 1.35
      );
    };
    host.addEventListener('wheel', handleWheel, { passive: false });
    return () => host.removeEventListener('wheel', handleWheel);
  }, [lab, hostRef]);

  const markerX = ((pendulumStart[0] - mapView.x) / mapView.half + 1) / 2;
  const markerY = (1 - (pendulumStart[1] - mapView.y) / mapView.half) / 2;
  const inside = markerX >= 0 && markerX <= 1 && markerY >= 0 && markerY <= 1;
  const Icon = expanded ? Minimize2 : Maximize2;

  return (
    <div
      data-panel
      className={`${PANEL} absolute z-30 ${
        expanded
          ? 'bg-[#0b1424] left-1/2 top-1/2 w-[min(94vw,calc(100vh-150px),760px)] -translate-x-1/2 -translate-y-1/2 p-3.5 shadow-2xl'
          : `right-3 top-[102px] w-[132px] p-1.5 md:right-6 md:top-[76px] md:w-[min(342px,calc(100vh-340px))] md:p-3.5
             short:right-3 short:top-12 short:w-[152px] short:p-1.5`
      }`}
    >
      <div
        className={`mb-1.5 flex items-center justify-between gap-2 md:mb-2.5 ${
          expanded ? '' : 'short:mb-1'
        }`}
      >
        <h2 className="text-xs font-semibold md:text-sm">混沌地图</h2>
        <div className="flex items-center gap-1">
          {zoomed && (
            <button
              type="button"
              onClick={() => lab.resetMapView()}
              className="rounded-md px-1.5 py-0.5 text-xs text-sky-300 hover:bg-white/10"
            >
              看全图
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            aria-label={expanded ? '缩小地图' : '放大地图'}
            title={expanded ? '缩小地图' : '放大地图'}
            className="rounded-md p-1 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <Icon className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div
        ref={hostRef}
        onClick={event => {
          lab.pickOnMap(...locate(event));
          setExpanded(false);
        }}
        className="relative aspect-square w-full cursor-crosshair touch-manipulation overflow-hidden rounded-lg bg-[#090e1e]"
      >
        {mapUnavailable && <MapFallback />}
        {inside && (
          <span
            className="pointer-events-none absolute z-10 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full
                       border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,.5)]"
            style={{ left: `${markerX * 100}%`, top: `${markerY * 100}%` }}
          />
        )}
      </div>
      <div
        className={`mt-2.5 text-xs leading-5 text-slate-400 ${
          expanded ? '' : 'hidden md:block short:hidden'
        }`}
      >
        <div className="flex items-center gap-2">
          很快翻过头
          <span
            className="h-1.5 flex-1 rounded-full"
            style={{
              background:
                'linear-gradient(90deg,#fff4d6,#ffbe5c,#f05c56,#96308c,#362878,#10183a)',
            }}
          />
          很久 / 不会
        </div>
        <p className="mt-1">
          横着是上摆的角度，竖着是下摆的角度。点哪里，就从那里放手；滚轮放大。
        </p>
      </div>
    </div>
  );
};
