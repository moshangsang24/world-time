import React from 'react';
import type { DateTime } from 'luxon';
import type { ClockStyle } from './config';

/** 都用系统自带字体，不额外下载 */
const FONTS: Record<
  Exclude<ClockStyle, 'analog' | 'none'>,
  React.CSSProperties
> = {
  thin: { fontWeight: 200, letterSpacing: '-0.02em' },
  bold: { fontWeight: 800, letterSpacing: '-0.05em' },
  serif: {
    fontWeight: 400,
    letterSpacing: '-0.01em',
    fontFamily: "ui-serif, 'New York', Georgia, 'Times New Roman', serif",
  },
  mono: {
    fontWeight: 300,
    fontFamily:
      "ui-monospace, 'SF Mono', Menlo, 'Cascadia Mono', Consolas, monospace",
  },
};

interface AmbientClockProps {
  time: DateTime;
  style: ClockStyle;
  seconds: boolean;
  /** 数字的字号（像素） */
  size: number;
}

export const AmbientClock: React.FC<AmbientClockProps> = ({
  time,
  style,
  seconds,
  size,
}) => {
  if (style === 'none') return null;
  if (style === 'analog') {
    return <Face time={time} seconds={seconds} size={size * 2.3} />;
  }
  return (
    <div
      className="tabular-nums whitespace-nowrap"
      style={{
        ...FONTS[style],
        fontSize: seconds ? size * 0.8 : size,
        lineHeight: 1,
      }}
    >
      {time.toFormat(seconds ? 'HH:mm:ss' : 'HH:mm')}
    </div>
  );
};

const Face: React.FC<{ time: DateTime; seconds: boolean; size: number }> = ({
  time,
  seconds,
  size,
}) => {
  const minute = time.minute + time.second / 60;
  const hand = (length: number, width: number, angle: number) => (
    <path
      d={`M0 0V-${length}`}
      strokeWidth={width}
      transform={`rotate(${angle})`}
    />
  );
  return (
    <svg
      role="img"
      aria-label={time.toFormat('HH:mm')}
      viewBox="-100 -100 200 200"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
    >
      {Array.from({ length: 12 }, (_, index) => (
        <path
          key={index}
          d={`M0 -94V-${index % 3 ? 88 : 80}`}
          strokeWidth={index % 3 ? 1.5 : 3}
          transform={`rotate(${index * 30})`}
        />
      ))}
      {hand(50, 5, ((time.hour % 12) + minute / 60) * 30)}
      {hand(76, 3, minute * 6)}
      {seconds && (
        <g className="text-amber-300" stroke="currentColor">
          {hand(82, 1.2, time.second * 6)}
        </g>
      )}
      <circle r={4} fill="currentColor" stroke="none" />
    </svg>
  );
};
