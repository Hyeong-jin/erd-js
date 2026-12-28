import { describe, expect, it } from 'vitest';
import { deleteCommands, matchShortcut, type KeyInput } from '../../src/interaction/shortcuts.js';

// T-043 단축키 (design.md §6.3, REQ-ENG-015). 키 입력 → 동작 이름(순수 계산), 선택 삭제 명령 목록.

const k = (key: string, extra: Partial<KeyInput> = {}): KeyInput => ({ key, ...extra });

describe('단축키 판별', () => {
  it('Delete·Backspace는 선택 삭제', () => {
    expect(matchShortcut(k('Delete'), false)).toEqual({ action: 'delete' });
    expect(matchShortcut(k('Backspace'), true)).toEqual({ action: 'delete' });
  });

  it('Mod는 macOS에서 Cmd, 그 밖에서 Ctrl이다: Mod+Z 실행 취소, Mod+Shift+Z 다시 실행', () => {
    expect(matchShortcut(k('z', { meta: true }), true)).toEqual({ action: 'undo' });
    expect(matchShortcut(k('z', { ctrl: true }), false)).toEqual({ action: 'undo' });
    expect(matchShortcut(k('Z', { meta: true, shift: true }), true)).toEqual({ action: 'redo' });
    expect(matchShortcut(k('Z', { ctrl: true, shift: true }), false)).toEqual({ action: 'redo' });
    // 플랫폼과 다른 수식 키는 Mod가 아니다
    expect(matchShortcut(k('z', { ctrl: true }), true)).toBeNull();
    expect(matchShortcut(k('z', { meta: true }), false)).toBeNull();
  });

  it('Ctrl+Y는 어느 플랫폼에서나 다시 실행', () => {
    expect(matchShortcut(k('y', { ctrl: true }), false)).toEqual({ action: 'redo' });
    expect(matchShortcut(k('y', { ctrl: true }), true)).toEqual({ action: 'redo' });
  });

  it('Mod+A는 전체 선택', () => {
    expect(matchShortcut(k('a', { meta: true }), true)).toEqual({ action: 'selectAll' });
    expect(matchShortcut(k('A', { ctrl: true }), false)).toEqual({ action: 'selectAll' });
  });

  it('방향키 1px, Shift+방향키 10px', () => {
    expect(matchShortcut(k('ArrowRight'), false)).toEqual({ action: 'move', dx: 1, dy: 0 });
    expect(matchShortcut(k('ArrowLeft'), false)).toEqual({ action: 'move', dx: -1, dy: 0 });
    expect(matchShortcut(k('ArrowUp', { shift: true }), false)).toEqual({
      action: 'move',
      dx: 0,
      dy: -10,
    });
    expect(matchShortcut(k('ArrowDown', { shift: true }), false)).toEqual({
      action: 'move',
      dx: 0,
      dy: 10,
    });
  });

  it('Tab·Shift+Tab·Enter·Escape는 초점 동작', () => {
    expect(matchShortcut(k('Tab'), false)).toEqual({ action: 'tab', backwards: false });
    expect(matchShortcut(k('Tab', { shift: true }), false)).toEqual({
      action: 'tab',
      backwards: true,
    });
    expect(matchShortcut(k('Enter'), false)).toEqual({ action: 'enter' });
    expect(matchShortcut(k('Escape'), false)).toEqual({ action: 'escape' });
  });

  it('F6·Shift+F6, Mod+C·Mod+V(시스템 클립보드 이벤트가 맡음), Alt 조합, 다른 키는 단축키가 아니다', () => {
    expect(matchShortcut(k('F6'), false)).toBeNull();
    expect(matchShortcut(k('F6', { shift: true }), false)).toBeNull();
    expect(matchShortcut(k('c', { meta: true }), true)).toBeNull();
    expect(matchShortcut(k('v', { ctrl: true }), false)).toBeNull();
    expect(matchShortcut(k('ArrowRight', { alt: true }), false)).toBeNull();
    expect(matchShortcut(k('Tab', { ctrl: true }), false)).toBeNull();
    expect(matchShortcut(k('Delete', { meta: true }), true)).toBeNull();
    expect(matchShortcut(k('ArrowRight', { meta: true }), true)).toBeNull();
    // X는 글자 도구 키다(SPEC-CANVAS-001 design.md §4.7). 도구 키가 아닌 글자 키로 본다
    expect(matchShortcut(k('q'), false)).toBeNull();
    expect(matchShortcut(k('a'), false)).toBeNull();
  });
});

describe('선택 삭제 명령', () => {
  it('관계 → 컬럼 → 테이블 → 그룹 순서. 선택한 테이블의 컬럼은 따로 지우지 않는다', () => {
    expect(
      deleteCommands([
        { kind: 'table', id: 'T2' },
        { kind: 'column', id: 'T2.t1_id', tableId: 'T2' },
        { kind: 'column', id: 'c2', tableId: 'T1' },
        { kind: 'group', id: 'g' },
        { kind: 'relationship', id: 'r2' },
      ]),
    ).toEqual([
      { type: 'removeRelationship', relationshipId: 'r2' },
      { type: 'removeColumn', tableId: 'T1', columnId: 'c2' },
      { type: 'removeTable', tableId: 'T2' },
      { type: 'removeGroup', groupId: 'g' },
    ]);
  });

  it('선택이 없으면 빈 목록', () => {
    expect(deleteCommands([])).toEqual([]);
  });
});
