import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Home, Minus, Moon, Plus } from 'lucide-react';
import { MoonPhaseIcon } from '@components/common/MoonPhaseIcon';
import { useMoon } from '@hooks/useMoon';
import { useSunPosition } from '@hooks/useSunPosition';
import { useSettingsStore } from '@store/settingsStore';
import { useTimeStore } from '@store/timeStore';
import { useVisualizationStore } from '@store/visualizationStore';
import { SunPositionCalculator } from '@utils/sunCalculations';
import type { CityTimeData } from '@/types/time';
import { activeConfig, useAmbientStore } from '@store/ambientStore';
import { GlobeScene, type GlobeMarker } from './GlobeScene';
import { HOUR_RING_INNER } from './sceneObjects';
import { cloudDriftAt } from './astronomy';
import { homeView } from './framing';
import { MoonInfo } from './MoonInfo';
import { useGlobeGestures } from './useGlobeGestures';

// 全屏静止后才用得到
const AmbientStage = lazy(() =>
  import('@components/ambient/AmbientStage').then(module => ({
    default: module.AmbientStage,
  }))
);

interface Globe3DProps {
  cities: CityTimeData[];
  selectedCity: string | null;
  onCityClick: (cityId: string | null) => void;
  /** WebGL 不可用、贴图加载失败或显卡上下文丢失 */
  onError: (reason: string) => void;
  /** 目标形状：globe 显示地球，map 摊平成 2D 地图后由调用方接手 */
  shape: 'globe' | 'map';
  /** 从 2D 地图卷过来，而不是直接显示地球 */
  startFlat: boolean;
  /** 取 2D 地图当前画面；还没画好时返回 null */
  captureMap: () => HTMLCanvasElement | null;
  /** 第一帧已经画出，可以隐藏 2D 地图 */
  onShown: () => void;
  onMorphEnd: (shape: 'map' | 'globe') => void;
}

/** 控件淡出后再等一会儿才开始放锁屏动画（毫秒） */
const AMBIENT_DELAY = 4000;

const formatHours = (hours: number): string => {
  const minutes = Math.floor(hours * 60) % 1440;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
};

