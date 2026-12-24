import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { Vector3 } from 'three';
import { SHOT_KINDS, isMoonShot } from '@components/ambient/config';
import { MoonCalculator } from '@utils/moonCalculations';
import { SunPositionCalculator } from '@utils/sunCalculations';
import { CoordinateUtils } from '@utils/coordinateUtils';
import { moonDirection, sunDirection } from './astronomy';
import { MOON_FOCUS_DISTANCE, MOON_RADIUS } from './moonMaterial';
import { nearestRegion } from './regions';
import { planShot, poseShot, twilightLongitude, type Sky } from './shots';

const skyAt = (iso: string): Sky => {
  const time = DateTime.fromISO(iso);
  return {
    sun: SunPositionCalculator.calculateSunPosition(time),
    moon: MoonCalculator.calculateMoonPosition(time),
  };
};
const HOME = { latitude: 34.05, longitude: -118.24 };
// 冬至、夏至、春分，加上新月到满月的几天
const SKIES = [
  '2026-12-23T01:00:00Z',
  '2026-06-21T09:30:00Z',
  '2026-03-20T17:00:00Z',
  '2026-12-24T01:30:00Z',
  '2027-01-01T10:30:00Z',
  '2027-01-07T20:00:00Z',
].map(skyAt);

const altitudeAt = (point: Vector3, sun: Vector3) =>
  (Math.asin(point.clone().normalize().dot(sun)) * 180) / Math.PI;

describe('锁屏镜头', () => {
  it('任何时刻、任何比例都不会钻进地面，数值都有效', () => {
    for (const sky of SKIES) {
      const moonCenter = moonDirection(sky.moon).multiplyScalar(
        MOON_FOCUS_DISTANCE
      );
      for (const kind of SHOT_KINDS) {
        const city = { latitude: -77.8, longitude: 166.7 };
        const plan = planShot(kind, { ...sky, home: HOME, city, seed: 0.3 });
        for (const aspect of [0.46, 1.6, 2.4]) {
          for (const t of [0, 0.5, 1]) {
            const pose = poseShot(plan, t, aspect, sky);
            expect(pose.position.length()).toBeGreaterThan(1.2);
            expect(Math.abs(pose.orientation.length() - 1)).toBeLessThan(1e-6);
            expect(pose.fieldOfView).toBeGreaterThan(20);
            expect(pose.fieldOfView).toBeLessThan(80);
            if (isMoonShot(kind)) {
              expect(pose.position.distanceTo(moonCenter)).toBeGreaterThan(
                MOON_RADIUS * 1.2
              );
            }
          }
        }
      }
    }
  });

  it('日出镜头：开始时太阳在地平线下，结束时已经升起', () => {
    for (const sky of SKIES) {
      const sun = sunDirection(sky.sun);
      const plan = planShot('sunrise', { ...sky, home: HOME, seed: 0.7 });
      const above = (t: number) => {
        const { position } = poseShot(plan, t, 1.6, sky);
        const dip =
          (Math.acos(1 / position.length()) * 180) / Math.PI;
        return altitudeAt(position, sun) + dip;
      };
      expect(above(0)).toBeLessThan(0);
      expect(above(1)).toBeGreaterThan(0);
      // 太阳在东边：镜头脚下再往后是白天，不是黑夜
      const { position } = poseShot(plan, 0.5, 1.6, sky);
      const { longitude } = CoordinateUtils.vector3ToLatLng(position);
      const later = SunPositionCalculator.altitudeAt(0, longitude, {
        ...sky.sun,
        longitude: sky.sun.longitude - 40,
      });
      expect(later).toBeGreaterThan(
        SunPositionCalculator.altitudeAt(0, longitude, sky.sun)
      );
    }
  });

  it('晨昏线上的太阳高度正是要求的角度，黄昏和黎明分得清', () => {
    const { sun } = SKIES[0];
    for (const side of [1, -1]) {
      const longitude = twilightLongitude(20, -6, side, sun);
      expect(
        SunPositionCalculator.altitudeAt(20, longitude, sun)
      ).toBeCloseTo(-6, 1);
      // 一小时后：黄昏更暗，黎明更亮
      const later = { ...sun, longitude: sun.longitude - 15 };
      const change =
        SunPositionCalculator.altitudeAt(20, longitude, later) + 6;
      expect(Math.sign(change)).toBe(-side);
    }
  });

  it('月面镜头对着明暗交界线：画面中心不全黑也不全亮', () => {
    for (const sky of SKIES) {
      const sun = sunDirection(sky.sun);
      const center = moonDirection(sky.moon).multiplyScalar(
        MOON_FOCUS_DISTANCE
      );
      const plan = planShot('moon', { ...sky, home: HOME, seed: 0 });
      const { position } = poseShot(plan, 0.5, 1.6, sky);
      const altitude = altitudeAt(position.clone().sub(center), sun);
      expect(altitude).toBeGreaterThan(-35);
      expect(altitude).toBeLessThan(5);
    }
  });

  it('地球升起：开始时大半在地平线下，结束时完全露出来', () => {
    for (const sky of SKIES) {
      const center = moonDirection(sky.moon).multiplyScalar(
        MOON_FOCUS_DISTANCE
      );
      const plan = planShot('earthrise', { ...sky, home: HOME, seed: 0 });
      const bottomEdge = (t: number) => {
        const { position } = poseShot(plan, t, 1.6, sky);
        const up = position.clone().sub(center);
        const dip =
          (Math.acos(MOON_RADIUS / up.length()) * 180) / Math.PI;
        const toEarth = position.clone().negate();
        const radius = (Math.asin(1 / toEarth.length()) * 180) / Math.PI;
        return altitudeAt(toEarth, up.normalize()) + dip - radius;
      };
      expect(bottomEdge(0)).toBeLessThan(-4);
      expect(bottomEdge(1)).toBeGreaterThan(0);
    }
  });

  it('地名认得出来', () => {
    expect(nearestRegion(35.7, 139.7)).toBe('日本');
    expect(nearestRegion(26, 52)).toBe('波斯湾');
    expect(nearestRegion(34, -118)).toBe('美国西海岸');
    expect(nearestRegion(0, 179.9)).not.toBe('西非');
  });
});
