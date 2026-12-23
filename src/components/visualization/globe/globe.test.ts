import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { Vector3 } from 'three';
import { CoordinateUtils } from '@utils/coordinateUtils';
import { SunPositionCalculator } from '@utils/sunCalculations';
import {
  EARTH_FRAME,
  OBLIQUITY,
  anglesToDirection,
  blendViews,
  directionToAngles,
  eclipticFrame,
  interpolateSun,
  isOccluded,
  lunarFrame,
  moonDirection,
  moonVisibility,
  sunDirection,
  viewQuaternion,
  cloudDriftAt,
} from './astronomy';
import { labelOffset, layoutLabels, type LabelItem } from './labelLayout';

const sunAt = (iso: string) =>
  SunPositionCalculator.calculateSunPosition(DateTime.fromISO(iso));

const MOMENTS = [
  '2026-03-20T14:46:00Z',
  '2026-06-21T08:24:00Z',
  '2026-09-23T00:05:00Z',
  '2026-12-21T20:50:00Z',
  '2026-11-12T03:00:00Z',
];

describe('3D 太阳方向', () => {
  const cities = [
    [34.05, -118.24],
    [39.9, 116.41],
    [51.51, -0.13],
    [-33.87, 151.21],
    [78.22, 15.65],
    [0, 180],
  ];

  it.each(MOMENTS)('%s 着色器里的高度角与 altitudeAt 一致', iso => {
    const sun = sunAt(iso);
    for (const [latitude, longitude] of cities) {
      const normal = CoordinateUtils.latLngToVector3(latitude, longitude, 1);
      const altitude =
        (Math.asin(normal.dot(sunDirection(sun))) * 180) / Math.PI;
      expect(altitude).toBeCloseTo(
        SunPositionCalculator.altitudeAt(latitude, longitude, sun),
        6
      );
    }
  });
});

describe('太空视角坐标系', () => {
  const north = new Vector3(0, 1, 0);

  it.each(MOMENTS)('%s 坐标轴正交，X 轴指向太阳，地轴倾角为黄赤交角', iso => {
    const sun = sunAt(iso);
    const { x, y, z } = eclipticFrame(sun);

    expect(x.dot(sunDirection(sun))).toBeCloseTo(1, 6);
    expect(x.dot(y)).toBeCloseTo(0, 6);
    expect(new Vector3().crossVectors(x, y).dot(z)).toBeCloseTo(1, 6);
    expect((y.angleTo(north) * 180) / Math.PI).toBeCloseTo(OBLIQUITY, 1);
  });

  it('夏至北极朝向太阳，冬至背向太阳，春分两者垂直', () => {
    const tilt = (iso: string) => eclipticFrame(sunAt(iso)).x.dot(north);

    expect(tilt('2026-06-21T08:24:00Z')).toBeGreaterThan(0.39);
    expect(tilt('2026-12-21T20:50:00Z')).toBeLessThan(-0.39);
    expect(Math.abs(tilt('2026-03-20T14:46:00Z'))).toBeLessThan(0.01);
  });

  it('时间前进时地球自西向东转：同一城市的方位角增大约 15°/小时', () => {
    const tokyo = CoordinateUtils.latLngToVector3(35.68, 139.69, 1);
    const azimuth = (iso: string) =>
      directionToAngles(tokyo, eclipticFrame(sunAt(iso))).azimuth;

    // 春分点附近，绕黄极与绕地轴的转速略有差异，只看方向和量级
    const delta = azimuth('2026-03-20T03:00:00Z') - azimuth('2026-03-20T02:00:00Z');
    expect(delta).toBeGreaterThan(8);
    expect(delta).toBeLessThan(25);
  });

  it('方位角 / 仰角与方向互转不变', () => {
    for (const frame of [EARTH_FRAME, eclipticFrame(sunAt(MOMENTS[4]))]) {
      const angles = { azimuth: -118.24, elevation: 34.05 };
      const result = directionToAngles(anglesToDirection(angles, frame), frame);
      expect(result.azimuth).toBeCloseTo(angles.azimuth, 6);
      expect(result.elevation).toBeCloseTo(angles.elevation, 6);
    }
  });
});

describe('月球', () => {
  it('月球视角的坐标系正交，X 轴指向月球，北方朝上', () => {
    const moon = {
      declination: 27.3,
      longitude: -22.6,
      rightAscension: 92,
      distanceKm: 357156,
    };
    const { x, y, z } = lunarFrame(moon);
    const { latitude, longitude } = CoordinateUtils.vector3ToLatLng(x);

    expect(latitude).toBeCloseTo(27.3, 5);
    expect(longitude).toBeCloseTo(-22.6, 5);
    expect(x.dot(y)).toBeCloseTo(0, 6);
    expect(new Vector3().crossVectors(x, y).dot(z)).toBeCloseTo(1, 6);
    expect(y.y).toBeGreaterThan(0.8);
  });

  it('看月亮的正面就是朝向地球的一面', () => {
    const moon = {
      declination: -12,
      longitude: 70,
      rightAscension: 0,
      distanceKm: 384400,
    };
    const { x, y, z } = lunarFrame(moon);
    const facing = anglesToDirection(
      { azimuth: 0, elevation: 0 },
      { x: x.clone().negate(), y, z: z.clone().negate() }
    );
    // 镜头相对月球的方向应指回地心
    expect(facing.dot(moonDirection(moon))).toBeCloseTo(-1, 6);
  });

  it('挡在地球前面时隐藏，在旁边或背后时显示', () => {
    const camera = new Vector3(5, 0, 0);
    expect(moonVisibility(new Vector3(1.95, 0, 0), camera)).toBe(0);
    expect(moonVisibility(new Vector3(0, 0, 1.95), camera)).toBe(1);
    expect(moonVisibility(new Vector3(-1.95, 0, 0), camera)).toBe(1);
  });
});

