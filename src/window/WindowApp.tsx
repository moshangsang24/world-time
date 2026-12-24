import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  Clock,
  Maximize,
  Mountain,
  Orbit,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { siteUrl } from '@utils/siteUrl';
import { Controls } from './Controls';
import { WindowScene } from './WindowScene';
import { layoutRoom, paintRoom, type RoomLayout } from './scene/room';
import { useWiping } from './useWiping';

const IDLE_DELAY = 6000;

/** 几秒不动就淡出操作条，只剩窗户 */
const useIdle = (): boolean => {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = 0;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        // 正用键盘停在某个控件上时不要藏起来
        if (document.activeElement?.matches('input:focus-visible')) wake();
        else setIdle(true);
      }, IDLE_DELAY);
    };
    wake();
    const events = ['pointermove', 'pointerdown', 'keydown'] as const;
    events.forEach(name => window.addEventListener(name, wake));
    return () => {
      clearTimeout(timer);
      events.forEach(name => window.removeEventListener(name, wake));
    };
  }, []);
  return idle;
};

const LINKS = [
  { site: 'main', label: '世界时间', icon: Clock },
  { site: 'island', label: '造岛', icon: Mountain },
  { site: 'chaos', label: '混沌', icon: Orbit },
] as const;

const BUTTON = `grid h-9 w-9 place-items-center rounded-[10px] border border-white/15 bg-[#120f16]/60
                text-[#efe3d8] transition-colors hover:bg-[#3a2a26] hover:text-white short:h-8 short:w-8`;

const Interface: React.FC<{
  scene: WindowScene;
  layout: RoomLayout;
  hint: boolean;
}> = ({ scene, layout, hint }) => {
  const state = useSyncExternalStore(scene.subscribe, scene.getState);
  const idle = useIdle();
  const fade = `transition-opacity duration-700 ${
    idle ? 'pointer-events-none opacity-0' : ''
  }`;
  const canFullscreen = Boolean(document.documentElement.requestFullscreen);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => {});
  };

  return (
    <>
      <h1 className="sr-only">窗外</h1>
      <nav
        className={`absolute z-20 flex gap-1.5 ${fade}`}
        style={{ right: layout.left + 12, top: layout.top + 12 }}
      >
        <button
          type="button"
          onClick={() => scene.setSound(!state.sound)}
          aria-pressed={state.sound}
          aria-label="声音"
          title={state.sound ? '关掉声音' : '打开声音'}
          className={BUTTON}
        >
          {state.sound ? (
            <Volume2 className="h-4 w-4" />
          ) : (
            <VolumeX className="h-4 w-4" />
          )}
        </button>
        {canFullscreen && (
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="全屏"
            title="全屏"
            className={BUTTON}
          >
            <Maximize className="h-4 w-4" />
          </button>
        )}
        {LINKS.map(({ site, label, icon: Icon }) => (
          <a
            key={site}
            href={siteUrl('window', site)}
            aria-label={label}
            title={label}
            className={BUTTON}
          >
            <Icon className="h-4 w-4" />
          </a>
        ))}
      </nav>

      <p
        className={`pointer-events-none absolute inset-x-0 z-20 text-center text-sm text-white/80 transition-opacity duration-1000
                    [text-shadow:0_1px_8px_rgba(0,0,0,.7)] ${hint ? '' : 'opacity-0'}`}
        style={{ top: layout.top + layout.height * 0.86 }}
      >
        手指可以在玻璃上写字
      </p>

      <div
        className={`absolute inset-x-3 bottom-0 z-20 flex items-end justify-center lg:items-center short:items-center ${fade}`}
        style={{ height: layout.sill, paddingBottom: layout.sill > 150 ? 14 : 0 }}
      >
        <Controls scene={scene} state={state} />
      </div>
    </>
  );
};

export const WindowApp: React.FC = () => {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [glass, setGlass] = useState<HTMLDivElement | null>(null);
  const roomRef = useRef<HTMLCanvasElement>(null);
  const [layout, setLayout] = useState<RoomLayout>(() =>
    layoutRoom(window.innerWidth, window.innerHeight)
  );
  const [scene, setScene] = useState<WindowScene | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [daylight, setDaylight] = useState(0);
  const [hint, setHint] = useState(false);

  useEffect(() => {
    if (!root) return;
    const update = () => {
      const [width, height] = [root.clientWidth, root.clientHeight];
      if (width < 2 || height < 2) return;
      const next = layoutRoom(width, height);
      setLayout(next);
      if (roomRef.current) {
        const ratio = Math.min(devicePixelRatio || 1, 2);
        paintRoom(roomRef.current, width, height, ratio, next);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(root);
    return () => observer.disconnect();
  }, [root]);

  useEffect(() => {
    if (!glass) return;
    let created: WindowScene;
    try {
      created = new WindowScene(glass, {
        onReady: () => setReady(true),
        onError: setError,
        onDaylight: value => setDaylight(Math.round(value * 20) / 20),
      });
    } catch {
      setError('这个浏览器不支持 WebGL2，画不了窗外');
      return;
    }
    setScene(created);
    return () => {
      created.dispose();
      setScene(null);
      setReady(false);
    };
  }, [glass]);

  useEffect(
    () => scene?.resize(layout.width, layout.height),
    [scene, layout.width, layout.height]
  );

  // 开头提示一次，擦过就不再出现
  useEffect(() => {
    if (!ready) return;
    const show = setTimeout(() => setHint(true), 1500);
    const hide = setTimeout(() => setHint(false), 9000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [ready]);
  const handleWipe = useCallback(() => setHint(false), []);
  useWiping(glass, scene, handleWipe);

  const { cup } = layout;
  return (
    <div
      ref={setRoot}
      className="relative h-full w-full select-none overflow-hidden bg-[#1c1418] text-[#efe3d8]"
    >
      <div
        ref={setGlass}
        className={`absolute touch-none cursor-crosshair overflow-hidden bg-[#14162a] transition-opacity duration-1000 ${
          ready ? '' : 'opacity-0'
        }`}
        style={{
          left: layout.left,
          top: layout.top,
          width: layout.width,
          height: layout.height,
        }}
      />
      <canvas
        ref={roomRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full"
        style={{ filter: `brightness(${(1 + 0.38 * daylight).toFixed(2)})` }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute"
        style={{
          left: cup.x,
          top: cup.y,
          transform: `scale(${cup.scale})`,
        }}
      >
        {[0, 1, 2].map(index => (
          <span
            key={index}
            className="window-steam"
            style={{ left: -26 + index * 17, animationDelay: `${index * -2.3}s` }}
          />
        ))}
      </div>

      {scene && !error && (
        <Interface scene={scene} layout={layout} hint={hint} />
      )}
      {error && (
        <div
          role="alert"
          className="absolute left-1/2 top-1/3 z-50 w-72 -translate-x-1/2 rounded-xl bg-amber-100 p-4 text-sm text-amber-900"
        >
          {error}。
          <a href={siteUrl('window', 'main')} className="underline">
            回到世界时间
          </a>
        </div>
      )}
    </div>
  );
};
