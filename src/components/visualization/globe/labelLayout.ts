export type LabelSide = 'right' | 'left' | 'top' | 'bottom';

export interface LabelItem {
  id: string;
  x: number; // 锚点（城市圆点）的屏幕坐标
  y: number;
  width: number;
  height: number;
  priority: number; // 越大越先占位
  required?: boolean; // 放不下也要显示
  gap?: number; // 标签离锚点多远；锚点本身是个大物体（月球）时要加大
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 标签与圆点的间距 */
const GAP = 10;
/** 锚点物体的半径比标签间距小多少 */
const DOT_MARGIN = 5;
const SIDES: LabelSide[] = ['right', 'left', 'top', 'bottom'];

/** 标签左上角相对锚点的偏移 */
export const labelOffset = (
  side: LabelSide,
  width: number,
  height: number,
  gap = GAP
): { x: number; y: number } => {
  switch (side) {
    case 'left':
      return { x: -gap - width, y: -height / 2 };
    case 'top':
      return { x: -width / 2, y: -gap - height };
    case 'bottom':
      return { x: -width / 2, y: gap };
    default:
      return { x: gap, y: -height / 2 };
  }
};

const toRect = (item: LabelItem, side: LabelSide): Rect => {
  const offset = labelOffset(side, item.width, item.height, item.gap);
  const left = item.x + offset.x;
  const top = item.y + offset.y;
  return { left, top, right: left + item.width, bottom: top + item.height };
};

const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * 给每个标签选一个方向，避免互相重叠、压住别的城市圆点或超出画面。
 * 按优先级依次占位；优先沿用上一次的方向，转动地球时标签不会来回跳。
 * 返回结果里没有的标签表示放不下，只显示圆点。
 */
export const layoutLabels = (
  items: LabelItem[],
  bounds: { width: number; height: number },
  previous: ReadonlyMap<string, LabelSide> = new Map()
): Map<string, LabelSide> => {
  const placed = new Map<string, LabelSide>();
  const occupied: Rect[] = [];

  const sorted = [...items].sort(
    (a, b) =>
      Number(b.required ?? false) - Number(a.required ?? false) ||
      b.priority - a.priority
  );

  for (const item of sorted) {
    const preferred = previous.get(item.id);
    const candidates = preferred
      ? [preferred, ...SIDES.filter(side => side !== preferred)]
      : SIDES;

    const side = candidates.find(candidate => {
      const rect = toRect(item, candidate);
      const inside =
        rect.left >= 0 &&
        rect.top >= 0 &&
        rect.right <= bounds.width &&
        rect.bottom <= bounds.height;
      if (!inside || occupied.some(other => overlaps(rect, other))) {
        return false;
      }
      return !items.some(other => {
        const radius = (other.gap ?? GAP) - DOT_MARGIN;
        return (
          other.id !== item.id &&
          overlaps(rect, {
            left: other.x - radius,
            top: other.y - radius,
            right: other.x + radius,
            bottom: other.y + radius,
          })
        );
      });
    });

    const finalSide = side ?? (item.required ? candidates[0] : undefined);
    if (finalSide) {
      placed.set(item.id, finalSide);
      occupied.push(toRect(item, finalSide));
    }
  }

  return placed;
};
