import { describe, expect, it } from 'vitest';
import {
  movePicked,
  pickedIds,
  sanitizePick,
  togglePicked,
  unorderPicked,
} from './comparePick';

const ALL = ['la', 'chicago', 'london', 'tokyo'];

describe('对比城市的选择', () => {
  it('没挑过时显示全部，新加的城市也会出现', () => {
    expect(pickedIds(ALL, null)).toEqual(ALL);
    expect(pickedIds([...ALL, 'sydney'], null)).toContain('sydney');
  });

  it('去掉再加回来，位置仍按默认顺序，全选后回到没挑过', () => {
    const without = togglePicked(ALL, null, 'chicago');
    expect(pickedIds(ALL, without)).toEqual(['la', 'london', 'tokyo']);
    expect(togglePicked(ALL, without, 'chicago')).toBeNull();
  });

  it('没排过顺序时，换基准城市后新的基准在最前', () => {
    const pick = togglePicked(ALL, null, 'chicago');
    const sorted = ['tokyo', 'la', 'chicago', 'london'];
    expect(pickedIds(sorted, pick)).toEqual(['tokyo', 'la', 'london']);
  });

  it('自己排的顺序会保留，之后加的城市排在最后', () => {
    let pick = movePicked(ALL, null, 'tokyo', -1);
    expect(pickedIds(ALL, pick)).toEqual(['la', 'chicago', 'tokyo', 'london']);
    pick = togglePicked(ALL, pick, 'la');
    pick = togglePicked(ALL, pick, 'la');
    expect(pickedIds(ALL, pick)).toEqual(['chicago', 'tokyo', 'london', 'la']);
    expect(unorderPicked(ALL, pick)).toBeNull();
  });

  it('到头了不能再移，最后一个不能去掉', () => {
    expect(movePicked(ALL, null, 'la', -1)).toBeNull();
    expect(movePicked(ALL, null, 'tokyo', 1)).toBeNull();
    const only = { ids: ['la'], manual: false };
    expect(togglePicked(ALL, only, 'la')).toBe(only);
  });

  it('从列表里删掉的城市跟着消失，全删光时显示全部', () => {
    const pick = { ids: ['paris', 'tokyo'], manual: true };
    expect(pickedIds(ALL, pick)).toEqual(['tokyo']);
    expect(pickedIds(ALL, { ids: ['paris'], manual: true })).toEqual(ALL);
  });

  it('坏数据当作没挑过', () => {
    expect(sanitizePick(undefined)).toBeNull();
    expect(sanitizePick({ ids: 'la' })).toBeNull();
    expect(sanitizePick({ ids: [3] })).toBeNull();
    expect(sanitizePick({ ids: ['la', 'la', 3] })).toEqual({
      ids: ['la'],
      manual: false,
    });
  });
});
