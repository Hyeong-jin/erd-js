// 좁은 화면 메뉴의 열림 상태 전이 (SPEC-SITE-001 M4 내비게이션 마무리).
import { describe, expect, it } from 'vitest';
import { menuTransition } from '../src/nav-menu';

describe('mobile menu transitions', () => {
  it('the toggle button opens and closes the menu', () => {
    expect(menuTransition(false, 'toggle')).toEqual({ open: true, focusToggle: false });
    expect(menuTransition(true, 'toggle')).toEqual({ open: false, focusToggle: false });
  });

  it('Escape closes an open menu and returns focus to the toggle', () => {
    expect(menuTransition(true, 'escape')).toEqual({ open: false, focusToggle: true });
  });

  it('Escape on a closed menu does nothing to focus', () => {
    expect(menuTransition(false, 'escape')).toEqual({ open: false, focusToggle: false });
  });

  it('navigating closes the menu without moving focus to the toggle (the page takes focus)', () => {
    expect(menuTransition(true, 'navigate')).toEqual({ open: false, focusToggle: false });
    expect(menuTransition(false, 'navigate')).toEqual({ open: false, focusToggle: false });
  });
});