export const Globe3D: React.FC<Globe3DProps> = ({
  cities,
  selectedCity,
  onCityClick,
  onError,
  shape,
  startFlat,
  captureMap,
  onShown,
  onMorphEnd,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<GlobeScene | null>(null);
  const [ready, setReady] = useState(false);
  // 变形结束、停在地球形状时才能操作，也才显示城市标签
  const [settled, setSettled] = useState(!startFlat);

  const { sunPosition } = useSunPosition();
  const { moonPosition, moonPhase } = useMoon();
  const baseCityId = useTimeStore(state => state.baseZone.cityId);
  const baseOffset = useTimeStore(state => state.baseTime.offset);
  const mode = useVisualizationStore(state => state.globeMode);
  const showMoon = useSettingsStore(state => state.showMoon);
  const showClouds = useSettingsStore(state => state.showClouds);
  const cloudDrift = useTimeStore(state =>
    cloudDriftAt(state.baseTime.toMillis())
  );
  // 两个月球视角：不显示地球上的时刻环和相关标记
  const lunar = mode === 'moon' || mode === 'from-moon';
  const immersive = useVisualizationStore(state => state.immersive);
  const idle = useVisualizationStore(state => state.idle);
  const lockRequested = useVisualizationStore(state => state.lockRequested);
  const setAmbient = useVisualizationStore(state => state.setAmbient);
  const isRealTime = useTimeStore(state => state.isRealTime);
  const ambientEnabled = useAmbientStore(state => state.enabled);
  const ambientStyle = useAmbientStore(state => state.style);
  const customAmbient = useAmbientStore(state => state.custom);
  const ambientConfig = useMemo(
    () => activeConfig({ style: ambientStyle, custom: customAmbient }),
    [ambientStyle, customAmbient]
  );

  // 用户把时间拨到别处或在播放时不放：那时他在看时间，锁屏的钟也会是错的
  const canPlayAmbient =
    immersive &&
    idle &&
    ready &&
    settled &&
    shape === 'globe' &&
    isRealTime &&
    (ambientEnabled || lockRequested);
  const [ambientActive, setAmbientActive] = useState(false);
  // 停止后还要淡出一下，之后才卸载
  const [ambientMounted, setAmbientMounted] = useState(false);
  useEffect(() => {
    if (!canPlayAmbient) {
      setAmbientActive(false);
      return;
    }
    const timer = setTimeout(
      () => {
        setAmbientMounted(true);
        setAmbientActive(true);
      },
      lockRequested ? 0 : AMBIENT_DELAY
    );
    return () => clearTimeout(timer);
  }, [canPlayAmbient, lockRequested]);
  useEffect(() => {
    setAmbient(ambientActive);
    return () => setAmbient(false);
  }, [ambientActive, setAmbient]);
  const handleAmbientStopped = useCallback(() => setAmbientMounted(false), []);

  const baseCity = cities.find(city => city.id === baseCityId) ?? null;
  const baseLatitude = baseCity?.latitude ?? null;
  const baseLongitude = baseCity?.longitude ?? null;

  const { azimuth: homeAzimuth, elevation: homeElevation } = homeView(
    baseCity,
    baseOffset
  );
  const home = useMemo(
    () => ({ azimuth: homeAzimuth, elevation: homeElevation }),
    [homeAzimuth, homeElevation]
  );

  // 场景只创建一次，初始值从 ref 取；之后的变化由下面各个 effect 推进去
  const initialRef = useRef({
    sun: sunPosition,
    moon: moonPosition,
    mode,
    home,
    showMoon,
    showClouds,
    cloudDrift,
  });
  const latest = useRef({ onError, onShown, onMorphEnd, captureMap, shape });
  latest.current = { onError, onShown, onMorphEnd, captureMap, shape };
  const startFlatRef = useRef(startFlat);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    let scene: GlobeScene;
    try {
      scene = new GlobeScene(host, initialRef.current, {
        onReady: () => {
          const map = startFlatRef.current ? latest.current.captureMap() : null;
          if (map) {
            scene.startFlat(map);
            scene.morphTo('globe');
          } else {
            setSettled(true);
          }
          setReady(true);
          latest.current.onShown();
        },
        onError: reason => latest.current.onError(reason),
        onMorphEnd: result => {
          setSettled(result === 'globe');
          latest.current.onMorphEnd(result);
        },
      });
    } catch {
      latest.current.onError('浏览器不支持 WebGL');
      return;
    }
    sceneRef.current = scene;

    const updateSize = () => scene.resize(host.clientWidth, host.clientHeight);
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(host);

    return () => {
      observer.disconnect();
      sceneRef.current = null;
      scene.dispose();
      setReady(false);
    };
  }, []);

  useEffect(
    () => sceneRef.current?.setSky(sunPosition, moonPosition, cloudDrift),
    [sunPosition, moonPosition, cloudDrift]
  );
  useEffect(() => sceneRef.current?.setMoonEnabled(showMoon), [showMoon]);
  useEffect(
    () => sceneRef.current?.setCloudsEnabled(showClouds),
    [showClouds]
  );
  useEffect(() => sceneRef.current?.setMode(mode), [mode]);

  // 目标形状变化：等 2D 地图画好再开始摊平；途中反悔就从当前形状往回走
  useEffect(() => {
    if (!ready) return;
    if (shape === 'globe') {
      sceneRef.current?.morphTo('globe');
      return;
    }

    setSettled(false);
    let handle = 0;
    const start = () => {
      const map = latest.current.captureMap();
      if (map) sceneRef.current?.morphTo('map', map);
      else handle = requestAnimationFrame(start);
    };
    start();
    return () => cancelAnimationFrame(handle);
  }, [shape, ready]);

  // 基准城市变化时转过去；首次挂载时已经在那里
  const homeRef = useRef(home);
  useEffect(() => {
    sceneRef.current?.setHome(
      home,
      baseLatitude !== null && baseLongitude !== null
        ? { latitude: baseLatitude, longitude: baseLongitude }
        : null
    );
    if (homeRef.current !== home) {
      homeRef.current = home;
      sceneRef.current?.flyHome();
    }
  }, [home, baseLatitude, baseLongitude]);

  // 选中城市（无论从地球还是侧栏）后转过去
  const selected = cities.find(city => city.id === selectedCity);
  const selectedLatitude = selected?.latitude;
  const selectedLongitude = selected?.longitude;
  useEffect(() => {
    if (selectedLatitude === undefined || selectedLongitude === undefined) {
      return;
    }
    sceneRef.current?.flyTo(selectedLatitude, selectedLongitude);
  }, [selectedCity, selectedLatitude, selectedLongitude]);

  // 每次城市数据更新后把标记元素交给场景定位
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;

    const markers: GlobeMarker[] = [];
    const add = (marker: Omit<GlobeMarker, 'element' | 'chip'>) => {
      const element = layer.querySelector<HTMLElement>(
        `[data-marker="${CSS.escape(marker.id)}"]`
      );
      if (!element) return;
      markers.push({
        ...marker,
        element,
        chip: element.querySelector<HTMLElement>('[data-chip]'),
      });
    };

    add({ id: 'sun', anchor: 'sun', priority: 0 });
    add({ id: 'moon', anchor: 'moon', priority: 1.6 });
    for (const city of cities) {
      const isBase = city.id === baseCityId;
      const isSelected = city.id === selectedCity;
      add({
        id: city.id,
        anchor: city,
        priority: isSelected ? 3 : isBase ? 2 : 1,
        required: isSelected || isBase,
      });
    }
    if (baseLongitude !== null && !lunar) {
      add({
        id: 'solar-time',
        anchor: {
          latitude: 0,
          longitude: baseLongitude,
          radius: HOUR_RING_INNER,
        },
        priority: 1.5,
      });
    }
    sceneRef.current?.setMarkers(markers);
  }, [cities, baseCityId, selectedCity, baseLongitude, lunar, moonPhase, showMoon]);

  const handleTap = useCallback(
    (cityId: string | null) => {
      const known = cityId && cityId !== 'solar-time' ? cityId : null;
      onCityClick(known === selectedCity ? null : known);
    },
    [onCityClick, selectedCity]
  );
  useGlobeGestures({
    containerRef: rootRef,
    sceneRef,
    onTap: handleTap,
    enabled: settled,
  });

  const controls = [
    { label: '放大', icon: Plus, onClick: () => sceneRef.current?.zoomBy(0.8) },
    {
      label: '缩小',
      icon: Minus,
      onClick: () => sceneRef.current?.zoomBy(1.25),
    },
    {
      label: '回到初始视角',
      icon: Home,
      onClick: () => sceneRef.current?.flyHome(),
    },
    // 月球视角下镜头就在月球上，没有可找的
    ...(lunar || !showMoon
      ? []
      : [
          {
            label: '找月亮',
            icon: Moon,
            onClick: () => sceneRef.current?.flyToMoon(),
          },
        ]),
  ];

  return (
    <div
      ref={rootRef}
      className={`absolute inset-0 overflow-hidden select-none touch-none
                 ${settled ? 'cursor-grab active:cursor-grabbing' : 'pointer-events-none'}`}
      // 变形时透出 2D 地图的底色
      style={{ backgroundColor: settled ? '#02040b' : undefined }}
    >
      <div ref={canvasHostRef} className="absolute inset-0" />

      <div
        ref={layerRef}
        className={`absolute inset-0 overflow-hidden pointer-events-none transition-opacity ${
          settled ? 'duration-500' : 'duration-150'
        } ${ready && settled ? 'opacity-100' : 'opacity-0'}`}
      >
        <div
          data-marker="sun"
          className="invisible absolute left-0 top-0"
          title="太阳直射点"
        >
          <span
            className="absolute -left-1.5 -top-1.5 w-3 h-3 rounded-full bg-yellow-200
                       ring-4 ring-yellow-300/30"
          />
        </div>

        {showMoon && (
          <div data-marker="moon" className="invisible absolute left-0 top-0">
            <span
              data-chip
              className="absolute left-0 top-0 flex items-center gap-1.5 whitespace-nowrap rounded-md
                         border border-white/15 bg-slate-900/70 px-2 py-0.5 text-xs text-slate-100"
            >
              {/* 从侧面看月球总是半明半暗，图标给出从地球看到的样子 */}
              <MoonPhaseIcon elongation={moonPhase.elongation} />
              {moonPhase.name}
              <span className="tabular-nums text-slate-300">
                {Math.round(moonPhase.fraction * 100)}%
              </span>
            </span>
          </div>
        )}

        {cities.map(city => {
          const isBase = city.id === baseCityId;
          const isSelected = city.id === selectedCity;
          return (
            <button
              key={city.id}
              type="button"
              data-marker={city.id}
              data-city-id={city.id}
              aria-pressed={isSelected}
              // 鼠标和触摸由 useGlobeGestures 处理（要区分拖动），这里只管键盘
              onClick={event => {
                if (event.detail === 0) handleTap(city.id);
              }}
              className={`invisible group absolute left-0 top-0 w-0 h-0 pointer-events-auto
                          outline-none cursor-pointer ${
                            isSelected ? 'z-20' : isBase ? 'z-10' : ''
                          }`}
            >
              <span
                className={`absolute rounded-full border border-white/90 shadow ${
                  isBase || isSelected
                    ? '-left-1.5 -top-1.5 w-3 h-3'
                    : '-left-1 -top-1 w-2 h-2'
                } ${
                  isBase
                    ? 'bg-amber-400'
                    : city.isDaytime
                      ? 'bg-amber-200'
                      : 'bg-indigo-300'
                }`}
              />
              <span
                data-chip
                className={`absolute left-0 top-0 flex items-center gap-1.5 whitespace-nowrap
                            rounded-md border px-2 py-0.5 text-xs text-white
                            group-hover:border-white/70
                            group-focus-visible:ring-2 group-focus-visible:ring-white ${
                              isSelected
                                ? 'border-white bg-slate-800/90'
                                : isBase
                                  ? 'border-amber-400/90 bg-amber-950/80'
                                  : 'border-white/15 bg-slate-900/70'
                            }`}
              >
                {city.name}
                <span className="font-semibold tabular-nums">
                  {city.currentTime.toFormat('HH:mm')}
                </span>
              </span>
            </button>
          );
        })}

        {baseLongitude !== null && !lunar && (
          <div
            data-marker="solar-time"
            className="invisible absolute left-0 top-0"
          >
            <span
              data-chip
              className="absolute left-0 top-0 whitespace-nowrap rounded px-1.5 text-[11px]
                         text-amber-200 bg-black/50 tabular-nums"
            >
              太阳时{' '}
              {formatHours(
                SunPositionCalculator.solarTimeAt(baseLongitude, sunPosition)
              )}
            </span>
          </div>
        )}
      </div>

      {showMoon && !lunar && (
        <p
          className={`hidden md:block absolute left-3 bottom-2 text-[11px] text-slate-500
                      pointer-events-none transition-opacity ${
                        settled && !immersive ? '' : 'opacity-0'
                      }`}
        >
          月亮的方向和大小按真实比例，距离已缩短
        </p>
      )}

      {mode === 'moon' && settled && !ambientMounted && <MoonInfo />}

      {ambientMounted && sceneRef.current && (
        <Suspense fallback={null}>
          <AmbientStage
            scene={sceneRef.current}
            config={ambientConfig}
            active={ambientActive}
            onStopped={handleAmbientStopped}
          />
        </Suspense>
      )}

      <div
        data-globe-control
        className={`absolute right-3 flex flex-col rounded-lg overflow-hidden
                    border border-white/15 bg-slate-900/75 transition-opacity duration-300 ${
                      immersive ? 'top-1/2 -translate-y-1/2' : 'bottom-3'
                    } ${settled && !idle ? '' : 'opacity-0 pointer-events-none'}`}
      >
        {controls.map(({ label, icon: Icon, onClick }) => (
          <button
            key={label}
            type="button"
            onClick={onClick}
            aria-label={label}
            title={label}
            className="p-2.5 text-slate-200 hover:bg-white/15 hover:text-white transition-colors"
          >
            <Icon className="w-4 h-4" />
          </button>
        ))}
      </div>
    </div>
  );
};

export default Globe3D;
