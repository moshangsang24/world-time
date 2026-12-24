import type { ComparePick } from '@components/time/timeline/comparePick';

export interface AppSettings {
  // 语言设置
  language: 'zh' | 'en';
  
  // 主题设置
  theme: 'light' | 'dark' | 'auto';
  
  // 时间显示设置
  timeFormat: '12h' | '24h';
  showSeconds: boolean;
  
  // 可视化设置
  preferredView: '3d' | '2d';
  animationEnabled: boolean;
  
  // 侧栏城市卡片样式
  cardStyle: 'digital' | 'analog';

  // 2D 地图样式：卫星图或简洁矢量图
  mapStyle: 'satellite' | 'simple';

  // 月亮：关闭时不下载月面贴图，相关内容和入口都不显示
  showMoon: boolean;

  // 3D 地球上的云层（固定的一张云图，不是当天的）
  showClouds: boolean;

  // 时间控制条
  showYearBand: boolean; // 展开全年昼长
  compareCities: boolean; // 每个城市一行天色带
  comparePick: ComparePick | null; // 对比哪几个城市，null 为全部
  playbackSpeed: number; // 播放速度（分钟 / 秒）
  moonPlaybackSpeed: number; // 看月亮时的播放速度（分钟 / 秒）

  // 性能设置
  renderQuality: 'low' | 'medium' | 'high';
  enableShadows: boolean;
}

export interface UserPreferences extends AppSettings {
  customCities: string[];
  lastUsedTimeOffset: number;
}

// 通用事件类型
export type EventHandler<T = void> = (event: T) => void;

// 通用状态更新函数类型
export type StateUpdater<T> = (value: T | ((prev: T) => T)) => void;

// API响应通用类型
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

// 加载状态
export interface LoadingState {
  isLoading: boolean;
  error: string | null;
  progress?: number;
}