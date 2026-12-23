import type { Terrain } from './terrain';

/** 某一刻的岛。高度压成 16 位，一步在电脑上约 1 MB */
export interface Snapshot {
  size: number;
  heights: Uint16Array;
  rivers: Uint8Array;
  /** 捏过但还没淋过雨的地方；全部淋过后为 null */
  fresh: Uint8Array | null;
  /** 到这一刻为止落下的雨滴数 */
  drops: number;
  largestBasin: number;
}

const LOWEST = -0.5;
const RANGE = 1.75;

export const packHeights = (heights: Float32Array): Uint16Array => {
  const packed = new Uint16Array(heights.length);
  for (let i = 0; i < heights.length; i++) {
    const level = (heights[i] - LOWEST) / RANGE;
    packed[i] = Math.max(0, Math.min(65535, level * 65535 + 0.5));
  }
  return packed;
};

export const unpackHeights = (packed: Uint16Array): Float32Array => {
  const heights = new Float32Array(packed.length);
  for (let i = 0; i < packed.length; i++) {
    heights[i] = (packed[i] / 65535) * RANGE + LOWEST;
  }
  return heights;
};

export const toTerrain = (snapshot: Snapshot): Terrain => ({
  size: snapshot.size,
  heights: unpackHeights(snapshot.heights),
});

export interface History {
  snapshots: Snapshot[];
  index: number;
}

export const MAX_SNAPSHOTS = 60;

/**
 * 记下新的一步。停在过去时，从那里重新开始，后面的步骤丢弃。
 * 步数太多时隔一步删一步，但开头和最近几步都留着，仍能一直拖回最初。
 */
export const record = (history: History, snapshot: Snapshot): History => {
  let snapshots = [
    ...history.snapshots.slice(0, history.index + 1),
    snapshot,
  ];
  if (snapshots.length > MAX_SNAPSHOTS) {
    const recent = snapshots.length - 10;
    snapshots = snapshots.filter(
      (_, index) => index >= recent || index % 2 === 0
    );
  }
  return { snapshots, index: snapshots.length - 1 };
};
