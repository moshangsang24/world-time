import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { CityTimeData } from '@/types/time';
import {
  movePicked,
  pickedIds,
  togglePicked,
  unorderPicked,
  type ComparePick,
} from './comparePick';

interface ComparePickerProps {
  /** 列表里的全部城市，按默认顺序 */
  cities: CityTimeData[];
  baseCityId: string | null;
  pick: ComparePick | null;
  onChange: (pick: ComparePick | null) => void;
  /** 打开它的按钮，弹窗贴着它 */
  anchor: HTMLElement;
  onClose: () => void;
}

const MARGIN = 8;

/** 挑哪几个城市来对比、排成什么顺序 */
export const ComparePicker: React.FC<ComparePickerProps> = ({
  cities,
  baseCityId,
  pick,
  onChange,
  anchor,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<React.CSSProperties>({
    visibility: 'hidden',
  });

  const sorted = cities.map(city => city.id);
  const shown = pickedIds(sorted, pick);
  // 排过顺序时，选中的按自己的顺序在前；没排过时原地勾选，不跳来跳去
  const order = pick?.manual
    ? [...shown, ...sorted.filter(id => !shown.includes(id))]
    : sorted;

  // 时间条自己会裁掉超出的部分，所以挂到 body 上，按按钮的位置摆
  useLayoutEffect(() => {
    const place = () => {
      const button = anchor.getBoundingClientRect();
      const width = panelRef.current?.offsetWidth ?? 288;
      const rightmost = window.innerWidth - width - MARGIN;
      setPosition({
        left: Math.max(MARGIN, Math.min(rightmost, button.right - width)),
        bottom: window.innerHeight - button.top + MARGIN,
        maxHeight: button.top - MARGIN * 2,
      });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor]);

  useEffect(() => {
    panelRef.current?.focus();
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || anchor.contains(target)) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // 只关弹窗，不要连全屏一起退出
      event.stopPropagation();
      onClose();
      anchor.focus();
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [anchor, onClose]);

  const linkClass =
    'text-xs text-primary-600 hover:underline disabled:text-gray-400 disabled:no-underline ' +
    'dark:text-primary-300 dark:disabled:text-gray-500';
  const arrowClass =
    'grid h-8 w-8 place-items-center rounded text-gray-500 hover:bg-gray-200 hover:text-gray-900 ' +
    'disabled:pointer-events-none disabled:opacity-25 dark:text-gray-400 dark:hover:bg-gray-600 dark:hover:text-white';

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label="选择对比的城市"
      tabIndex={-1}
      style={position}
      className="fixed z-50 flex w-72 max-w-[calc(100vw-16px)] flex-col rounded-xl border border-gray-200 bg-white
                 shadow-xl outline-none dark:border-gray-600 dark:bg-gray-800"
    >
      <div className="flex items-center gap-3 border-b border-gray-100 px-3 py-2 dark:border-gray-700">
        <span className="mr-auto text-sm font-medium text-gray-900 dark:text-white">
          对比 {shown.length} 个城市
        </span>
        <button
          type="button"
          disabled={!pick?.manual}
          onClick={() => onChange(unorderPicked(sorted, pick))}
          className={linkClass}
        >
          按时区排
        </button>
        <button
          type="button"
          disabled={shown.length === sorted.length}
          onClick={() => onChange(null)}
          className={linkClass}
        >
          全选
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭"
          className="text-gray-400 hover:text-gray-700 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <ul className="max-h-80 min-h-0 overflow-y-auto overscroll-contain p-1.5">
        {order.map(id => {
          const city = cities.find(item => item.id === id)!;
          const row = shown.indexOf(id);
          const isShown = row >= 0;
          const isLast = isShown && shown.length === 1;
          return (
            <li key={id} className="flex items-center rounded-lg pr-1 hover:bg-gray-100 dark:hover:bg-gray-700/60">
              <label
                className={`flex min-w-0 flex-1 items-center gap-2.5 px-2 py-2 text-sm ${
                  isLast ? '' : 'cursor-pointer'
                }`}
                title={isLast ? '至少留一个城市' : undefined}
              >
                <input
                  type="checkbox"
                  checked={isShown}
                  disabled={isLast}
                  onChange={() => onChange(togglePicked(sorted, pick, id))}
                  className="h-4 w-4 flex-shrink-0 accent-primary-500"
                />
                <span
                  className={`truncate ${
                    isShown
                      ? 'text-gray-900 dark:text-white'
                      : 'text-gray-500 dark:text-gray-400'
                  }`}
                >
                  {city.name}
                </span>
                <span className="ml-auto whitespace-nowrap text-xs tabular-nums text-gray-500 dark:text-gray-400">
                  {id === baseCityId
                    ? '基准'
                    : `UTC${city.currentTime.toFormat('Z')}`}
                </span>
              </label>
              {([-1, 1] as const).map(step => (
                <button
                  key={step}
                  type="button"
                  disabled={
                    !isShown || row + step < 0 || row + step >= shown.length
                  }
                  onClick={() => onChange(movePicked(sorted, pick, id, step))}
                  aria-label={`${city.name}${step < 0 ? '上移' : '下移'}`}
                  className={arrowClass}
                >
                  {step < 0 ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>
              ))}
            </li>
          );
        })}
      </ul>
    </div>,
    document.body
  );
};
