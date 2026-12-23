import React, { useMemo, useRef } from 'react';
import type { DateTime } from 'luxon';
import { MoonPhaseIcon } from '@components/common/MoonPhaseIcon';
import { TIME_CONSTANTS } from '@data/constants';
import { useElementWidth } from '@hooks/useElementWidth';
import { MathUtils } from '@utils/mathUtils';
import { MoonCalculator } from '@utils/moonCalculations';
import { visibleDays } from './timelineMath';

interface MoonYearProps {
  time: DateTime;
  anchor: DateTime;
  onChange: (millis: number) => void;
}

const DAY = 86_400_000;
const LIMIT = TIME_CONSTANTS.MAX_DAY_OFFSET;

/** 前后半年的每次新月和满月，方框是上方时间带所在的范围 */
export const MoonYear: React.FC<MoonYearProps> = ({
  time,
  anchor,
  onChange,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(rootRef);
  const pointer = useRef<{ startX: number; moved: boolean } | null>(null);

  const from = anchor.minus({ days: LIMIT }).toMillis();
  const span = LIMIT * 2 * DAY;
  const toX = (moment: number) => ((moment - from) / span) * width;

  const anchorDay = anchor.toISODate();
  const { moons, months } = useMemo(() => {
    const first = anchor.minus({ days: LIMIT });
    return {
      moons: MoonCalculator.findPhases(first, LIMIT * 2),
      months: Array.from({ length: 13 }, (_, index) =>
        first.startOf('month').plus({ months: index, days: 14 })
      ),
    };
    // 同一天内不变
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorDay, anchor.zoneName]);

  const narrow = width < 480;
  const moveTo = (clientX: number, snap: number) => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect || width === 0) return;
    const x = clientX - rect.left;
    const nearest = moons
      .map(moon => ({
        moon,
        distance: Math.abs(toX(moon.time.toMillis()) - x),
      }))
      .sort((a, b) => a.distance - b.distance)[0];
    onChange(
      nearest && nearest.distance <= snap
        ? nearest.moon.time.toMillis()
        : from + (x / width) * span
    );
  };

  const halfWindow = (visibleDays(width) / 2) * DAY;
  const left = MathUtils.clamp(toX(time.toMillis() - halfWindow), 0, width);
  const right = MathUtils.clamp(toX(time.toMillis() + halfWindow), 0, width);

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label="前后半年的新月和满月，点击跳转"
      className="relative h-[52px] select-none touch-pan-y cursor-pointer"
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = { startX: event.clientX, moved: false };
      }}
      onPointerMove={event => {
        if (!pointer.current) return;
        if (Math.abs(event.clientX - pointer.current.startX) > 3) {
          pointer.current.moved = true;
        }
        if (pointer.current.moved) moveTo(event.clientX, 3);
      }}
      onPointerUp={event => {
        if (pointer.current && !pointer.current.moved) {
          moveTo(event.clientX, 16);
        }
        pointer.current = null;
      }}
      onPointerCancel={() => {
        pointer.current = null;
      }}
    >
      <div className="absolute inset-x-0 top-0.5 h-[34px] rounded-lg bg-slate-800 dark:bg-slate-900" />
      {width > 0 && (
        <>
          {moons.map(({ id, label, time: moment }) => (
            <span
              key={moment.toMillis()}
              title={`${label} ${moment.toFormat('M月d日 HH:mm')}`}
              className="absolute top-[19px] -translate-x-1/2 -translate-y-1/2"
              style={{ left: toX(moment.toMillis()) }}
            >
              <MoonPhaseIcon
                elongation={id === 'full' ? 180 : 0}
                className={
                  narrow
                    ? 'w-[11px] h-[11px]'
                    : id === 'full'
                      ? 'w-[18px] h-[18px]'
                      : 'w-3.5 h-3.5'
                }
              />
            </span>
          ))}
          {months.map(month => {
            const x = toX(month.toMillis());
            if (x < 14 || x > width - 14) return null;
            if (narrow && month.month % 2 === 0) return null;
            return (
              <span
                key={month.toMillis()}
                className="absolute top-[38px] -translate-x-1/2 text-[11px] leading-[14px]
                           text-gray-500 dark:text-gray-400"
                style={{ left: x }}
              >
                {month.month}月
              </span>
            );
          })}
          <span
            className="absolute top-0.5 h-[34px] w-0.5 -translate-x-1/2 bg-emerald-400"
            style={{ left: toX(anchor.toMillis()) }}
          />
          <span
            className="absolute top-0 h-[37px] rounded-md border-[1.5px] border-white bg-white/10
                       shadow-[0_0_0_1px_rgba(0,0,0,.4)]"
            style={{ left, width: right - left }}
          />
        </>
      )}
    </div>
  );
};
