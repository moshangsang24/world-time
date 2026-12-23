import { MathUtils } from '@utils/mathUtils';

export interface OrbitView {
  /** 弧度 */
  azimuth: number;
  elevation: number;
  /** 1 为刚好看全，越小越近 */
  zoom: number;
}

export const HOME_VIEW: OrbitView = {
  azimuth: 0.62,
  elevation: 0.6,
  zoom: 1,
};

/** 接近水平时会看到底座下面，所以留一点仰角 */
const MIN_ELEVATION = 0.12;
const MAX_ELEVATION = 1.5;
const MIN_ZOOM = 0.28;
const MAX_ZOOM = 1.5;

export const clampView = (view: OrbitView): OrbitView => ({
  azimuth: view.azimuth,
  elevation: MathUtils.clamp(view.elevation, MIN_ELEVATION, MAX_ELEVATION),
  zoom: MathUtils.clamp(view.zoom, MIN_ZOOM, MAX_ZOOM),
});

/** 看全模型的距离；竖屏时只保证看全岛，底座的角可以出画 */
export const fitDistance = (aspect: number): number =>
  Math.max(25.5, 19.8 / aspect);
