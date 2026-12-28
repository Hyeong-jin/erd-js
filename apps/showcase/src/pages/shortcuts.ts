// 단축키 표: 엔진의 기본 키 표(DEFAULT_KEYMAP)를 그대로 읽어 그린다. 다섯 곳 넘게 흩어진 설명을 이 한 표로 모은다.
import { DEFAULT_KEYMAP, type KeyAction } from '@erd-js/core';
import { createPageHead } from '../components/page-head';
import type { PageModule } from '../page';

type Group = 'edit' | 'move' | 'view' | 'column' | 'tool' | 'layout';

const ACTIONS: Readonly<Record<KeyAction, readonly [Group, string, string]>> = {
  undo: ['edit', '실행 취소', 'Undo'],
  redo: ['edit', '다시 실행', 'Redo'],
  selectAll: ['edit', '모두 고르기', 'Select all'],
  delete: ['edit', '지우기', 'Delete'],
  enter: ['edit', '안으로 들어가기·편집', 'Go in / edit'],
  escape: ['edit', '밖으로 나오기·취소', 'Go out / cancel'],
  contextMenu: ['edit', '캔버스 메뉴', 'Canvas menu'],
  connect: ['edit', '관계 만들기 목록', 'Create relationship list'],
  moveLeft: ['move', '왼쪽으로', 'Move left'],
  moveRight: ['move', '오른쪽으로', 'Move right'],
  moveUp: ['move', '위로', 'Move up'],
  moveDown: ['move', '아래로', 'Move down'],
  moveLeftFar: ['move', '왼쪽으로 크게', 'Move left far'],
  moveRightFar: ['move', '오른쪽으로 크게', 'Move right far'],
  moveUpFar: ['move', '위로 크게', 'Move up far'],
  moveDownFar: ['move', '아래로 크게', 'Move down far'],
  focusNext: ['move', '다음 항목', 'Next item'],
  focusPrevious: ['move', '이전 항목', 'Previous item'],
  zoomIn: ['view', '확대', 'Zoom in'],
  zoomOut: ['view', '축소', 'Zoom out'],
  fitAll: ['view', '전체 보기', 'Fit all'],
  fitSelection: ['view', '선택 영역 맞춰 보기', 'Fit selection'],
  editCell: ['column', '칸 편집', 'Edit cell'],
  insertColumn: ['column', '아래에 컬럼 추가', 'Insert column below'],
  moveColumnUp: ['column', '컬럼 위로', 'Move column up'],
  moveColumnDown: ['column', '컬럼 아래로', 'Move column down'],
  toggleBold: ['column', '굵게', 'Bold'],
  toggleItalic: ['column', '기울임', 'Italic'],
  toggleUnderline: ['column', '밑줄', 'Underline'],
  toggleStrike: ['column', '취소선', 'Strikethrough'],
  openColumnStyle: ['column', '꾸밈 열기', 'Open column style'],
  toolSelect: ['tool', '고르기 도구', 'Select tool'],
  toolHand: ['tool', '손 도구', 'Hand tool'],
  toolTable: ['tool', '테이블 도구', 'Table tool'],
  toolRelationship: ['tool', '관계 도구', 'Relationship tool'],
  toolNote: ['tool', '메모 도구', 'Note tool'],
  toolShape: ['tool', '도형 도구', 'Shape tool'],
  toolText: ['tool', '글자 도구', 'Text tool'],
  toolLine: ['tool', '선 도구', 'Line tool'],
  layoutAll: ['layout', '전체 자동 배치', 'Lay out all'],
  layoutSelection: ['layout', '선택 자동 배치', 'Lay out selection'],
  fixOverlaps: ['layout', '겹침 풀기', 'Fix overlaps'],
};

/** 화면에 보일 키 이름. 방향키는 화살표로 적는다 */
export const keyText = (key: string): string =>
  key
    .replace('ArrowLeft', '←')
    .replace('ArrowRight', '→')
    .replace('ArrowUp', '↑')
    .replace('ArrowDown', '↓')
    .replace('Escape', 'Esc')
    .replace('ContextMenu', 'Menu');

const GROUPS: Readonly<Record<Group, readonly [string, string]>> = {
  edit: ['편집', 'Editing'],
  move: ['이동과 초점', 'Moving and focus'],
  view: ['보기', 'View'],
  column: ['컬럼', 'Columns'],
  tool: ['도구', 'Tools'],
  layout: ['자동 배치', 'Layout'],
};

const shortcuts: PageModule = {
  mount(container, { lang }) {
    const ko = lang === 'ko';
    container.append(
      createPageHead({
        title: ko ? '단축키' : 'Shortcuts',
        description: ko
          ? '기본 단축키입니다. Mod는 macOS에서 ⌘, 그 밖에서는 Ctrl입니다. keymap 옵션으로 바꿀 수 있습니다. 마우스 휠은 화면 이동, Mod+휠은 확대·축소입니다.'
          : 'The default keymap. Mod is ⌘ on macOS and Ctrl elsewhere; change it with the keymap option. The mouse wheel pans; Mod+wheel zooms.',
      }),
    );
    for (const group of Object.keys(GROUPS) as Group[]) {
      const h2 = document.createElement('h2');
      h2.textContent = GROUPS[group][ko ? 0 : 1];
      const table = document.createElement('table');
      table.className = 'shortcut-table';
      for (const [action, row] of Object.entries(ACTIONS) as [
        KeyAction,
        (typeof ACTIONS)[KeyAction],
      ][]) {
        if (row[0] !== group) continue;
        const tr = document.createElement('tr');
        const name = document.createElement('th');
        name.scope = 'row';
        name.textContent = row[ko ? 1 : 2];
        const keys = document.createElement('td');
        const list = DEFAULT_KEYMAP[action] ?? [];
        if (list.length === 0) keys.textContent = ko ? '(기본 키 없음)' : '(no default key)';
        for (const key of list) {
          const kbd = document.createElement('kbd');
          kbd.textContent = keyText(key);
          keys.append(kbd, ' ');
        }
        tr.append(name, keys);
        table.append(tr);
      }
      const section = document.createElement('section');
      section.className = 'doc-page-section';
      section.append(h2, table);
      container.append(section);
    }
    return () => undefined;
  },
};

export default shortcuts;
