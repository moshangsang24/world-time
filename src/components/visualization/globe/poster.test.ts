import { describe, expect, it } from 'vitest';
import { PerspectiveCamera } from 'three';
import { CoordinateUtils } from '@utils/coordinateUtils';
import { EARTH_FRAME, viewQuaternion } from './astronomy';
import { ATMOSPHERE_RADIUS } from './earthMaterial';
import { FIELD_OF_VIEW, earthFitDistance, homeView } from './framing';
import { createPosterRay, posterExtent } from './poster';

describe('占位地球', () => {
  const view = homeView({ latitude: 34.05, longitude: -118.24 }, -480);

  it('与 3D 镜头看到的位置一致', () => {
    const aspect = 1.5;
    const distance = earthFitDistance(aspect);
    const camera = new PerspectiveCamera(FIELD_OF_VIEW, aspect, 0.05, 250);
    camera.quaternion.copy(viewQuaternion(view, EARTH_FRAME));
    camera.position.set(0, 0, distance).applyQuaternion(camera.quaternion);
    camera.updateMatrixWorld();
    const castRay = createPosterRay(view, distance);

    for (const [latitude, longitude] of [
      [34.05, -118.24],
      [40.71, -74.01],
      [-12, -77],
      [60, -150],
    ]) {
      const screen = CoordinateUtils.latLngToVector3(
        latitude,
        longitude,
        1
      ).project(camera);
      const { hit, point } = castRay(screen.x * aspect, screen.y);
      expect(hit).toBe(true);
      expect(Math.asin(point[2]) * (180 / Math.PI)).toBeCloseTo(latitude, 4);
      expect(Math.atan2(point[1], point[0]) * (180 / Math.PI)).toBeCloseTo(
        longitude,
        4
      );
    }
  });

  it('边缘正好到大气层外缘', () => {
    const distance = earthFitDistance(1.5);
    const { hit, point } = createPosterRay(view, distance)(
      posterExtent(distance),
      0
    );
    expect(hit).toBe(false);
    expect(Math.hypot(...point)).toBeCloseTo(ATMOSPHERE_RADIUS, 6);
  });
});
