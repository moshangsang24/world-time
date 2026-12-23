import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Maximize, Minimize } from 'lucide-react';
import {
  useVisualizationStore,
  type GlobeMode,
} from '@store/visualizationStore';
import { useSettingsStore } from '@store/settingsStore';
import { useTimeState } from '@hooks/useTimeState';
import { useSunPosition } from '@hooks/useSunPosition';
import { useScrollControl } from '@hooks/useScrollControl';
import { SunPositionCalculator } from '@utils/sunCalculations';
import { MoonPhaseIcon } from '@components/common/MoonPhaseIcon';
import { MoonCalculator } from '@utils/moonCalculations';
import type { CityTimeData } from '@/types/time';
import type { SunPosition } from '@/types/geography';
import { WorldMap2D, type WorldMap2DHandle } from './WorldMap2D';
import { GlobePoster } from './globe/GlobePoster';
import { useViewTransition } from './useViewTransition';
import { useImmersive } from '@hooks/useImmersive';

// three.js 和贴图只在用到 3D 时才下载
const loadGlobe = () => import('./globe/Globe3D');
const Globe3D = lazy(loadGlobe);

interface EarthVisualizationProps {
  className?: string;
}

/** 代码分包下载失败（断网、部署更新后旧文件不存在）时退回 2D */
class GlobeErrorBoundary extends React.Component<
  { onError: (reason: string) => void; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError('3D 组件加载失败');
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** 停在 2D 时趁空闲把 3D 部分下载好，切换时动画能马上开始 */
const usePreloadGlobe = (enabled: boolean) => {
  useEffect(() => {
    const { connection } = navigator as Navigator & {
      connection?: { saveData?: boolean };
    };
    if (!enabled || connection?.saveData) return;
    const timer = setTimeout(() => {
      Promise.all([import('./globe/GlobeScene'), loadGlobe()]).then(
        ([{ preloadTextures }]) =>
          preloadTextures(useSettingsStore.getState().showMoon),
        () => undefined // 真正切换时会再试，并给出提示
      );
    }, 1500);
    return () => clearTimeout(timer);
  }, [enabled]);
};

/** 稍等一会儿才出现，加载很快时不闪 */
const PendingHint: React.FC = () => {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 400);
    return () => clearTimeout(timer);
  }, []);
  return visible ? (
    <div
      role="status"
      className="px-3 py-1.5 rounded-lg bg-slate-900/80 text-white text-xs"
    >
      正在加载 3D…
    </div>
  ) : null;
};

const GLOBE_VIEWS: ReadonlyArray<{ value: GlobeMode; label: string }> = [
  { value: 'earth', label: '地面' },
  { value: 'space', label: '太空' },
];
/** 设置里打开月亮后才有 */
const MOON_VIEWS: typeof GLOBE_VIEWS = [
  { value: 'moon', label: '看月亮' },
  { value: 'from-moon', label: '从月亮看' },
];

interface ToggleProps<T extends string> {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
}

const Toggle = <T extends string>({
  label,
  value,
  options,
  onChange,
}: ToggleProps<T>) => (
  <div
    role="radiogroup"
    aria-label={label}
    className="flex p-0.5 rounded-lg border border-white/15 bg-slate-900/75 text-xs"
  >
    {options.map(option => (
      <button
        key={option.value}
        type="button"
        role="radio"
        aria-checked={value === option.value}
        onClick={() => onChange(option.value)}
        className={`px-2.5 py-1 rounded-md whitespace-nowrap transition-colors ${
          value === option.value
            ? 'bg-white/90 text-slate-900 font-medium'
            : 'text-slate-200 hover:text-white'
        }`}
      >
        {option.label}
      </button>
    ))}
  </div>
);

const describeSolarTime = (city: CityTimeData, sun: SunPosition): string => {
  const minutes = Math.round(
    SunPositionCalculator.solarMinusClock(city.currentTime, city.longitude, sun)
  );
  if (minutes === 0) return '太阳时与钟表一致';

  const hours = Math.floor(Math.abs(minutes) / 60);
  const rest = Math.abs(minutes) % 60;
  const amount = `${hours > 0 ? `${hours} 小时` : ''}${
    hours > 0 && rest > 0 ? ' ' : ''
  }${rest > 0 ? `${rest} 分钟` : ''}`;
  return `太阳时比钟表${minutes > 0 ? '快' : '慢'} ${amount}`;
};