describe('视角切换', () => {
  it('从起点过渡到终点，中途真的在动，入参不被改动', () => {
    const sun = sunAt(MOMENTS[4]);
    const from = viewQuaternion({ azimuth: -118, elevation: 24 }, EARTH_FRAME);
    const to = viewQuaternion({ azimuth: 80, elevation: 16 }, eclipticFrame(sun));
    const total = from.angleTo(to);

    expect(total).toBeGreaterThan(0.1);
    expect(blendViews(from, to, 0.5).angleTo(from)).toBeCloseTo(total / 2, 5);
    expect(blendViews(from, to, 1).angleTo(to)).toBeCloseTo(0, 5);
    expect(from.angleTo(to)).toBeCloseTo(total, 6);
  });

  it('相机朝向正对目标地点', () => {
    const orientation = viewQuaternion(
      { azimuth: 116.41, elevation: 39.9 },
      EARTH_FRAME
    );
    const position = new Vector3(0, 0, 1).applyQuaternion(orientation);
    const { latitude, longitude } = CoordinateUtils.vector3ToLatLng(position);
    expect(latitude).toBeCloseTo(39.9, 4);
    expect(longitude).toBeCloseTo(116.41, 4);
  });
});

describe('太阳位置插值', () => {
  it('跨 ±180° 时走近的一侧', () => {
    const base = { declination: 0, rightAscension: 0, equationOfTime: 0 };
    const middle = interpolateSun(
      { ...base, longitude: 170, rightAscension: 350 },
      { ...base, longitude: -170, rightAscension: 10 },
      0.5
    );
    expect(Math.abs(middle.longitude)).toBeCloseTo(180, 6);
    expect(middle.rightAscension % 360).toBeCloseTo(0, 6);
  });
});

describe('isOccluded', () => {
  const camera = new Vector3(5, 0, 0);

  it('正面可见，背面和地平线以外被挡住', () => {
    expect(isOccluded(new Vector3(1, 0, 0), camera)).toBe(false);
    expect(isOccluded(new Vector3(-1, 0, 0), camera)).toBe(true);
    expect(isOccluded(new Vector3(0, 1, 0), camera)).toBe(true);
  });

  it('球外的点：在地球正后方被挡住，露出边缘就可见', () => {
    expect(isOccluded(new Vector3(-1.34, 0, 0), camera)).toBe(true);
    expect(isOccluded(new Vector3(0, 0, 1.34), camera)).toBe(false);
  });
});

describe('layoutLabels', () => {
  const bounds = { width: 400, height: 300 };
  const item = (id: string, x: number, y: number, extra = {}): LabelItem => ({
    id,
    x,
    y,
    width: 80,
    height: 20,
    priority: 1,
    ...extra,
  });
  const rectOf = (label: LabelItem, side: Parameters<typeof labelOffset>[0]) => {
    const offset = labelOffset(side, label.width, label.height);
    return { x: label.x + offset.x, y: label.y + offset.y };
  };

  it('默认放右侧，靠右边缘时改到左侧', () => {
    const result = layoutLabels(
      [item('a', 100, 100), item('b', 380, 200)],
      bounds
    );
    expect(result.get('a')).toBe('right');
    expect(result.get('b')).toBe('left');
  });

  it('相邻城市的标签互不重叠', () => {
    const items = [item('a', 200, 150), item('b', 212, 156), item('c', 195, 160)];
    const result = layoutLabels(items, bounds);
    const rects = items
      .filter(({ id }) => result.has(id))
      .map(label => rectOf(label, result.get(label.id)!));

    expect(rects.length).toBeGreaterThan(1);
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const apart =
          Math.abs(rects[i].x - rects[j].x) >= 80 ||
          Math.abs(rects[i].y - rects[j].y) >= 20;
        expect(apart).toBe(true);
      }
    }
  });

  it('挤不下时保留优先级高的，required 的一定显示', () => {
    const crowd = Array.from({ length: 12 }, (_, index) =>
      item(`c${index}`, 200 + (index % 4) * 3, 150 + index)
    );
    const result = layoutLabels(
      [...crowd, item('base', 203, 153, { priority: 0, required: true })],
      bounds
    );
    expect(result.has('base')).toBe(true);
    expect(result.size).toBeLessThan(13);
  });

  it('上次的方向仍可用时沿用，避免转动时跳来跳去', () => {
    const result = layoutLabels(
      [item('a', 200, 150)],
      bounds,
      new Map([['a', 'bottom']])
    );
    expect(result.get('a')).toBe('bottom');
  });
});

describe('cloudDriftAt', () => {
  const DAY = 86_400_000;
  const start = Date.UTC(2026, 11, 23);

  it('始终在 0 到 1 之间，十二天转一圈', () => {
    for (const day of [-30_000, -1, 0, 5, 11.9, 400]) {
      const drift = cloudDriftAt(start + day * DAY);
      expect(drift).toBeGreaterThanOrEqual(0);
      expect(drift).toBeLessThan(1);
      expect(cloudDriftAt(start + (day + 12) * DAY)).toBeCloseTo(drift, 9);
    }
  });

  it('时间往前走，云往东飘', () => {
    const gap = cloudDriftAt(start + DAY / 24) - cloudDriftAt(start);
    // 一小时 1.25°
    expect((gap - Math.round(gap)) * 360).toBeCloseTo(1.25, 6);
  });
});
