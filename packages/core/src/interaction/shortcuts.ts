// 단축키 (SPEC-ENGINE-001 T-043, design.md §6.3, REQ-ENG-015).
// 순수 계산이다: 키 입력 → 동작 이름. 실행은 controller.ts가 한다. Mod는 macOS에서 Cmd, 그 밖에서 Ctrl이다.
// 키 지도: 동작마다 키 문자열 목록("Mod+Z", "Shift+F10", "Delete"). DEFAULT_KEYMAP이 이전에 하드코딩하던 단축키와 같고,
// 호스트는 createErd의 keymap 옵션으로 동작마다 덮어쓰거나(null·빈 배열이면 끔) 기본 지도 그대로 쓴다. 수식 키는 정확히 맞아야 한다.
// F6·Shift+F6은 엔진 단축키가 아니다(처리·preventDefault·stopPropagation 모두 없음). Mod+C·Mod+V는 키가 아니라
// 시스템 클립보드의 copy·paste 이벤트로 처리하므로(design.md §6.4) 여기서는 단축키로 잡지 않는다(기본 동작을 막지 않아야 이벤트가 난다).
// 스페이스(화면 이동)와 드래그 중 Escape(취소)는 지도 밖에서 controller.ts가 먼저 본다.
import type { Command } from '../model/commands/types.js';
import type { SubjectArea } from '../model/types.js';
import type { SelectedElement } from './selection.js';

/** 정규화한 키 입력 */
export interface KeyInput {
  readonly key: string;
  readonly shift?: boolean;
  readonly ctrl?: boolean;
  readonly meta?: boolean;
  readonly alt?: boolean;
  /** 누르고 있어 반복해 들어온 keydown */
  readonly repeat?: boolean;
  /** 물리 키 코드(KeyboardEvent.code). 한글 입력기와 무관한 키 판정에 쓴다(SPEC-REL-001 REQ-REL-017 KeyR) */
  readonly code?: string;
  /** 입력기 조합 중인 키(KeyboardEvent.isComposing). 칸에서는 글자 없는 편집 요청이다(SPEC-UI-003 design.md §2.4) */
  readonly composing?: boolean;
}

/** 키 지도의 동작 이름 */
export type KeyAction =
  | 'undo'
  | 'redo'
  | 'selectAll'
  | 'delete'
  | 'moveLeft'
  | 'moveRight'
  | 'moveUp'
  | 'moveDown'
  | 'moveLeftFar'
  | 'moveRightFar'
  | 'moveUpFar'
  | 'moveDownFar'
  | 'focusNext'
  | 'focusPrevious'
  | 'enter'
  | 'escape'
  | 'contextMenu'
  | 'connect'
  | 'zoomIn'
  | 'zoomOut'
  | 'fitAll'
  | 'fitSelection'
  // SPEC-UI-003 design.md §3.4: 칸 편집, 아래에 컬럼 넣기, 컬럼 순서 한 칸
  | 'editCell'
  | 'insertColumn'
  | 'moveColumnUp'
  | 'moveColumnDown'
  // SPEC-STYLE-001 design.md §6.7: 컬럼 꾸밈 켜고 끄기 넷, 꾸밈 팝업 열기 요청(기본 키 없음)
  | 'toggleBold'
  | 'toggleItalic'
  | 'toggleUnderline'
  | 'toggleStrike'
  | 'openColumnStyle'
  // SPEC-CANVAS-001 design.md §4.7 (K16): 편집 도구 켜기 여덟
  | 'toolSelect'
  | 'toolHand'
  | 'toolTable'
  | 'toolRelationship'
  | 'toolNote'
  | 'toolShape'
  | 'toolText'
  | 'toolLine'
  // SPEC-LAYOUT-001 REQ-LAY-032(ENGINE-001 §6.3 0.8.11): 전체 자동 배치, 선택 자동 배치, 겹침 풀기
  | 'layoutAll'
  | 'layoutSelection'
  | 'fixOverlaps';

