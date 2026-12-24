import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Coordinates, MoonPosition, SunPosition } from '@/types/geography';
import { isMoonShot, type ShotKind } from '@components/ambient/config';
import { CoordinateUtils } from '@utils/coordinateUtils';
import { MathUtils } from '@utils/mathUtils';
import { lunarFrame, sunDirection } from './astronomy';
import { MOON_FOCUS_DISTANCE, MOON_RADIUS } from './moonMaterial';
import { interestAt, nearestRegion } from './regions';

// 锁屏镜头。planShot 按此刻的太阳和月亮选景，poseShot 给出途中每一刻的机位。
// 都是纯函数；坐标系与 astronomy.ts 相同（地球不动，半径 1）。

const DEGREES = 180 / Math.PI;
const RADIANS = Math.PI / 180;
const SEA_LEVEL_SUNRISE = -6;

/** 时钟放在画面哪里才不挡主角 */
export type TextAnchor = 'left' | 'right' | 'top-left' | 'top-right';

export interface ShotPlan {
  kind: ShotKind;
  text: TextAnchor;
  /** 一句说明，如"波斯湾上空，天快亮了"。到访城市没有，由城市名代替 */
  caption: string | null;
  /** 只有 city 镜头有：画面里要标出来的地方 */
  target: Coordinates | null;
  // 下面几个数的含义随镜头不同，见各 plan 函数
  a: number;
  b: number;
}

export interface ShotPose {
  position: Vector3;
  orientation: Quaternion;
  fieldOfView: number;
  /** 画面整体平移多少（占宽、高的比例），正数向右、向下 */
  shiftX: number;
  shiftY: number;
  /** 0 远看的厚光晕，1 低空看的薄大气 */
  haze: number;
  /** 日出方向的暖色，0–1 */
  warmth: number;
  sunSize: number;
}

export interface Sky {
  sun: SunPosition;
  moon: MoonPosition;
}

const lookFrom = (position: Vector3, target: Vector3, up: Vector3) =>
  new Quaternion().setFromRotationMatrix(
    new Matrix4().lookAt(position, target, up)
  );

/** 在镜头自己的坐标里再转一点：yaw 正数向左，pitch 正数向上（度） */
const turn = (orientation: Quaternion, yaw: number, pitch: number) =>
  orientation
    .multiply(
      new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw * RADIANS)
    )
    .multiply(
      new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch * RADIANS)
    );

/** 竖屏时放宽视野，保证横向至少能看到约 34° */
const widen = (fieldOfView: number, aspect: number) =>
  MathUtils.clamp(
    2 * Math.atan(Math.tan(17 * RADIANS) / aspect) * DEGREES,
    fieldOfView,
    72
  );

/** 从 height 高处看，地平线离脚下多少度 */
const horizonAngle = (height: number) => Math.acos(1 / (1 + height)) * DEGREES;

const place = (direction: Vector3) => CoordinateUtils.vector3ToLatLng(direction);

// ---------- 远景 ----------

const FAR_LATITUDE = 18;

/** a 起点经度，b 地球偏右为 1、偏左为 -1 */
const planFar = (sky: Sky, home: Coordinates, seed: number): ShotPlan => {
  // 太阳斜着照，画面里同时有白天和黑夜；两侧选离基准城市近的
  const [longitude] = [60, -60]
    .map(offset => MathUtils.normalizeAngle(sky.sun.longitude + offset))
    .sort(
      (a, b) =>
        Math.abs(MathUtils.angleDifference(home.longitude, a)) -
        Math.abs(MathUtils.angleDifference(home.longitude, b))
    );
  const side = seed < 0.5 ? 1 : -1;
  return {
    kind: 'far',
    text: side > 0 ? 'left' : 'right',
    caption: null,
    target: null,
    a: longitude,
    b: side * (home.latitude < 0 ? 0.5 : 1),
  };
};

const poseFar = (plan: ShotPlan, t: number, aspect: number): ShotPose => {
  const portrait = aspect < 1;
  const fieldOfView = 32;
  const halfWidth = Math.atan(Math.tan(16 * RADIANS) * aspect);
  // 横屏时地球约占画面高度的九成；竖屏时占满宽度
  const distance = Math.max(4.3, 1.12 / Math.sin(halfWidth));
  const south = Math.abs(plan.b) < 1;
  const position = CoordinateUtils.latLngToVector3(
    south ? -FAR_LATITUDE : FAR_LATITUDE,
    plan.a + 6 - 12 * t,
    distance
  );
  return {
    position,
    orientation: lookFrom(position, new Vector3(), new Vector3(0, 1, 0)),
    fieldOfView,
    shiftX: portrait ? 0 : 0.23 * Math.sign(plan.b),
    shiftY: portrait ? 0.14 : 0,
    haze: 0.35,
    warmth: 0,
    sunSize: 16,
  };
};

