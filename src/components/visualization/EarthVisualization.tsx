import React, { Suspense, lazy, useCallback, useRef, useState } from 'react';
import { useVisualizationStore } from '@store/visualizationStore';
import { useSettingsStore } from '@store/settingsStore';
import { useTimeState } from '@hooks/useTimeState';
import { useSunPosition } from '@hooks/useSunPosition';
import { useScrollControl } from '@hooks/useScrollControl';
import { LoadingSpinner } from '@components/common/LoadingSpinner';
import { SunPositionCalculator } from '@utils/sunCalculations';
import type { CityTimeData } from '@/types/time';
import type { SunPosition } from '@/types/geography';
import { WorldMap2D } from './WorldMap2D';

// three.js 和贴图只在用到 3D 时才下载
const Globe3D = lazy(() => import('./globe/Globe3D'));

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

const LoadingFallback: React.FC = () => (
  <div className="w-full h-full flex items-center justify-center bg-slate-950">
    <LoadingSpinner size="lg" color="white" />
  </div>
);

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

export const EarthVisualization: React.FC<EarthVisualizationProps> = ({
  className = '',
}) => {
  const { cities } = useTimeState();
  const { sunPosition } = useSunPosition();
  const selectedCity = useVisualizationStore(state => state.selectedCity);
  const setSelectedCity = useVisualizationStore(
    state => state.setSelectedCity
  );
  const globeMode = useVisualizationStore(state => state.globeMode);
  const setGlobeMode = useVisualizationStore(state => state.setGlobeMode);
  const preferredView = useSettingsStore(state => state.preferredView);
  const setPreferredView = useSettingsStore(state => state.setPreferredView);

  // 3D 出错时本次退回 2D，不改用户保存的选择
  const [globeError, setGlobeError] = useState<string | null>(null);
  const view = globeError ? '2d' : preferredView;

  // 鼠标在地图上滚动时调整时间；侧栏等其他区域保持原生滚动
  const containerRef = useRef<HTMLDivElement>(null);
  useScrollControl({ targetRef: containerRef });

  const handleViewChange = useCallback(
    (next: '3d' | '2d') => {
      setGlobeError(null);
      setPreferredView(next);
    },
    [setPreferredView]
  );

  const city = cities.find(item => item.id === selectedCity);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full bg-slate-200 dark:bg-slate-950 ${className}`}
    >
      {view === '3d' ? (
        <GlobeErrorBoundary onError={setGlobeError}>
          <Suspense fallback={<LoadingFallback />}>
            <Globe3D
              cities={cities}
              selectedCity={selectedCity}
              onCityClick={setSelectedCity}
              onError={setGlobeError}
            />
          </Suspense>
        </GlobeErrorBoundary>
      ) : (
        <WorldMap2D
          cities={cities}
          selectedCity={selectedCity}
          onCityClick={setSelectedCity}
        />
      )}

      {/* 视图切换 */}
      <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-2">
        <div className="flex gap-2">
          <Toggle
            label="地图视图"
            value={view}
            onChange={handleViewChange}
            options={[
              { value: '3d', label: '3D' },
              { value: '2d', label: '2D' },
            ]}
          />
          {view === '3d' && (
            <Toggle
              label="3D 视角"
              value={globeMode}
              onChange={setGlobeMode}
              options={[
                { value: 'earth', label: '地面视角' },
                { value: 'space', label: '太空视角' },
              ]}
            />
          )}
        </div>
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
          className="absolute bottom-3 md:bottom-auto md:top-3 left-3 bg-slate-900/75 text-white
                     rounded-lg p-3 pointer-events-none z-10 max-w-xs"
        >
          <h3 className="font-bold text-sm">{city.name}</h3>
          <p className="hidden md:block text-xs text-gray-300">{city.country}</p>
          <p className="text-sm mt-1 font-mono">{city.timeString}</p>
          <p className="hidden md:block text-xs text-gray-400">{city.localDate}</p>
          <p className="text-xs text-gray-400">
            {city.isDaytime ? '☀️ 白天' : '🌙 夜晚'}
          </p>
          <p className="text-xs text-amber-200/90 mt-1">
            {describeSolarTime(city, sunPosition)}
          </p>
          <p className="hidden md:block text-xs text-gray-400 mt-1">
            {city.latitude.toFixed(2)}°, {city.longitude.toFixed(2)}°
          </p>
        </div>
      )}
    </div>
  );
};