/** 동작 → 키 문자열 목록 */
export type Keymap = { readonly [A in KeyAction]: readonly string[] };
/** 호스트 덮어쓰기: 적은 동작만 바꾼다. null·빈 배열이면 그 동작의 키를 끈다 */
export type KeymapOverrides = { readonly [A in KeyAction]?: readonly string[] | null };

// @MX:NOTE: [AUTO] 기본 키 지도 = 키 지도 도입 전 하드코딩 단축키(Shift+Delete·Shift+Backspace도 삭제였다). 새 동작 둘만 기본 키를 더했다:
// 전체 보기 Shift+1, 선택 맞춤 Shift+2. 확대·축소는 Mod+=·Mod+-가 브라우저·VS Code 창 확대와 겹쳐 기본 키가 없다.
// 컬럼 꾸밈 넷(SPEC-STYLE-001)은 문서 편집기 관례 Mod+B·I·U·Shift+X. VS Code 확장은 이 넷을 같은 고정 판정으로 워크벤치에 넘기지 않는다(M4)
export const DEFAULT_KEYMAP: Keymap = {
  undo: ['Mod+Z'],
  redo: ['Shift+Mod+Z', 'Ctrl+Y'],
  selectAll: ['Mod+A'],
  delete: ['Delete', 'Backspace', 'Shift+Delete', 'Shift+Backspace'],
  moveLeft: ['ArrowLeft'],
  moveRight: ['ArrowRight'],
  moveUp: ['ArrowUp'],
  moveDown: ['ArrowDown'],
  moveLeftFar: ['Shift+ArrowLeft'],
  moveRightFar: ['Shift+ArrowRight'],
  moveUpFar: ['Shift+ArrowUp'],
  moveDownFar: ['Shift+ArrowDown'],
  focusNext: ['Tab'],
  focusPrevious: ['Shift+Tab'],
  enter: ['Enter'],
  escape: ['Escape'],
  contextMenu: ['ContextMenu', 'Shift+F10'],
  connect: ['R'],
  zoomIn: [],
  zoomOut: [],
  fitAll: ['Shift+1'],
  fitSelection: ['Shift+2'],
  editCell: ['F2'],
  insertColumn: ['Mod+Enter'],
  moveColumnUp: ['Alt+ArrowUp'],
  moveColumnDown: ['Alt+ArrowDown'],
  toggleBold: ['Mod+B'],
  toggleItalic: ['Mod+I'],
  toggleUnderline: ['Mod+U'],
  toggleStrike: ['Mod+Shift+X'],
  openColumnStyle: [],
  // 도구 글자 키(SPEC-CANVAS-001 §4.7): 수식 키 없는 글자라 Mod 조합·connect R과 겹치지 않는다. 테이블 수준·초점 없음에서만 듣는다
  toolSelect: ['V'],
  toolHand: ['H'],
  toolTable: ['T'],
  toolRelationship: ['C'],
  toolNote: ['N'],
  toolShape: ['S'],
  toolText: ['X'],
  toolLine: ['L'],
  // 배치 키 셋(SPEC-LAYOUT-001 plan.md §I Q1): 수식 키 없는 L(선 도구)과 다르고, VS Code 가져오기 정리 Shift+Alt+O를 피한다
  layoutAll: ['Shift+L'],
  layoutSelection: ['Shift+Alt+L'],
  fixOverlaps: ['Shift+O'],
};

/** 동작 이름 목록(기본 지도의 키 순서) */
export const KEY_ACTIONS = Object.keys(DEFAULT_KEYMAP) as readonly KeyAction[];

/** 읽은 키: key는 글자 하나면 소문자, 아니면 KeyboardEvent.key 이름. mods 비트 Shift 1, Ctrl 2, Meta 4, Alt 8 */
export interface KeyPattern {
  readonly key: string;
  readonly mods: number;
}

/** 읽은 키 지도: 동작과 키 목록. 덮어쓴 동작이 앞이라 같은 키면 덮어쓴 동작이 이긴다 */
export type CompiledKeymap = readonly (readonly [KeyAction, readonly KeyPattern[]])[];