// ---------- 低空看日出 ----------

const SUNRISE_HEIGHT = 0.3;

/** 从太阳直射点出发，朝 bearing（北为 0，顺时针）走 angle 度到达的方向 */
const fromSubsolar = (sun: Vector3, bearing: number, angle: number) => {
  const east = new Vector3(0, 1, 0).cross(sun).normalize();
  const north = sun.clone().cross(east);
  return sun
    .clone()
    .multiplyScalar(Math.cos(angle * RADIANS))
    .addScaledVector(
      north,
      Math.sin(angle * RADIANS) * Math.cos(bearing * RADIANS)
    )
    .addScaledVector(
      east,
      Math.sin(angle * RADIANS) * Math.sin(bearing * RADIANS)
    );
};

/** a 从直射点看过去的方位：西侧的地方正要天亮 */
const planSunrise = (sky: Sky, seed: number): ShotPlan => {
  const sun = sunDirection(sky.sun);
  const start = 90 + horizonAngle(SUNRISE_HEIGHT);
  let best = { score: -1, bearing: 270 };
  for (let step = 0; step <= 24; step++) {
    const bearing = 222 + step * 4;
    const score = [8, 18, 28].reduce((sum, ahead) => {
      const { latitude, longitude } = place(
        fromSubsolar(sun, bearing, start - ahead)
      );
      return sum + interestAt(latitude, longitude);
    }, 0.35 * ((seed * 97 + step * 0.618) % 1));
    if (score > best.score) best = { score, bearing };
  }
  const view = place(fromSubsolar(sun, best.bearing, start - 15));
  return {
    kind: 'sunrise',
    text: 'top-left',
    caption: `${nearestRegion(view.latitude, view.longitude)}上空，天快亮了`,
    target: null,
    a: best.bearing,
    b: 0,
  };
};

const poseSunrise = (
  plan: ShotPlan,
  t: number,
  aspect: number,
  sky: Sky
): ShotPose => {
  const sun = sunDirection(sky.sun);
  const horizon = horizonAngle(SUNRISE_HEIGHT);
  // 迎着太阳飞：开始时太阳还在地平线下，结束时刚升起来
  const angle = 90 + horizon + 2.5 - 6 * t;
  const up = fromSubsolar(sun, plan.a, angle);
  const ahead = fromSubsolar(sun, plan.a, angle - horizon);
  const position = up.clone().multiplyScalar(1 + SUNRISE_HEIGHT);
  return {
    position,
    orientation: turn(
      lookFrom(position, ahead, up),
      aspect < 1 ? 0 : 7,
      aspect < 1 ? 4 : -1
    ),
    fieldOfView: widen(46, aspect),
    shiftX: 0,
    shiftY: 0,
    haze: 1,
    warmth: 1,
    sunSize: 15,
  };
};

// ---------- 到访城市 ----------

const planCity = (target: Coordinates): ShotPlan => ({
  kind: 'city',
  text: 'top-left',
  caption: null,
  target,
  a: 0,
  b: 0,
});

const poseCity = (
  target: Coordinates,
  t: number,
  aspect: number
): ShotPose => {
  const { latitude, longitude } = target;
  const eased = MathUtils.smoothstep(0, 1, t);
  const height = 0.56 - 0.08 * eased;
  const position = CoordinateUtils.latLngToVector3(
    Math.max(-84, latitude - 19 + 2.5 * t),
    longitude - 15 + 7 * t,
    1 + height
  );
  return {
    position,
    orientation: lookFrom(
      position,
      CoordinateUtils.latLngToVector3(
        Math.min(88, latitude + 2.3),
        longitude + 0.3,
        1
      ),
      position.clone().normalize()
    ),
    fieldOfView: widen(44, aspect),
    shiftX: 0,
    shiftY: 0,
    haze: 1,
    warmth: 0.6,
    sunSize: 15,
  };
};

// ---------- 沿着晨昏线 ----------

/** 某纬度上太阳高度为 altitude 的经度；side 为 1 是黄昏，-1 是黎明 */
export const twilightLongitude = (
  latitude: number,
  altitude: number,
  side: number,
  sun: SunPosition
): number => {
  const phi = latitude * RADIANS;
  const delta = sun.declination * RADIANS;
  const cosine =
    (Math.sin(altitude * RADIANS) - Math.sin(phi) * Math.sin(delta)) /
    (Math.cos(phi) * Math.cos(delta));
  const hour = Math.acos(MathUtils.clamp(cosine, -1, 1)) * DEGREES;
  return MathUtils.normalizeAngle(sun.longitude + side * hour);
};

