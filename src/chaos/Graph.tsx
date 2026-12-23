import React, { useMemo, useRef } from 'react';
import { useElementWidth } from '@hooks/useElementWidth';
import { VISIBLE, type DivergenceCurve } from './core/divergence';

const HEIGHT = 116;
const TOP = 30;
const BOTTOM = 18;
/** 纵轴是差距的常用对数，这是最上端 */
const HIGHEST = 0.15;
const REFINED_NAMES: Record<number, string> = {
  100: '再准 100 倍',
  10000: '再准 1 万倍',
};

const LEVEL_NAMES = [
  '一样大',
  '十分之一',
  '百分之一',
  '千分之一',
  '万分之一',
  '十万分之一',
  '百万分之一',
  '千万分之一',
  '亿分之一',
  '十亿分之一',
  '百亿分之一',
];
const DEEPEST = 1 - LEVEL_NAMES.length;

/** 整段时间都看不出差别时，是差距没怎么长，还是仍在一路拉大 */
const isGrowing = ({ points }: DivergenceCurve): boolean =>
  points[points.length - 1][1] - points[0][1] > 2.5;

const niceStep = (span: number) =>
  span > 40 ? 10 : span > 16 ? 5 : span > 8 ? 2 : 1;

interface GraphProps {
  curves: DivergenceCurve[];
  /** 播放到第几秒 */
  seconds: number;
  /** 实验时间 ÷ speed = 播放秒数 */
  speed: number;
}

/** 分歧曲线：差距每涨一格是 10 倍，几乎是条直线，所以多准 100 倍只换来固定的几秒 */
export const Graph: React.FC<GraphProps> = ({ curves, seconds, speed }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(rootRef);
  const labelled = width > 420;
  const left = labelled ? 74 : 4;
  const right = 8;

  const { span, lowest, paths, marks } = useMemo(() => {
    const full = curves[0]
      ? curves[0].points[curves[0].points.length - 1][0] / speed
      : 20;
    const last = Math.max(
      0,
      ...curves.map(curve => (curve.visibleAt ?? 0) / speed)
    );
    const allVisible = curves.every(curve => curve.visibleAt !== null);
    const span = allVisible
      ? Math.min(full, Math.max(8, Math.ceil(last * 1.35)))
      : full;
    // 最准的那条从哪里起步，纵轴就从那里开始
    const lowest = Math.max(
      DEEPEST,
      Math.min(-3, ...curves.map(({ points }) => Math.floor(points[0][1])))
    );
    const x = (time: number) =>
      left + (time / speed / span) * (width - left - right);
    const y = (level: number) =>
      TOP +
      ((HIGHEST - Math.max(lowest, Math.min(HIGHEST, level))) /
        (HIGHEST - lowest)) *
        (HEIGHT - TOP - BOTTOM);
    return {
      span,
      lowest,
      paths: curves.map(({ refinement, points }) => ({
        refinement,
        d: points
          .filter(([time]) => time / speed <= span)
          .map(
            ([time, level], index) =>
              `${index ? 'L' : 'M'}${x(time).toFixed(1)},${y(level).toFixed(1)}`
          )
          .join(''),
      })),
      marks: curves.flatMap(({ refinement, visibleAt }) =>
        visibleAt === null || visibleAt / speed > span
          ? []
          : [{ refinement, x: x(visibleAt) }]
      ),
    };
  }, [curves, speed, width, left]);

  const threshold =
    TOP +
    ((HIGHEST - VISIBLE) / (HIGHEST - lowest)) * (HEIGHT - TOP - BOTTOM);
  const cursor =
    left + (Math.min(seconds, span) / span) * (width - left - right);
  const tick = niceStep(span);

  const visibleAt = curves[0]?.visibleAt;
  const caption =
    curves.length === 0
      ? '正在算……'
      : visibleAt == null
        ? isGrowing(curves[0])
          ? `${Math.round(span)} 秒内还看不出，但差距一直在拉大`
          : `${Math.round(span)} 秒后差距也没怎么变大：从这里出发不混沌`
        : `第 ${(visibleAt / speed).toFixed(1)} 秒起看得出差别`;

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1 short:hidden">
      <div className="absolute inset-x-0 top-0 flex justify-between gap-3 whitespace-nowrap text-xs">
        <span className="text-slate-400">两次结果差多远</span>
        <span className="truncate text-sky-300">{caption}</span>
      </div>
      {width > 0 && (
        <svg
          role="img"
          aria-label={`两次结果差多远：${caption}`}
          width={width}
          height={HEIGHT}
          className="block overflow-visible text-[11px]"
        >
          <line
            x1={left}
            x2={width - right}
            y1={threshold}
            y2={threshold}
            strokeDasharray="3 4"
            className="stroke-white/25"
          />
          {labelled && (
            <g textAnchor="end">
              <text x={left - 8} y={threshold + 4} className="fill-slate-300">
                看得出
              </text>
              <text x={left - 8} y={HEIGHT - BOTTOM} className="fill-slate-500">
                {LEVEL_NAMES[-lowest]}
              </text>
            </g>
          )}
          {[...paths].reverse().map(({ refinement, d }) => (
            <path
              key={refinement}
              d={d}
              fill="none"
              strokeLinejoin="round"
              strokeWidth={refinement === 1 ? 2.2 : 1.4}
              className={
                refinement === 1 ? 'stroke-sky-300' : 'stroke-slate-500'
              }
            />
          ))}
          {marks.map(({ refinement, x }, index) => (
            <g key={refinement}>
              <circle
                cx={x}
                cy={threshold}
                r={refinement === 1 ? 4 : 3}
                className={
                  refinement === 1 ? 'fill-sky-300' : 'fill-slate-400'
                }
              />
              {/* 离前一个太近时不写字，免得叠在一起 */}
              {labelled &&
                refinement > 1 &&
                (index < 2 || x - marks[index - 1].x > 72) && (
                <text
                  x={x}
                  y={TOP - 5}
                  textAnchor="middle"
                  className="fill-slate-400"
                >
                  {REFINED_NAMES[refinement]}
                </text>
              )}
            </g>
          ))}
          {Array.from({ length: Math.floor(span / tick) + 1 }, (_, index) => {
            const at = index * tick;
            return (
              <text
                key={at}
                x={left + (at / span) * (width - left - right)}
                y={HEIGHT - 3}
                textAnchor="middle"
                className="fill-slate-500"
              >
                {index === 0 ? '0' : `${at} 秒`}
              </text>
            );
          })}
          <line
            x1={cursor}
            x2={cursor}
            y1={TOP - 4}
            y2={HEIGHT - BOTTOM}
            className="stroke-white/70"
          />
        </svg>
      )}
    </div>
  );
};
