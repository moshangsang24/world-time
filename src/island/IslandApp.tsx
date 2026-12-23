import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { IslandController } from './IslandController';
import { ActionBar, InfoPanel, RainPanel, ToolPanel } from './panels';
import { useIslandGestures } from './useIslandGestures';

// 构建时用 --base=./ 的话，从 /island/ 回去要往上一级
const HOME_URL = window.location.hostname === 'island.efunrose.com'
  ? 'https://efunrose.com/'
  : import.meta.env.BASE_URL === './' ? '../' : import.meta.env.BASE_URL;

/** 底部面板占掉的高度，画面据此上移 */
const bottomInset = (width: number, height: number): number => {
  if (height <= 500) return 50;
  return width < 768 ? 170 : 100;
};

const download = (blob: Blob) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'island.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

const Playground: React.FC<{
  controller: IslandController;
  root: HTMLElement;
}> = ({ controller, root }) => {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  useIslandGestures(root, controller);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'z'
      ) {
        event.preventDefault();
        controller.undo();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [controller]);

  const saveImage = async () => {
    const blob = await controller.toImage();
    if (blob) download(blob);
  };

  const empty = state.ready && state.stats.landRatio === 0;
  const hint = empty
    ? '选“隆起”，在海面上按住拖动，捏出陆地'
    : state.ready && state.untouched
      ? '点“下雨”看河谷冲出来，或者自己动手捏'
      : null;

  return (
    <>
      <header className="pointer-events-none absolute inset-x-4 top-3.5 flex items-start justify-between md:inset-x-6 md:top-5 short:top-2">
        <div>
          <h1 className="text-lg font-semibold leading-10 md:text-xl md:leading-7">
            造一座岛
          </h1>
          <p className="hidden text-xs text-slate-400 md:block short:hidden">
            捏出陆地，然后交给雨水
          </p>
        </div>
        <div className="pointer-events-auto">
          <ActionBar
            homeUrl={HOME_URL}
            onRandomize={() => controller.randomize()}
            onClear={() => controller.clear()}
            onSaveImage={saveImage}
          />
        </div>
      </header>

      {hint && (
        <p
          className="pointer-events-none absolute left-1/2 top-[68px] -translate-x-1/2 whitespace-nowrap rounded-full
                     bg-[#0c1624]/80 px-4 py-1.5 text-[13px] text-slate-200 md:top-24 short:top-12"
        >
          {hint}
        </p>
      )}

      <ToolPanel
        tool={state.tool}
        brushSize={state.brushSize}
        onToolChange={tool => controller.setTool(tool)}
        onBrushSizeChange={size => controller.setBrushSize(size)}
      />
      <InfoPanel state={state} />
      <RainPanel
        state={state}
        onToggleRain={() => controller.toggleRain()}
        onStepChange={step => controller.goTo(step)}
      />
    </>
  );
};

export const IslandApp: React.FC = () => {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [controller, setController] = useState<IslandController | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!root) return;
    let created: IslandController;
    try {
      created = new IslandController(root, setError);
    } catch {
      setError('这个浏览器不支持 WebGL，没法显示 3D 的岛');
      return;
    }
    const updateSize = () =>
      created.resize(
        root.clientWidth,
        root.clientHeight,
        bottomInset(root.clientWidth, root.clientHeight)
      );
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(root);
    setController(created);
    return () => {
      observer.disconnect();
      created.dispose();
      setController(null);
    };
  }, [root]);

  return (
    <div
      ref={setRoot}
      className="relative h-full w-full touch-none select-none overflow-hidden text-slate-100
                 bg-[radial-gradient(circle_at_50%_42%,#24405c,#0e1a2b_55%,#070d18)]"
    >
      {controller && root && <Playground controller={controller} root={root} />}
      {error && (
        <div
          role="alert"
          className="absolute left-1/2 top-1/3 w-72 -translate-x-1/2 rounded-xl bg-amber-100 p-4 text-sm text-amber-900"
        >
          {error}。
          <a href={HOME_URL} className="underline">
            回到世界时间
          </a>
        </div>
      )}
    </div>
  );
};