const TWILIGHT_TRAVEL = 10;

/** a 起点纬度，b 为 1 是黄昏，-1 是黎明 */
const planTerminator = (sky: Sky, seed: number): ShotPlan => {
  let best = { score: -1, latitude: 16, side: 1 };
  let index = 0;
  for (const side of [1, -1]) {
    for (let latitude = -38; latitude <= 28; latitude += 6) {
      const view = latitude + 18;
      const longitude = twilightLongitude(
        view,
        SEA_LEVEL_SUNRISE,
        side,
        sky.sun
      );
      const jitter = 0.3 * ((seed * 89 + index++ * 0.618) % 1);
      const score =
        interestAt(view, longitude) +
        interestAt(view - 8, longitude) +
        interestAt(view, longitude + side * 10) +
        jitter;
      if (score > best.score) best = { score, latitude, side };
    }
  }
  const view = best.latitude + 14;
  const longitude = twilightLongitude(
    view,
    SEA_LEVEL_SUNRISE,
    best.side,
    sky.sun
  );
  return {
    kind: 'terminator',
    text: 'top-left',
    caption: `${nearestRegion(view, longitude)}，${
      best.side > 0 ? '天刚黑' : '天快亮了'
    }`,
    target: null,
    a: best.latitude,
    b: best.side,
  };
};

const poseTerminator = (
  plan: ShotPlan,
  t: number,
  aspect: number,
  sky: Sky
): ShotPose => {
  const latitude = plan.a - TWILIGHT_TRAVEL / 2 + TWILIGHT_TRAVEL * t;
  const edge = twilightLongitude(
    latitude + 9,
    SEA_LEVEL_SUNRISE,
    plan.b,
    sky.sun
  );
  // 镜头在白天一侧，看向黑夜一侧
  const position = CoordinateUtils.latLngToVector3(
    latitude,
    edge - plan.b * 8,
    1.55
  );
  return {
    position,
    orientation: lookFrom(
      position,
      CoordinateUtils.latLngToVector3(latitude + 18, edge, 1),
      position.clone().normalize()
    ),
    fieldOfView: widen(44, aspect),
    shiftX: 0,
    shiftY: 0,
    haze: 1,
    warmth: 0.6,
    sunSize: 15,
  };
};

// ---------- 月面 ----------

/** 从月心看：toEarth 指向地球，north 指向月球北方，side 是正对月面时画面的右边 */
const moonAxes = (moon: MoonPosition) => {
  const { x, y } = lunarFrame(moon);
  const toEarth = x.clone().negate();
  const side = y.clone().cross(toEarth).normalize();
  return {
    center: x.clone().multiplyScalar(MOON_FOCUS_DISTANCE),
    toEarth,
    north: y,
    side,
  };
};

/** a 镜头所在的月面经度，b 为 1 时黑夜在画面右边 */
const planMoon = (sky: Sky): ShotPlan => {
  const { toEarth, side } = moonAxes(sky.moon);
  const sun = sunDirection(sky.sun);
  const sunLongitude = Math.atan2(sun.dot(side), sun.dot(toEarth)) * DEGREES;
  const night = sunLongitude > 0 ? -1 : 1;
  // 跟着明暗交界线走：每晚照到的是不同的地方，影子总是最长
  return {
    kind: 'moon',
    text: night > 0 ? 'right' : 'left',
    caption: null,
    target: null,
    a: sunLongitude + 90 * night + 20 * night,
    b: night,
  };
};

const poseMoon = (
  plan: ShotPlan,
  t: number,
  aspect: number,
  sky: Sky
): ShotPose => {
  const { center, toEarth, north, side } = moonAxes(sky.moon);
  const longitude = (plan.a + (4 - 8 * t) * plan.b) * RADIANS;
  const latitude = (-18 + 10 * t) * RADIANS;
  const direction = toEarth
    .clone()
    .multiplyScalar(Math.cos(latitude) * Math.cos(longitude))
    .addScaledVector(side, Math.cos(latitude) * Math.sin(longitude))
    .addScaledVector(north, Math.sin(latitude));
  const position = center
    .clone()
    .addScaledVector(direction, MOON_RADIUS * (2.05 - 0.1 * t));
  const portrait = aspect < 1;
  return {
    position,
    orientation: lookFrom(position, center, north),
    fieldOfView: 38,
    shiftX: (portrait ? 0.52 : 0.18) * plan.b,
    shiftY: portrait ? 0.05 : 0.067,
    haze: 0.4,
    warmth: 0,
    sunSize: 0.001,
  };
};

// ---------- 地球升起 ----------

const EARTHRISE_HEIGHT = 0.35;

