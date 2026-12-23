import { MathUtils } from '@utils/mathUtils';

// 地球在画面里的位置和大小。3D 场景和加载时的占位图共用，这样换上时不会跳动。
// 占位图在首屏包里，这里不能引用 three。

export const FIELD_OF_VIEW = 32;
export const BACKGROUND = 0x02040b;

const HALF_VERTICAL = (FIELD_OF_VIEW / 2) * (Math.PI / 180);

/** 让地球和时刻环刚好放得下的镜头距离；竖屏时只保证放得下地球 */
export const earthFitDistance = (aspect: number): number => {
  const halfHorizontal = Math.atan(Math.tan(HALF_VERTICAL) * aspect);
  const wide = MathUtils.clamp((aspect - 0.7) / 0.5, 0, 1);
  return Math.max(
    (1.22 + 0.08 * wide) / Math.sin(HALF_VERTICAL),
    (1.18 + 0.44 * wide) / Math.sin(halfHorizontal)
  );
};

/** 初始视角：基准城市在正面，略从赤道一侧看过去 */
export const homeView = (
  baseCity: { latitude: number; longitude: number } | null,
  /** 基准时区偏移（分钟）；没有基准城市时按它估个经度 */
  baseOffset: number
): { azimuth: number; elevation: number } => ({
  azimuth: baseCity?.longitude ?? baseOffset / 4,
  elevation: (baseCity?.latitude ?? 30) * 0.7,
});
