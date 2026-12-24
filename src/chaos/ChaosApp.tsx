import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Clock, CloudRain, HelpCircle, Mountain, X } from 'lucide-react';
import { ChaosLab } from './ChaosLab';
import type { LabTab } from './layout';
import {
  BodyPanel,
  Dock,
  LorenzPanel,
  MagnetPanel,
  PANEL,
  PendulumPanel,
  TabBar,
} from './panels';
import { useLabGestures } from './useLabGestures';
import { siteUrl } from '@utils/siteUrl';

const TAB_NAMES: readonly LabTab[] = [
  'pendulum',
  'bodies',
  'magnets',
  'lorenz',
];

/** 网址里的 #bodies 等，刷新或分享后还在同一个实验 */
const tabFromHash = (): LabTab =>
  TAB_NAMES.find(name => `#${name}` === window.location.hash) ?? 'pendulum';

const HINTS: Record<LabTab, string> = {
  pendulum: '拖动摆锤可以自己摆姿势，松手就开始',
  bodies: '拖动一颗星，松手就推它一下',
  magnets: '点任意位置放手，磁铁也能拖',
  lorenz: '拖动可以转着看',
};

const About: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div
    data-panel
    className="absolute inset-0 z-50 grid place-items-center bg-black/50 p-4"
    onClick={onClose}
  >
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-title"
      onClick={event => event.stopPropagation()}
      className={`${PANEL} max-h-full w-full max-w-md overflow-y-auto bg-[#0f1a2d] p-5 text-sm leading-6`}
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 id="about-title" className="text-lg font-semibold">
          什么是混沌
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭"
          className="rounded p-1 text-slate-400 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <p>
        这里没有任何随机：同样的起点，一定得到同样的结果。但起点只要差一丝，差别就会每隔一小段时间翻一倍，很快大到面目全非。
      </p>
      <p className="mt-3">
        底部的曲线画的就是这件事，竖着每升一格是 10 倍。把起点量得再准 100
        倍，也只是把“看得出差别”往后推几秒。天气预报报不了太远，原因也在这里。
      </p>
      <p className="mt-3 text-slate-400">
        电脑的计算误差同样会被放大，所以时间一长，画面上的轨迹不等于真实世界里那根摆会走的路。规律是真的，具体的路线别当真。
      </p>
    </div>
  </div>
);

const Laboratory: React.FC<{ lab: ChaosLab; root: HTMLElement }> = ({
  lab,
  root,
}) => {
  const state = useSyncExternalStore(lab.subscribe, lab.getState);
  const [aboutOpen, setAboutOpen] = useState(false);
  useLabGestures(root, lab);

  const { tab } = state;
  const changeTab = (next: LabTab) => {
    lab.setTab(next);
    window.history.replaceState(null, '', `#${next}`);
  };

  useEffect(() => {
    const handleHash = () => lab.setTab(tabFromHash());
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, [lab]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAboutOpen(false);
      // 焦点在按钮上时空格是点按钮
      const onControl = (event.target as Element).closest('button, a, input');
      if (event.key === ' ' && !onControl) {
        event.preventDefault();
        lab.toggleRunning();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [lab]);

  const headerButton = `flex h-9 items-center gap-1.5 rounded-[10px] border border-white/15 bg-[#0b1424]/90 px-2.5
                        text-[13px] text-slate-200 transition-colors hover:bg-slate-700/80 hover:text-white lg:px-3 short:h-8`;
  const early = state.seconds < 6;

  return (
    <>
      <header className="pointer-events-none absolute inset-x-4 top-2 z-20 flex items-start justify-between md:inset-x-6 md:top-5 short:top-1.5">
        <div>
          <h1 className="text-lg font-semibold leading-9 md:text-xl md:leading-6 short:text-base short:leading-8">
            混沌实验室
          </h1>
          <p className="hidden text-xs text-slate-400 lg:block short:hidden">
            差一点点，最后差很多
          </p>
        </div>
        <nav data-panel className="pointer-events-auto flex gap-1.5">
          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            aria-label="什么是混沌"
            title="什么是混沌"
            className={headerButton}
          >
            <HelpCircle className="h-4 w-4" />
          </button>
          <a
            href={siteUrl('chaos', 'island')}
            aria-label="造岛"
            title="造岛"
            className={headerButton}
          >
            <Mountain className="h-4 w-4" />
            <span className="hidden lg:inline">造岛</span>
          </a>
          <a
            href={siteUrl('chaos', 'window')}
            aria-label="窗外"
            title="窗外"
            className={headerButton}
          >
            <CloudRain className="h-4 w-4" />
            <span className="hidden lg:inline">窗外</span>
          </a>
          <a
            href={siteUrl('chaos', 'main')}
            aria-label="世界时间"
            title="世界时间"
            className={headerButton}
          >
            <Clock className="h-4 w-4" />
            <span className="hidden lg:inline">世界时间</span>
          </a>
        </nav>
      </header>

      <TabBar tab={tab} onChange={changeTab} />

      {tab === 'pendulum' && <PendulumPanel lab={lab} state={state} />}
      {tab === 'bodies' && <BodyPanel lab={lab} state={state} />}
      {tab === 'magnets' && <MagnetPanel lab={lab} state={state} />}
      {tab === 'lorenz' && <LorenzPanel lab={lab} state={state} />}

      <div className="pointer-events-none absolute bottom-[274px] left-4 z-10 md:bottom-[184px] md:left-6 short:bottom-[66px] short:left-4">
        <div className="text-2xl font-light tabular-nums md:text-4xl short:text-xl">
          {state.seconds.toFixed(1)}
          <span className="ml-1 text-base text-slate-400">秒</span>
        </div>
        <p
          className={`text-[13px] text-slate-400 transition-opacity duration-700 short:hidden ${
            early ? '' : 'opacity-0'
          }`}
        >
          {HINTS[tab]}
        </p>
      </div>

      <Dock lab={lab} state={state} />
      {aboutOpen && <About onClose={() => setAboutOpen(false)} />}
    </>
  );
};

export const ChaosApp: React.FC = () => {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [lab, setLab] = useState<ChaosLab | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!root) return;
    let created: ChaosLab;
    try {
      created = new ChaosLab(root, tabFromHash(), setError);
    } catch {
      setError('这个浏览器不支持 WebGL2，画不了实验');
      return;
    }
    const updateSize = () =>
      created.resize(root.clientWidth, root.clientHeight);
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(root);
    setLab(created);
    return () => {
      observer.disconnect();
      created.dispose();
      setLab(null);
    };
  }, [root]);

  return (
    <div
      ref={setRoot}
      className="relative h-full w-full touch-none select-none overflow-hidden text-slate-100
                 bg-[radial-gradient(circle_at_42%_42%,#152238,#0a1120_55%,#05080f)]"
    >
      {lab && root && <Laboratory lab={lab} root={root} />}
      {error && (
        <div
          role="alert"
          className="absolute left-1/2 top-1/3 z-50 w-72 -translate-x-1/2 rounded-xl bg-amber-100 p-4 text-sm text-amber-900"
        >
          {error}。
          <a href={siteUrl('chaos', 'main')} className="underline">
            回到世界时间
          </a>
        </div>
      )}
    </div>
  );
};
