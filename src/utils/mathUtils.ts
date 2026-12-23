import { ASTRONOMICAL_CONSTANTS } from '@data/constants';

/**
 * 数学工具函数
 */
export class MathUtils {
  /**
   * 角度转弧度
   */
  static degToRad(degrees: number): number {
    return degrees * ASTRONOMICAL_CONSTANTS.DEGREES_TO_RADIANS;
  }

  /**
   * 弧度转角度
   */
  static radToDeg(radians: number): number {
    return radians * ASTRONOMICAL_CONSTANTS.RADIANS_TO_DEGREES;
  }

  /**
   * 钳制数值在指定范围内
   */
  static clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }

  /**
   * 线性插值
   */
  static lerp(a: number, b: number, t: number): number {
    return a + (b - a) * this.clamp(t, 0, 1);
  }

  /**
   * 平滑步长函数
   */
  static smoothstep(min: number, max: number, value: number): number {
    const t = this.clamp((value - min) / (max - min), 0, 1);
    return t * t * (3 - 2 * t);
  }

  /**
   * 标准化角度到[-180, 180]范围
   */
  static normalizeAngle(angle: number): number {
    while (angle > 180) angle -= 360;
    while (angle < -180) angle += 360;
    return angle;
  }

  /**
   * 计算两个角度之间的最短差值
   */
  static angleDifference(angle1: number, angle2: number): number {
    const diff = angle2 - angle1;
    return this.normalizeAngle(diff);
  }

  /**
   * 将数值映射到新的范围
   */
  static mapRange(
    value: number,
    fromMin: number,
    fromMax: number,
    toMin: number,
    toMax: number
  ): number {
    const t = (value - fromMin) / (fromMax - fromMin);
    return toMin + t * (toMax - toMin);
  }

  /**
   * 生成指定范围内的随机数
   */
  static randomRange(min: number, max: number): number {
    return min + Math.random() * (max - min);
  }

  /**
   * 检查数值是否在容差范围内相等
   */
  static approximately(a: number, b: number, tolerance = 1e-6): boolean {
    return Math.abs(a - b) <= tolerance;
  }
}
