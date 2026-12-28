// 좁은 화면 메뉴의 열림 상태 전이. 단추·Escape·페이지 이동이 같은 규칙을 쓴다(layout.ts가 DOM에 옮긴다).

export type MenuEvent = 'toggle' | 'escape' | 'navigate';

export interface MenuTransition {
  readonly open: boolean;
  /** 메뉴 단추로 초점을 돌려야 하는가(Escape로 닫을 때: 초점이 사라진 링크 위에 남지 않게) */
  readonly focusToggle: boolean;
}

export function menuTransition(open: boolean, event: MenuEvent): MenuTransition {
  switch (event) {
    case 'toggle':
      return { open: !open, focusToggle: false };
    case 'escape':
      return { open: false, focusToggle: open };
    case 'navigate':
      // 새 페이지가 초점을 가져간다(page-focus.ts)
      return { open: false, focusToggle: false };
  }
}