/** 选中城市当天的月相和月出月落 */
const CityMoon: React.FC<{ city: CityTimeData }> = ({ city }) => {
  const { currentTime, latitude, longitude } = city;
  const phase = useMemo(
    () => MoonCalculator.calculatePhase(currentTime),
    [currentTime]
  );

  const day = currentTime.toISODate();
  const { rise, set } = useMemo(
    () => MoonCalculator.moonTimesFor(currentTime, latitude, longitude),
    // 同一天内不变
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [day, currentTime.zoneName, latitude, longitude]
  );
  // 月亮每天晚约 50 分钟，有的日子没有月出或没有月落
  const events = [
    { label: '月出', time: rise },
    { label: '月落', time: set },
  ]
    .filter(event => event.time !== null)
    .sort((a, b) => a.time!.toMillis() - b.time!.toMillis())
    .map(event => `${event.label} ${event.time!.toFormat('HH:mm')}`);

  return (
    <div className="flex items-start gap-1.5 mt-1.5 text-xs text-slate-200">
      <MoonPhaseIcon elongation={phase.elongation} />
      <div>
        {phase.name} {Math.round(phase.fraction * 100)}%
        {events.length > 0 && (
          <div className="text-gray-400">{events.join(' · ')}</div>
        )}
      </div>
    </div>
  );
};