const MODIFIERS = new Map([
  ['shift', 1],
  ['ctrl', 2],
  ['control', 2],
  ['meta', 4],
  ['cmd', 4],
  ['alt', 8],
  ['option', 8],
]);
const NAMED_KEYS =
  'Delete Backspace Tab Enter Escape ArrowLeft ArrowRight ArrowUp ArrowDown ContextMenu Home End PageUp PageDown Insert'.split(
    ' ',
  );
const ALNUM = /^[a-z0-9]$/;

/** 키 문자열("Shift+Mod+Z") → 키. 읽을 수 없으면 null. 스페이스는 화면 이동이 쓰므로 받지 않는다 */
export function parseKey(text: string, mac: boolean): KeyPattern | null {
  const parts = text.split('+');
  let key = parts.pop() ?? '';
  // "Mod++"처럼 키가 '+'면 빈 조각 둘로 끝난다
  if (key === '' && parts.at(-1) === '') {
    parts.pop();
    key = '+';
  }
  let mods = 0;
  for (const part of parts) {
    const name = part.toLowerCase();
    const bit = name === 'mod' ? (mac ? 4 : 2) : MODIFIERS.get(name);
    if (bit === undefined) return null;
    mods |= bit;
  }
  if (key.length === 1) return key === ' ' ? null : { key: key.toLowerCase(), mods };
  const lower = key.toLowerCase();
  const named =
    NAMED_KEYS.find((n) => n.toLowerCase() === lower) ??
    (/^f([1-9]|1\d|2[0-4])$/.test(lower) ? key.toUpperCase() : null);
  return named === null ? null : { key: named, mods };
}

const fail = (message: string): never => {
  throw new TypeError(`erd-js keymap${message}`);
};

// @MX:ANCHOR: [AUTO] 키 지도 검사·읽기 — createErd 옵션 검사, 상호작용 연결(controller.ts), 시험이 함께 쓴다
// @MX:REASON: 잘못된 옵션을 여기서 거부해야 createErd가 캔버스·WebGL을 만들기 전에 실패한다(반쯤 만든 에디터 없음)
/** 기본 지도에 덮어쓰기를 얹어 읽는다. 모르는 동작·잘못된 값·읽을 수 없는 키는 TypeError */
export function compileKeymap(
  overrides: KeymapOverrides | undefined,
  mac: boolean,
): CompiledKeymap {
  const given = overrides ?? {};
  if (typeof given !== 'object' || given === null || Array.isArray(given)) {
    fail(': expected an object of action → key strings');
  }
  const out: (readonly [KeyAction, readonly KeyPattern[]])[] = [];
  for (const [name, keys] of Object.entries(given)) {
    if (!KEY_ACTIONS.includes(name as KeyAction)) fail(`: unknown action "${name}"`);
    if (keys === undefined) continue;
    if (keys !== null && (!Array.isArray(keys) || keys.some((x) => typeof x !== 'string'))) {
      fail(`.${name}: expected an array of key strings or null`);
    }
    const patterns = ((keys ?? []) as readonly string[]).map(
      (text) => parseKey(text, mac) ?? fail(`.${name}: invalid key "${text}"`),
    );
    out.push([name as KeyAction, patterns]);
  }
  for (const action of KEY_ACTIONS) {
    if (given[action] !== undefined) continue;
    out.push([action, DEFAULT_KEYMAP[action].map((text) => parseKey(text, mac) as KeyPattern)]);
  }
  return out;
}

/** 키 입력 → 동작. 없으면 null(호출하는 쪽은 기본 동작을 막지 않는다) */
export function matchAction(input: KeyInput, keymap: CompiledKeymap): KeyAction | null {
  const mods =
    (input.shift === true ? 1 : 0) |
    (input.ctrl === true ? 2 : 0) |
    (input.meta === true ? 4 : 0) |
    (input.alt === true ? 8 : 0);
  const key = input.key.length === 1 ? input.key.toLowerCase() : input.key;
  for (const [action, patterns] of keymap) {
    for (const p of patterns) {
      if (p.mods !== mods) continue;
      if (p.key === key) return action;
      // 글자·숫자 키는 입력기·Shift가 key를 바꿨을 때(한글 ㄱ, Shift+1의 !) 물리 키 code로 맞춘다.
      // 라틴 글자·숫자가 나온 입력은 key로만 본다(다른 배열 자판)
      if (
        ALNUM.test(p.key) &&
        !ALNUM.test(key) &&
        input.code === (p.key > '9' ? `Key${p.key.toUpperCase()}` : `Digit${p.key}`)
      ) {
        return action;
      }
    }
  }
  return null;
}

