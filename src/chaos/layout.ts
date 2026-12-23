import type { Stage } from './experiments/types';

export type LabTab = 'pendulum' | 'bodies' | 'magnets' | 'lorenz';

const SIDE_WIDTH: Record<LabTab, number> = {
  pendulum: 350,
  bodies: 236,
  magnets: 236,
  lorenz: 236,
};

/** 去掉标题、侧栏和底部面板后，实验画在哪里 */
export const stageFor = (
  tab: LabTab,
  width: number,
  height: number
): Stage => {
  let area: { left: number; right: number; top: number; bottom: number };
  if (height <= 500) {
    // 手机横屏
    area = { left: 16, right: 16, top: 48, bottom: 72 };
    if (tab !== 'lorenz') area.right = 176;
  } else if (width < 768) {
    area = {
      left: 12,
      right: 12,
      top: tab === 'pendulum' ? 140 : 158,
      bottom: 274,
    };
  } else {
    area = {
      left: 24,
      right: SIDE_WIDTH[tab] + 40,
      top: tab === 'magnets' ? 78 : 66,
      bottom: tab === 'magnets' ? 192 : 184,
    };
  }
  const innerWidth = width - area.left - area.right;
  const innerHeight = height - area.top - area.bottom;
  return {
    cx: area.left + innerWidth / 2,
    cy: area.top + innerHeight / 2,
    radius: Math.max(60, Math.min(innerWidth, innerHeight) / 2),
    halfWidth: innerWidth / 2,
    halfHeight: innerHeight / 2,
  };
};
