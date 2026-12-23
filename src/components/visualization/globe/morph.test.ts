import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { CoordinateUtils } from '@utils/coordinateUtils';
import { EARTH_FRAME, viewQuaternion } from './astronomy';
import { flatHeight, morphPoint, morphPose, morphStage } from './morph';

const FOV = 32;
const target = { azimuth: -118.24, elevation: 24 };

describe('morphPoint', () => {
  const samples = [
    [0, 0],
    [34.05, -118.24],
    [-33.87, 151.21],
    [90, 0],
    [10, 180],
  ];

  it.each(samples)('(%d, %d) 曲率为 1 时就是地球上的位置', (lat, lng) => {
    expect(
      morphPoint(lat, lng, 1).distanceTo(
        CoordinateUtils.latLngToVector3(lat, lng, 1)
      )
    ).toBeLessThan(1e-6);
  });

  it.each(samples)('(%d, %d) 曲率为 0 时是平面地图上的位置', (lat, lng) => {
    const point = morphPoint(lat, lng, 0);
    expect(point.x).toBeCloseTo(1, 3);
    expect(point.y).toBeCloseTo((lat * Math.PI) / 180, 3);
    expect(point.z).toBeCloseTo((-lng * Math.PI) / 180, 3);
  });
});

describe('morphPose', () => {
  const width = 1060;
  const height = 660;
  const mapWidth = 1060;
  const camera = (progress: number, roll = 0) => {
    const result = new PerspectiveCamera(FOV, width / height, 0.1, 250);
    const pose = morphPose({
      progress,
      target,
      roll,
      flatHeight: flatHeight(mapWidth, height, FOV),
      globeHeight: 3.7,
    });
    result.position.copy(pose.position);
    result.quaternion.copy(pose.orientation);
    result.updateMatrixWorld();
    return result;
  };

  it('起点与 2D 地图逐像素重合', () => {
    const flat = camera(0);
    for (const [lat, lng] of [
      [90, -180],
      [-90, 180],
      [34.05, -118.24],
      [0, 0],
    ]) {
      const projected = morphPoint(lat, lng, 0).project(flat);
      const x = ((projected.x + 1) / 2) * width;
      const y = ((1 - projected.y) / 2) * height;
      expect(Math.abs(x - ((lng + 180) / 360) * mapWidth)).toBeLessThan(0.5);
      expect(
        Math.abs(y - (((90 - lat) / 180) * (mapWidth / 2) + (height - mapWidth / 2) / 2))
      ).toBeLessThan(0.5);
    }
  });

  it('终点与平时看地球的镜头一致', () => {
    const roll = 0.3;
    const globe = camera(1, roll);
    const expected = viewQuaternion(target, EARTH_FRAME);
    expect(globe.position.length()).toBeCloseTo(4.7, 5);
    expect(
      globe.position
        .clone()
        .normalize()
        .distanceTo(new Vector3(0, 0, 1).applyQuaternion(expected))
    ).toBeLessThan(1e-5);
    expect(globe.quaternion.angleTo(expected)).toBeCloseTo(roll, 5);
  });

  it('全程连续，没有跳变', () => {
    const steps = 200;
    let previous = camera(0);
    for (let i = 1; i <= steps; i++) {
      const next = camera(i / steps);
      expect(next.position.distanceTo(previous.position)).toBeLessThan(0.45);
      expect(next.quaternion.angleTo(previous.quaternion)).toBeLessThan(0.12);
      previous = next;
    }
  });
});

describe('morphStage', () => {
  it('两端状态完整', () => {
    expect(morphStage(0)).toEqual({
      curvature: 0,
      travel: 0,
      mapMix: 1,
      space: 0,
      reveal: 0,
    });
    expect(morphStage(1)).toEqual({
      curvature: 1,
      travel: 1,
      mapMix: 0,
      space: 1,
      reveal: 1,
    });
  });
});
