/** 对比城市里用户自己挑的几个；null 表示没挑过，显示全部 */
export interface ComparePick {
  ids: string[];
  /** 用户排过顺序；没排过时跟着默认顺序（基准在前，其余按时区） */
  manual: boolean;
}

/** 要显示的城市，按显示顺序。sorted 是列表里的全部城市，按默认顺序 */
export const pickedIds = (
  sorted: readonly string[],
  pick: ComparePick | null
): string[] => {
  if (!pick) return [...sorted];
  const ids = pick.manual
    ? pick.ids.filter(id => sorted.includes(id))
    : sorted.filter(id => pick.ids.includes(id));
  // 挑过的城市后来都从列表里删掉了
  return ids.length > 0 ? ids : [...sorted];
};

/** 挑回全部又没排过顺序时回到 null，这样以后新加的城市也会出现 */
const simplify = (
  sorted: readonly string[],
  pick: ComparePick
): ComparePick | null =>
  !pick.manual && pick.ids.length === sorted.length ? null : pick;

/** 显示或去掉一个城市；至少留一个 */
export const togglePicked = (
  sorted: readonly string[],
  pick: ComparePick | null,
  id: string
): ComparePick | null => {
  const shown = pickedIds(sorted, pick);
  const ids = shown.includes(id)
    ? shown.filter(item => item !== id)
    : [...shown, id];
  if (ids.length === 0) return pick;
  return simplify(sorted, { ids, manual: pick?.manual ?? false });
};

/** 上移（-1）或下移（1）一行 */
export const movePicked = (
  sorted: readonly string[],
  pick: ComparePick | null,
  id: string,
  step: -1 | 1
): ComparePick | null => {
  const ids = pickedIds(sorted, pick);
  const from = ids.indexOf(id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= ids.length) return pick;
  [ids[from], ids[to]] = [ids[to], ids[from]];
  return { ids, manual: true };
};

/** 放弃自己排的顺序 */
export const unorderPicked = (
  sorted: readonly string[],
  pick: ComparePick | null
): ComparePick | null =>
  pick && simplify(sorted, { ids: pickedIds(sorted, pick), manual: false });

/** 浏览器里存的数据可能被改坏 */
export const sanitizePick = (value: unknown): ComparePick | null => {
  const { ids, manual } = (value ?? {}) as Partial<ComparePick>;
  if (!Array.isArray(ids)) return null;
  const valid = [...new Set(ids.filter(id => typeof id === 'string'))];
  return valid.length > 0 ? { ids: valid, manual: manual === true } : null;
};
