import { Quaternion, Vector3 } from 'three';
import { MathUtils } from '@utils/mathUtils';
import { EARTH_FRAME, viewQuaternion, type ViewAngles } from './astronomy';

// 平面地图 ↔ 地球的变形。
//
// 把平面看成"半径无穷大的球面上的一块"：曲率 k 从 0 到 1 时，
// 球半径为 1/k，地图始终与 (1, 0, 0)（经纬度 0, 0）相切，弧长不变。
// k = 1 正好是单位球，k → 0 是宽 2π、高 π 的平面，中间没有接缝或跳变。
// 着色器里的 morphPosition 与这里的 morphPoint 是同一个公式，改动时要一起改。

const RADIANS = Math.PI / 180;
/** 曲率下限，避免除零；此时已看不出弯曲 */
export const MIN_CURVATURE = 1e-4;

export const morphPoint = (
  latitude: number,
  longitude: number,
  curvature: number
): Vector3 => {
  const k = Math.max(curvature, MIN_CURVATURE);
  const phi = latitude * RADIANS * k;
  const theta = longitude * RADIANS * k;
  // 即 (cosφ·cosθ - 1) / k + 1，写成这样在 k 很小时不丢精度
  const sinHalfPhi = Math.sin(phi / 2);
  const sinHalfTheta = Math.sin(theta / 2);
  return new Vector3(
    1 -
      (2 *
        (sinHalfPhi * sinHalfPhi * Math.cos(theta) +
          sinHalfTheta * sinHalfTheta)) /
        k,
    Math.sin(phi) / k,
    (-Math.cos(phi) * Math.sin(theta)) / k
  );
};

const smoothstep = MathUtils.smoothstep.bind(MathUtils);

const easeInOut = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

const span = (progress: number, from: number, to: number): number =>
  MathUtils.clamp((progress - from) / (to - from), 0, 1);

/** 某一进度下各部分的状态。progress：0 是平面地图，1 是地球 */
export const morphStage = (progress: number) => ({
  curvature: easeInOut(span(progress, 0, 0.82)),
  /** 镜头从地图中心移向目标地点 */
  travel: easeInOut(span(progress, 0.06, 0.86)),
  /** 2D 地图配色所占比例，其余为卫星图 */
  mapMix: 1 - smoothstep(0.04, 0.5, progress),
  /** 太空背景 */
  space: smoothstep(0.1, 0.5, progress),
  /** 大气、时刻环、指针等最后出现的部分 */
  reveal: smoothstep(0.8, 1, progress),
});

/** 平面地图在屏幕上正好宽 mapWidth 像素时，镜头离平面的距离 */
export const flatHeight = (
  mapWidth: number,
  viewportHeight: number,
  fieldOfView: number
): number =>
  (Math.PI * viewportHeight) /
  mapWidth /
  Math.tan((fieldOfView / 2) * RADIANS);

interface MorphPoseOptions {
  progress: number;
  /** 变成地球后镜头正对的地点（地理经纬度） */
  target: ViewAngles;
  /** 变成地球后镜头绕视线的滚转（弧度），太空视角下不为 0 */
  roll: number;
  /** 镜头离表面的高度 */
  flatHeight: number;
  globeHeight: number;
}

/**
 * 变形过程中的镜头：始终悬在表面某一点的正上方、沿法线往下看，
 * 所以不会从侧面或背面看到没合拢的地图。
 */
export const morphPose = ({
  progress,
  target,
  roll,
  flatHeight: from,
  globeHeight: to,
}: MorphPoseOptions): { position: Vector3; orientation: Quaternion } => {
  const { curvature, travel } = morphStage(progress);
  const latitude = target.elevation * travel;
  const longitude = target.azimuth * travel;

  const orientation = viewQuaternion(
    { azimuth: longitude * curvature, elevation: latitude * curvature },
    EARTH_FRAME
  ).multiply(
    new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), roll * travel)
  );
  const normal = new Vector3(0, 0, 1).applyQuaternion(orientation);
  // 高度按比例变化，看起来是匀速推近
  const height = from * (to / from) ** easeInOut(span(progress, 0, 0.9));

  return {
    position: morphPoint(latitude, longitude, curvature).addScaledVector(
      normal,
      height
    ),
    orientation,
  };
};

/** 两个视线方向相同的朝向之间差的滚转角（弧度） */
export const rollBetween = (from: Quaternion, to: Quaternion): number => {
  const relative = from.clone().invert().multiply(to);
  const angle = 2 * Math.atan2(relative.z, relative.w);
  return Math.atan2(Math.sin(angle), Math.cos(angle));
};
