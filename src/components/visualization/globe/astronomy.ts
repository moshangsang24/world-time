import { MathUtils as ThreeMath, Matrix4, Quaternion, Vector3 } from 'three';
import { CoordinateUtils } from '@utils/coordinateUtils';
import { MathUtils } from '@utils/mathUtils';
import type { MoonPosition, SunPosition } from '@/types/geography';

// 场景坐标系固定在地球上：北极 +Y，本初子午线 +X。地球不动，
// 时间变化时移动的是太阳、星空和（太空视角下的）相机，
// 所以城市位置和点击判断都不用考虑自转。

/** 黄赤交角（度） */
export const OBLIQUITY = 23.44;

/** 一组右手坐标轴；相机的方位角 / 仰角相对它计算 */
export interface Frame {
  x: Vector3;
  y: Vector3;
  z: Vector3;
}

export interface ViewAngles {
  azimuth: number; // 度。地面视角下就是经度
  elevation: number; // 度。地面视角下就是纬度
}

/** 云绕地球一圈要多少天。云图是固定的一张，只是跟着时间往东飘 */
const CLOUD_PERIOD_DAYS = 12;

/** 这一刻云向东飘了多少圈，0–1 */
export const cloudDriftAt = (millis: number): number => {
  const turns = millis / (CLOUD_PERIOD_DAYS * 86_400_000);
  return turns - Math.floor(turns);
};

/** 指向太阳的单位向量 */
export const sunDirection = (sun: SunPosition): Vector3 =>
  CoordinateUtils.latLngToVector3(sun.declination, sun.longitude, 1);

/** 格林尼治恒星时对应的角度：赤经 0 所在的经度（度） */
export const vernalEquinoxLongitude = (sun: SunPosition): number =>
  sun.longitude - sun.rightAscension;

export const EARTH_FRAME: Frame = {
  x: new Vector3(1, 0, 0),
  y: new Vector3(0, 1, 0),
  z: new Vector3(0, 0, 1),
};

/** 以黄道面为水平面、X 轴指向太阳的坐标系。从这里看，地轴是倾斜的 */
export const eclipticFrame = (sun: SunPosition): Frame => {
  const x = sunDirection(sun);
  // 黄道北极：赤经 270°，赤纬 90° - 黄赤交角
  const pole = CoordinateUtils.latLngToVector3(
    90 - OBLIQUITY,
    270 + vernalEquinoxLongitude(sun),
    1
  );
  const z = new Vector3().crossVectors(x, pole).normalize();
  const y = new Vector3().crossVectors(z, x);
  return { x, y, z };
};

/** 指向月球的单位向量 */
export const moonDirection = (moon: MoonPosition): Vector3 =>
  CoordinateUtils.latLngToVector3(moon.declination, moon.longitude, 1);

/** X 轴指向月球、北方朝上的坐标系：方位角和仰角都为 0 时就是从月球看地球 */
export const lunarFrame = (moon: MoonPosition): Frame => {
  const x = moonDirection(moon);
  const z = new Vector3().crossVectors(x, new Vector3(0, 1, 0)).normalize();
  const y = new Vector3().crossVectors(z, x);
  return { x, y, z };
};

/** 坐标系内的方位角 / 仰角 → 场景中的单位向量 */
export const anglesToDirection = (
  { azimuth, elevation }: ViewAngles,
  frame: Frame
): Vector3 => {
  const local = CoordinateUtils.latLngToVector3(elevation, azimuth, 1);
  return new Vector3()
    .addScaledVector(frame.x, local.x)
    .addScaledVector(frame.y, local.y)
    .addScaledVector(frame.z, local.z);
};

/** anglesToDirection 的逆变换 */
export const directionToAngles = (
  direction: Vector3,
  frame: Frame
): ViewAngles => {
  const { latitude, longitude } = CoordinateUtils.vector3ToLatLng(
    new Vector3(
      direction.dot(frame.x),
      direction.dot(frame.y),
      direction.dot(frame.z)
    )
  );
  return { azimuth: longitude, elevation: latitude };
};

/** 太阳位置插值：经度和赤经走近的那一侧，时间跳变时画面平滑过渡 */
export const interpolateSun = (
  from: SunPosition,
  to: SunPosition,
  t: number
): SunPosition => {
  const longitude =
    from.longitude +
    MathUtils.angleDifference(from.longitude, to.longitude) * t;
  const rightAscension =
    from.rightAscension +
    MathUtils.angleDifference(from.rightAscension, to.rightAscension) * t;

  return {
    declination: ThreeMath.lerp(from.declination, to.declination, t),
    longitude: MathUtils.normalizeAngle(longitude),
    rightAscension: ((rightAscension % 360) + 360) % 360,
    equationOfTime: ThreeMath.lerp(from.equationOfTime, to.equationOfTime, t),
  };
};

export const interpolateMoon = (
  from: MoonPosition,
  to: MoonPosition,
  t: number
): MoonPosition => ({
  ...to,
  declination: ThreeMath.lerp(from.declination, to.declination, t),
  longitude: MathUtils.normalizeAngle(
    from.longitude + MathUtils.angleDifference(from.longitude, to.longitude) * t
  ),
});

/**
 * 月球该有多明显：转到镜头和地球之间时淡出，免得挡住地球。
 * 返回 0（完全挡在前面）到 1（在旁边或背后）。
 */
export const moonVisibility = (moon: Vector3, camera: Vector3): number => {
  const toCamera = camera.clone().normalize();
  const towardCamera = moon.dot(toCamera);
  if (towardCamera <= 0) return 1;
  // 近处的东西看起来离中心更远，按透视折算到地心所在平面
  const lateral =
    Math.sqrt(Math.max(0, moon.lengthSq() - towardCamera * towardCamera)) /
    Math.max(0.1, 1 - towardCamera / camera.length());
  return MathUtils.smoothstep(1.15, 1.6, lateral);
};

/** 从 camera 看，point 是否被单位球（地球）挡住 */
export const isOccluded = (point: Vector3, camera: Vector3): boolean => {
  const ray = new Vector3().subVectors(point, camera);
  const distance = ray.length();
  ray.divideScalar(distance);

  const alongRay = -camera.dot(ray); // 视线上离球心最近处的距离
  const closestSquared = camera.lengthSq() - alongRay * alongRay;
  // 半径略小于 1，免得球面上的点被自己挡住
  const radiusSquared = 0.998;
  if (alongRay <= 0 || closestSquared >= radiusSquared) return false;

  return alongRay - Math.sqrt(radiusSquared - closestSquared) < distance;
};

/** 位于 direction 方向、看向地心、以 frame.y 为上方的相机朝向 */
export const viewQuaternion = (angles: ViewAngles, frame: Frame): Quaternion =>
  new Quaternion().setFromRotationMatrix(
    new Matrix4().lookAt(
      anglesToDirection(angles, frame),
      new Vector3(),
      frame.y
    )
  );

/** 两个朝向之间插值。返回新对象，不改动入参 */
export const blendViews = (
  from: Quaternion,
  to: Quaternion,
  t: number
): Quaternion => from.clone().slerp(to, t);