const earthriseDirection = (
  { toEarth, north, side }: ReturnType<typeof moonAxes>,
  limb: number,
  angle: number
) =>
  toEarth
    .clone()
    .multiplyScalar(Math.cos(angle * RADIANS))
    .addScaledVector(
      side,
      Math.sin(angle * RADIANS) * Math.cos(limb * RADIANS)
    )
    .addScaledVector(
      north,
      Math.sin(angle * RADIANS) * Math.sin(limb * RADIANS)
    );

/** a 从月球边缘的哪个方向看，0 是正对月面时的右边，逆时针 */
const planEarthrise = (sky: Sky): ShotPlan => {
  const axes = moonAxes(sky.moon);
  const sun = sunDirection(sky.sun);
  let best = { miss: Infinity, limb: 130 };
  for (let limb = 0; limb < 360; limb += 5) {
    // 画面中间那片月面上太阳有多高；低一点环形山才有影子
    const altitude =
      Math.asin(
        MathUtils.clamp(earthriseDirection(axes, limb, 101).dot(sun), -1, 1)
      ) * DEGREES;
    const miss = Math.abs(altitude - 24);
    if (miss < best.miss) best = { miss, limb };
  }
  return {
    kind: 'earthrise',
    text: 'top-right',
    caption: '从月亮上看，地球正在升起',
    target: null,
    a: best.limb,
    b: 0,
  };
};

const poseEarthrise = (
  plan: ShotPlan,
  t: number,
  aspect: number,
  sky: Sky
): ShotPose => {
  const axes = moonAxes(sky.moon);
  const horizon = horizonAngle(EARTHRISE_HEIGHT);
  const angle = 126.5 - 9 * t;
  const up = earthriseDirection(axes, plan.a, angle);
  const ahead = earthriseDirection(axes, plan.a, angle - horizon);
  const position = axes.center
    .clone()
    .addScaledVector(up, MOON_RADIUS * (1 + EARTHRISE_HEIGHT));
  const target = axes.center.clone().addScaledVector(ahead, MOON_RADIUS);
  return {
    position,
    orientation: turn(
      lookFrom(position, target, up),
      aspect < 1 ? 0 : -6,
      -1
    ),
    fieldOfView: widen(42, aspect),
    shiftX: 0,
    shiftY: 0,
    haze: 0.4,
    warmth: 0,
    sunSize: 0.001,
  };
};

// ---------- 对外 ----------

/** seed 取 0–1，同一时刻换个 seed 会挑到不同的地方 */
export const planShot = (
  kind: ShotKind,
  options: Sky & { home: Coordinates; city?: Coordinates; seed: number }
): ShotPlan => {
  switch (kind) {
    case 'far':
      return planFar(options, options.home, options.seed);
    case 'sunrise':
      return planSunrise(options, options.seed);
    case 'city':
      return planCity(options.city ?? options.home);
    case 'terminator':
      return planTerminator(options, options.seed);
    case 'moon':
      return planMoon(options);
    case 'earthrise':
      return planEarthrise(options);
  }
};

/** t 从 0 到 1 */
export const poseShot = (
  plan: ShotPlan,
  t: number,
  aspect: number,
  sky: Sky
): ShotPose => {
  switch (plan.kind) {
    case 'far':
      return poseFar(plan, t, aspect);
    case 'sunrise':
      return poseSunrise(plan, t, aspect, sky);
    case 'city':
      return poseCity(
        plan.target ?? { latitude: 0, longitude: 0 },
        t,
        aspect
      );
    case 'terminator':
      return poseTerminator(plan, t, aspect, sky);
    case 'moon':
      return poseMoon(plan, t, aspect, sky);
    case 'earthrise':
      return poseEarthrise(plan, t, aspect, sky);
  }
};

const EARTH_RADIUS_KM = 6371;
const MOON_RADIUS_KM = 1737.4;

/** 镜头在哪里、多高，给"仪表"用 */
export const describeCamera = (
  kind: ShotKind,
  position: Vector3,
  sky: Sky
): { place: string; heightKm: number } => {
  if (isMoonShot(kind)) {
    const { center } = moonAxes(sky.moon);
    return {
      place: '月球上空',
      heightKm:
        (position.distanceTo(center) / MOON_RADIUS - 1) * MOON_RADIUS_KM,
    };
  }
  return {
    place: formatCoordinates(place(position)),
    heightKm: (position.length() - 1) * EARTH_RADIUS_KM,
  };
};

export const formatCoordinates = ({
  latitude,
  longitude,
}: Coordinates): string =>
  `${Math.abs(latitude).toFixed(1)}°${latitude < 0 ? 'S' : 'N'} ` +
  `${Math.abs(longitude).toFixed(1)}°${longitude < 0 ? 'W' : 'E'}`;