/** 이동 동작의 화면 px(방향키 1px, Shift+방향키 10px) */
export const MOVE_STEPS: { readonly [A in KeyAction]?: readonly [number, number] } = {
  moveLeft: [-1, 0],
  moveRight: [1, 0],
  moveUp: [0, -1],
  moveDown: [0, 1],
  moveLeftFar: [-10, 0],
  moveRightFar: [10, 0],
  moveUpFar: [0, -10],
  moveDownFar: [0, 10],
};

export type Shortcut =
  | {
      readonly action: Exclude<
        KeyAction,
        `move${'Left' | 'Right' | 'Up' | 'Down'}${'' | 'Far'}` | 'focusNext' | 'focusPrevious'
      >;
    }
  | { readonly action: 'move'; readonly dx: number; readonly dy: number }
  | { readonly action: 'tab'; readonly backwards: boolean };

/** 기본 지도의 키 입력 → 단축키(이동은 dx·dy, 초점 이동은 방향으로 묶은 모양). 단축키가 아니면 null */
export function matchShortcut(input: KeyInput, mac: boolean): Shortcut | null {
  const action = matchAction(input, compileKeymap(undefined, mac));
  if (action === null) return null;
  const step = MOVE_STEPS[action];
  if (step) return { action: 'move', dx: step[0], dy: step[1] };
  if (action === 'focusNext' || action === 'focusPrevious') {
    return { action: 'tab', backwards: action === 'focusPrevious' };
  }
  return { action } as Shortcut;
}

/**
 * 선택 삭제 명령: 관계 → 컬럼 → 테이블 → 그룹 순서. 선택한 테이블의 컬럼은 테이블과 함께 지워지므로 따로 넣지 않는다.
 * 앞 명령의 연쇄로 이미 지워진 요소(NOT_FOUND)는 실행하는 쪽이 건너뛴다.
 * 영역 탭(area)이면 테이블은 모델에서 지우지 않고 그 영역에서만 뺀다(updateSubjectArea 하나, 탭 자리도 함께 빠짐).
 * 관계·컬럼·그룹은 탭에서도 모델에서 지운다(SPEC-AREA-001 REQ-AREA-010, design.md §3.3)
 */
export function deleteCommands(
  selection: readonly SelectedElement[],
  area?: SubjectArea,
): Command[] {
  const tables = new Set(selection.filter((e) => e.kind === 'table').map((e) => e.id));
  const out: Command[] = [];
  for (const e of selection) {
    if (e.kind === 'relationship') out.push({ type: 'removeRelationship', relationshipId: e.id });
  }
  for (const e of selection) {
    if (e.kind === 'column' && !tables.has(e.tableId)) {
      out.push({ type: 'removeColumn', tableId: e.tableId, columnId: e.id });
    }
  }
  if (area) {
    const kept = area.tableIds.filter((id) => !tables.has(id));
    if (kept.length !== area.tableIds.length) {
      out.push({ type: 'updateSubjectArea', subjectAreaId: area.id, set: { tableIds: kept } });
    }
  } else for (const id of tables) out.push({ type: 'removeTable', tableId: id });
  for (const e of selection) {
    if (e.kind === 'group') out.push({ type: 'removeGroup', groupId: e.id });
  }
  // 캔버스 물건(SPEC-CANVAS-001 §4.6): 잠긴 물건도 고르면 지운다(잠금은 옮기기·크기만 막는다)
  for (const e of selection) {
    if (e.kind === 'canvasObject') out.push({ type: 'removeCanvasObject', objectId: e.id });
  }
  return out;
}
