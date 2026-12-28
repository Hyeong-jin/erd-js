import { describe, expect, it } from 'vitest';
import {
  applyClick,
  applyMarquee,
  applyPress,
  createSelection,
  elementOfTarget,
  type SelectedElement,
} from '../../src/interaction/selection.js';

// T-037 선택 (design.md §6.1·§8.1, REQ-ENG-013·021): 클릭·Shift 클릭·영역 선택, 선택한 순서 보관, getSelection.

const t = (id: string): SelectedElement => ({ kind: 'table', id });
const col = (tableId: string, id: string): SelectedElement => ({ kind: 'column', id, tableId });

describe('선택 목록', () => {
  it('선택한 순서를 지키고 같은 요소는 한 번만 담는다', () => {
    const s = createSelection();
    expect(s.add([t('a'), t('b')])).toBe(true);
    expect(s.add([t('b'), t('c')])).toBe(true);
    expect(s.ids()).toEqual(['a', 'b', 'c']);
    expect(s.add([t('a')])).toBe(false);
  });

  it('바뀌었을 때만 true를 돌려주고 판(version)을 올린다', () => {
    const s = createSelection();
    const v0 = s.version;
    expect(s.replace([t('a')])).toBe(true);
    expect(s.version).toBe(v0 + 1);
    expect(s.replace([t('a')])).toBe(false);
    expect(s.clear()).toBe(true);
    expect(s.clear()).toBe(false);
    expect(s.version).toBe(v0 + 2);
  });

  it('컬럼은 테이블 ID까지 같아야 같은 요소다', () => {
    const s = createSelection();
    s.add([col('t1', 'id'), col('t2', 'id')]);
    expect(s.items()).toHaveLength(2);
    expect(s.has(col('t1', 'id'))).toBe(true);
    expect(s.has({ kind: 'table', id: 'id' })).toBe(false);
  });

  it('remove·retain은 빠진 요소만 뺀다', () => {
    const s = createSelection();
    s.add([t('a'), t('b'), t('c')]);
    expect(s.remove(t('b'))).toBe(true);
    expect(s.remove(t('zz'))).toBe(false);
    expect(s.retain((e) => e.id !== 'c')).toBe(true);
    expect(s.retain(() => true)).toBe(false);
    expect(s.ids()).toEqual(['a']);
  });

  it('items()는 사본이라 고쳐도 선택이 바뀌지 않는다', () => {
    const s = createSelection();
    s.add([t('a')]);
    (s.items() as SelectedElement[]).push(t('x'));
    expect(s.ids()).toEqual(['a']);
  });
});

describe('누른 요소와 선택 요소', () => {
  it('포인터 대상 → 선택 요소(빈 곳은 null, 컬럼 행은 컬럼)', () => {
    expect(elementOfTarget({ kind: 'empty' })).toBeNull();
    expect(elementOfTarget({ kind: 'table', tableId: 'a' })).toEqual(t('a'));
    expect(elementOfTarget({ kind: 'column', tableId: 'a', columnId: 'c', zone: 'body' })).toEqual(
      col('a', 'c'),
    );
    expect(elementOfTarget({ kind: 'relationship', relationshipId: 'r' })).toEqual({
      kind: 'relationship',
      id: 'r',
    });
    expect(elementOfTarget({ kind: 'group', groupId: 'g' })).toEqual({ kind: 'group', id: 'g' });
  });
});

describe('클릭·Shift 클릭', () => {
  it('클릭: 누르면 그 요소만 선택하고, 놓아도 그 요소만', () => {
    const s = createSelection();
    s.replace([t('a'), t('b')]);
    const press = applyPress(s, t('c'), false);
    expect(s.ids()).toEqual(['c']);
    applyClick(s, t('c'), false, press);
    expect(s.ids()).toEqual(['c']);
  });

  it('이미 선택한 요소를 누르면 선택을 유지하고(여럿 끌기), 끌지 않고 놓으면 그 요소만 남긴다', () => {
    const s = createSelection();
    s.replace([t('a'), t('b')]);
    const press = applyPress(s, t('b'), false);
    expect(s.ids()).toEqual(['a', 'b']);
    applyClick(s, t('b'), false, press);
    expect(s.ids()).toEqual(['b']);
  });

  it('Shift 클릭: 없으면 끝에 더하고, 있으면 뺀다(선택 순서 유지)', () => {
    const s = createSelection();
    s.replace([t('a')]);
    let press = applyPress(s, t('b'), true);
    expect(s.ids()).toEqual(['a', 'b']);
    applyClick(s, t('b'), true, press);
    expect(s.ids()).toEqual(['a', 'b']);
    press = applyPress(s, t('a'), true);
    applyClick(s, t('a'), true, press);
    expect(s.ids()).toEqual(['b']);
  });

  it('빈 곳 클릭은 선택을 비우고, Shift 빈 곳 클릭은 그대로 둔다', () => {
    const s = createSelection();
    s.replace([t('a')]);
    applyClick(s, null, true, false);
    expect(s.ids()).toEqual(['a']);
    applyClick(s, null, false, false);
    expect(s.ids()).toEqual([]);
  });
});

describe('영역 선택', () => {
  it('더하기가 아니면 영역 결과로 바꾸고, 더하기면 없는 것만 끝에 더한다', () => {
    const s = createSelection();
    s.replace([t('x')]);
    applyMarquee(s, ['a', 'b'], false);
    expect(s.ids()).toEqual(['a', 'b']);
    applyMarquee(s, ['b', 'c'], true);
    expect(s.ids()).toEqual(['a', 'b', 'c']);
  });
});
