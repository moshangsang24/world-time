/** 一次运行：能推进，也能读出用来比较的位置 */
export interface Probe {
  advance: (duration: number) => void;
  position: () => number[];
}

export interface DivergenceCurve {
  /** 起点比滑块所选再准多少倍 */
  refinement: number;
  /** [时刻, 差距的常用对数]；差距以整个系统的大小为 1 */
  points: Array<[number, number]>;
  /** 从什么时候起看得出差别；整段都看不出时为 null */
  visibleAt: number | null;
}

/** 差到系统大小的两成，肉眼就看得出了 */
export const VISIBLE = Math.log10(0.2);
const FLOOR = 1e-13;
const SAMPLES = 400;
export const REFINEMENTS = [1, 100, 10_000];

/** 两条轨迹交叉时差距会短暂变小，取前后一小段的最大值，看趋势更清楚 */
const envelope = (values: number[], reach: number): number[] =>
  values.map((_, index) =>
    Math.max(
      ...values.slice(Math.max(0, index - reach), index + reach + 1)
    )
  );

export const divergenceCurve = (
  createProbe: (offset: number) => Probe,
  offset: number,
  refinement: number,
  span: number,
  scale: number
): DivergenceCurve => {
  const reference = createProbe(0);
  const shifted = createProbe(offset / refinement);
  const interval = span / SAMPLES;
  const gaps: number[] = [];
  for (let i = 0; i <= SAMPLES; i++) {
    if (i > 0) {
      reference.advance(interval);
      shifted.advance(interval);
    }
    const from = reference.position();
    const to = shifted.position();
    const gap = Math.hypot(...from.map((value, axis) => value - to[axis]));
    gaps.push(Math.log10(gap / scale + FLOOR));
  }
  const smooth = envelope(gaps, 3);
  const first = gaps.findIndex(gap => gap >= VISIBLE);
  return {
    refinement,
    points: smooth.map((gap, i) => [i * interval, gap]),
    visibleAt: first < 0 ? null : first * interval,
  };
};