export const EarthVisualization: React.FC<EarthVisualizationProps> = ({
  className = '',
}) => {
  const { cities } = useTimeState();
  const { sunPosition } = useSunPosition();
  const selectedCity = useVisualizationStore(state => state.selectedCity);
  const setSelectedCity = useVisualizationStore(state => state.setSelectedCity);
  const globeMode = useVisualizationStore(state => state.globeMode);
  const setGlobeMode = useVisualizationStore(state => state.setGlobeMode);
  const preferredView = useSettingsStore(state => state.preferredView);
  const setPreferredView = useSettingsStore(state => state.setPreferredView);

  const showMoon = useSettingsStore(state => state.showMoon);
  const mapStyle = useSettingsStore(state => state.mapStyle);
  const setMapStyle = useSettingsStore(state => state.setMapStyle);

  // 3D 出错时本次退回 2D，不改用户保存的选择
  const [globeError, setGlobeError] = useState<string | null>(null);
  const view = globeError ? '2d' : preferredView;

  const mapRef = useRef<WorldMap2DHandle>(null);
  const transition = useViewTransition(view, globeError !== null);
  usePreloadGlobe(view === '2d');

  // 打开网页直接是 3D 时，先用占位地球顶着
  const [poster, setPoster] = useState<'shown' | 'leaving' | 'gone'>(
    view === '3d' ? 'shown' : 'gone'
  );
  const removePoster = useCallback(() => setPoster('gone'), []);
  const { handleShown } = transition;
  const handleGlobeShown = useCallback(() => {
    handleShown();
    setPoster(current => (current === 'shown' ? 'leaving' : current));
  }, [handleShown]);

  const { immersive, toggleImmersive } = useImmersive();
  const idle = useVisualizationStore(state => state.idle);
  const fade = `transition-opacity duration-300 ${
    idle ? 'opacity-0 pointer-events-none' : ''
  }`;

  // 鼠标在地图上滚动时调整时间；侧栏等其他区域保持原生滚动
  const containerRef = useRef<HTMLDivElement>(null);
  useScrollControl({ targetRef: containerRef });

  const handleViewChange = useCallback(
    (next: '3d' | '2d') => {
      setGlobeError(null);
      setPreferredView(next);
      // 地图只能由地球摊平，先离开"看月亮"
      if (next === '2d' && globeMode === 'moon') setGlobeMode('earth');
    },
    [setPreferredView, globeMode, setGlobeMode]
  );

  const captureMap = useCallback(() => mapRef.current?.capture() ?? null, []);

  // 3D 出错退回 2D 时也要离开"看月亮"，否则时间条仍是按月的；
  // 关掉月亮时两个月球视角都要离开
  useEffect(() => {
    const lunar = globeMode === 'moon' || globeMode === 'from-moon';
    if ((view === '2d' && globeMode === 'moon') || (!showMoon && lunar)) {
      setGlobeMode('earth');
    }
  }, [view, globeMode, setGlobeMode, showMoon]);

  const city = cities.find(item => item.id === selectedCity);

  return (
    <div
      ref={containerRef}
      // 底色与 2D 地图的留边一致，变形动画会透出它
      className={`relative w-full h-full ${
        mapStyle === 'satellite'
          ? 'bg-[#02040b]'
          : 'bg-slate-200 dark:bg-slate-950'
      } ${className}`}
    >
      {/* 切换时两者短暂并存：2D 地图提供画面，地球从它的位置卷起来 */}
      {transition.mapMounted && (
        <div
          className={`absolute inset-0 ${
            transition.globeVisible ? 'invisible' : ''
          }`}
        >
          <WorldMap2D
            ref={mapRef}
            cities={cities}
            selectedCity={selectedCity}
            onCityClick={setSelectedCity}
          />
        </div>
      )}
      {transition.globeMounted && (
        <GlobeErrorBoundary onError={setGlobeError}>
          <Suspense fallback={null}>
            <Globe3D
              cities={cities}
              selectedCity={selectedCity}
              onCityClick={setSelectedCity}
              onError={setGlobeError}
              shape={view === '3d' ? 'globe' : 'map'}
              startFlat={transition.startFlat}
              captureMap={captureMap}
              onShown={handleGlobeShown}
              onMorphEnd={transition.handleMorphEnd}
            />
          </Suspense>
        </GlobeErrorBoundary>
      )}
      {poster !== 'gone' && !globeError && (
        <GlobePoster leaving={poster === 'leaving'} onGone={removePoster} />
      )}

      <button
        type="button"
        onClick={toggleImmersive}
        aria-label={immersive ? '退出全屏' : '全屏'}
        title={immersive ? '退出全屏（F 或 Esc）' : '全屏（F）'}
        className={`absolute top-3 right-3 z-10 p-2 rounded-lg border border-white/15
                    bg-slate-900/75 text-slate-200 hover:text-white ${fade}`}
      >
        {immersive ? (
          <Minimize className="w-4 h-4" />
        ) : (
          <Maximize className="w-4 h-4" />
        )}
      </button>

      {/* 视图切换 */}
      <div
        className={`absolute top-3 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-2 ${fade}`}
      >
        {/* 2D/3D 始终居中，视角切换挂在旁边（窄屏在下一行），出现时不挤动它 */}
        <div className="relative flex flex-col items-center gap-2">
          <Toggle
            label="地图视图"
            value={view}
            onChange={handleViewChange}
            options={[
              { value: '3d', label: '3D' },
              { value: '2d', label: '2D' },
            ]}
          />
          <div
            className="lg:absolute lg:left-full lg:top-0 lg:ml-2
                       short:absolute short:left-full short:top-0 short:ml-2"
          >
            {view === '3d' ? (
              <Toggle
                label="3D 视角"
                value={globeMode}
                onChange={setGlobeMode}
                options={showMoon ? [...GLOBE_VIEWS, ...MOON_VIEWS] : GLOBE_VIEWS}
              />
            ) : (
              <Toggle
                label="地图样式"
                value={mapStyle}
                onChange={setMapStyle}
                options={[
                  { value: 'satellite', label: '卫星图' },
                  { value: 'simple', label: '简洁' },
                ]}
              />
            )}
          </div>
        </div>
        {(transition.pending || (poster === 'shown' && !globeError)) && (
          <PendingHint />
        )}
        {globeError && (
          <div
            role="status"
            className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 text-xs shadow"
          >
            {globeError}，已切换到 2D 地图。
            <button
              type="button"
              className="ml-1 underline"
              onClick={() => setGlobeError(null)}
            >
              重试 3D
            </button>
          </div>
        )}
      </div>

      {/* 选中城市信息面板 */}
      {city && (
        <div
          className={`absolute left-3 bg-slate-900/75 text-white
                      rounded-lg p-3 pointer-events-none z-10 max-w-xs ${
                        immersive
                          ? 'top-24 md:top-3'
                          : 'bottom-3 md:bottom-auto md:top-3 short:left-16'
                      } ${fade}`}
        >
          <h3 className="font-bold text-sm">{city.name}</h3>
          <p className="hidden md:block text-xs text-gray-300">
            {city.country}
          </p>
          <p className="text-sm mt-1 font-mono">{city.timeString}</p>
          <p className="hidden md:block text-xs text-gray-400">
            {city.localDate}
          </p>
          <p className="text-xs text-gray-400">
            {city.isDaytime ? '☀️ 白天' : '🌙 夜晚'}
          </p>
          <p className="text-xs text-amber-200/90 mt-1">
            {describeSolarTime(city, sunPosition)}
          </p>
          {showMoon && <CityMoon city={city} />}
          <p className="hidden md:block text-xs text-gray-400 mt-1">
            {city.latitude.toFixed(2)}°, {city.longitude.toFixed(2)}°
          </p>
        </div>
      )}
    </div>
  );
};
