import {
  CAPTURE_DISTANCE,
  CAPTURE_SPEED,
  FRICTION,
  HEIGHT,
  PULL_BACK,
} from '../core/magnets';
import type { MapProgram } from './GridMap';
import { TRIO } from './colors';

// 与 core/pendulum.ts、core/magnets.ts 是同一组方程的 GLSL 版，要一起改。

/** 横轴上摆角、纵轴下摆角；颜色是多久后有一根翻过头 */
export const PENDULUM_MAP: MapProgram = {
  dt: 0.0125,
  steps: 2800,
  start: 'vec4 startAt(vec2 place) { return vec4(place, 0.0, 0.0); }',
  physics: `
    const float G = 9.81;
    vec4 derivative(vec4 s) {
      float d = s.x - s.y;
      float sine = sin(d);
      float cosine = cos(d);
      float denominator = 3.0 - cos(2.0 * d);
      return vec4(
        s.zw,
        (-3.0 * G * sin(s.x) - G * sin(s.x - 2.0 * s.y)
          - 2.0 * sine * (s.w * s.w + s.z * s.z * cosine)) / denominator,
        2.0 * sine * (2.0 * s.z * s.z + 2.0 * G * cos(s.x) + s.w * s.w * cosine) / denominator
      );
    }
    float outcome(vec4 s) {
      return max(abs(s.x), abs(s.y)) > 3.14159265 ? 1.0 : 0.0;
    }`,
  paint: `
    vec3 ramp(float t) {
      vec3 stops[7] = vec3[7](
        vec3(1.0, 0.957, 0.839), vec3(1.0, 0.745, 0.361), vec3(0.941, 0.361, 0.337),
        vec3(0.588, 0.188, 0.549), vec3(0.212, 0.157, 0.471), vec3(0.063, 0.094, 0.227),
        vec3(0.035, 0.055, 0.118)
      );
      float x = clamp(t, 0.0, 0.9999) * 6.0;
      int i = int(x);
      return mix(stops[i], stops[i + 1], fract(x));
    }
    vec3 paint(float result, float time) {
      if (result == 0.0) return ramp(1.0);
      // 0.5 秒到 35 秒按对数铺开
      return ramp(log(max(time * 35.0, 0.5) / 0.5) / log(70.0) * 0.86);
    }`,
};

const trio = TRIO.map(
  color => `vec3(${color.map(value => value.toFixed(3)).join(', ')})`
).join(', ');

/** 每个位置放手，最后停在哪块磁铁上 */
export const MAGNET_MAP: MapProgram = {
  dt: 0.025,
  steps: 2400,
  start: 'vec4 startAt(vec2 place) { return vec4(place, 0.0, 0.0); }',
  physics: `
    uniform vec2 magnets[3];
    vec4 derivative(vec4 s) {
      vec2 force = -${PULL_BACK.toFixed(3)} * s.xy - ${FRICTION.toFixed(3)} * s.zw;
      for (int i = 0; i < 3; i++) {
        vec2 offset = magnets[i] - s.xy;
        float squared = dot(offset, offset) + ${(HEIGHT * HEIGHT).toFixed(5)};
        force += offset / (squared * sqrt(squared));
      }
      return vec4(s.zw, force);
    }
    float outcome(vec4 s) {
      if (dot(s.zw, s.zw) > ${(CAPTURE_SPEED ** 2).toFixed(5)}) return 0.0;
      for (int i = 0; i < 3; i++) {
        if (distance(magnets[i], s.xy) < ${CAPTURE_DISTANCE.toFixed(3)}) return float(i) + 1.0;
      }
      return 0.0;
    }`,
  paint: `
    vec3 paint(float result, float time) {
      if (result == 0.0) return vec3(0.03, 0.045, 0.085);
      vec3 colors[3] = vec3[3](${trio});
      // 停得越快越亮；整体压暗，好让摆锤的轨迹看得见
      return colors[int(result) - 1] * mix(0.62, 0.12, pow(clamp(time * 1.5, 0.0, 1.0), 0.6));
    }`,
};
