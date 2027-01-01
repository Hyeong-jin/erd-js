// 캔버스 메뉴 (SPEC-REL-001 REQ-REL-016·019, design.md §9.5, 위험 B-9).
// 엔진 알림 contextmenu(대상 요소 ID, 화면 점, 입력 출처)를 받아 그 요소의 동작 메뉴를 연다. 명령은 공개 API execute로만 낸다.
// 테이블(컬럼이면 그 테이블): 관계 만들기(키보드 관계 목록), 자기 참조 만들기. 관계: 식별 전환, 방향 뒤집기, 부모 바꾸기·자식 바꾸기
// (관계 목록, 재연결의 키보드 경로), 삭제. 경로 초기화는 M4. 모든 항목이 모델을 바꾸므로 읽기 전용이면 메뉴를 열지 않는다.
// 메뉴는 F6 구역이 아닌 층이다(툴팁·인라인 편집기와 같은 겹침 층). Escape로 닫으면 DOM 초점이 캔버스 호스트로 돌아온다.
// 메뉴와 키보드 관계 목록은 여덟 번째 내장 부품 contextMenu 하나다(SPEC-REL-001 M4 사용자 결정, SPEC-UI-001 개정): 호스트가 따로 끌 수 있다.
import type { CanvasObjectPatch, Command } from '../model/commands/types.js';
import { insertIntoAreaCommand } from '../editor/area-membership.js';
import type { ErdEditor, RelayoutTarget } from '../editor/types.js';
import { canvasToolChannel } from '../editor/ui-host.js';
import { canvasLayerOf } from '../model/canvas-objects.js';
import { hasRoutePins, withoutRoutePins } from '../model/route-pins.js';
import type { CanvasObject } from '../model/types.js';
import { newObjectCommand } from './edit-tools.js';
import { applyTheme, busOf, type ConnectListRequest } from './bus.js';
import { colorSwatches, type ColorSwatches } from './color-picker.js';
import { attachConnectList } from './connect-list.js';
import { el, placeAt, wrapIndex } from './dom.js';
import { junctionCommand } from './junction.js';
import { showKey, type ShownAction } from './keys.js';
import { foldCommand, isFoldedNow } from '../model/fold.js';
import type { UiLabels } from './labels.js';
import { findElement, readModel } from './model.js';
import { commandItems, pluginCommands, targetOf } from './plugin-commands.js';
import type { UiPartFactory } from './types.js';

/** 색 견본 창: 제목(aria-label), 지금 색(여럿이 다르면 null), 고른 색 → 명령 */
interface PaletteRequest {
  readonly label: string;
  readonly current: string | null | undefined;
  readonly command: (color: string | undefined) => Command;
}

/** 메뉴 항목 하나: 명령을 내거나, 관계 목록·색 견본 창·인라인 편집기(rename = 요소 ID)를 열거나, 그 테이블로 간다(goTo) */
interface MenuEntry {
  readonly label: string;
  readonly action: string;
  /** 같은 일을 하는 단축키의 동작(항목 오른쪽에 보인다) */
  readonly key?: ShownAction;
  /** 꺼진 항목(누를 수 없고 방향키 순회에서 빠진다) */
  readonly disabled?: boolean;
  readonly run:
    | { readonly relayout: RelayoutTarget }
    | { readonly command: Command; readonly focus?: string }
    | { readonly submenu: readonly MenuEntry[] }
    | { readonly list: ConnectListRequest }
    | { readonly palette: PaletteRequest }
    | { readonly rename: string }
    | { readonly goTo: string }
    | { readonly areas: readonly string[] }
    | { readonly areaTables: true };
}

/** 메뉴의 묶음들(사이마다 구분선). 차례는 모든 메뉴가 같다: 만들기·연결 → 모양 → 묶기 → 배치 → 삭제(2027-01-01 사용자 결정) */
type MenuSections = readonly (readonly MenuEntry[])[];

/** 메뉴 대상 테이블: 누른 테이블이 선택 안에 있으면 선택한 테이블 모두, 아니면 누른 테이블 하나 */
function menuTables(editor: ErdEditor, tableId: string): string[] {
  const schema = readModel(editor);
  const selected = editor.getSelection().filter((id) => schema.tables.some((t) => t.id === id));
  return selected.includes(tableId) ? selected : [tableId];
}

/**
 * 테이블 색 견본 창: 누른 테이블이 선택 안에 있으면 선택한 테이블 모두, 아니면 누른 테이블 하나를 칠한다.
 * 견본 하나 = 명령 하나(테이블이 여럿이면 batch, 실행 취소 한 번)
 */
function tablePalette(editor: ErdEditor, tableId: string, label: string): PaletteRequest {
  const schema = readModel(editor);
  const ids = menuTables(editor, tableId);
  const colors = new Set(ids.map((id) => schema.tables.find((t) => t.id === id)?.color));
  return {
    label,
    current: colors.size === 1 ? [...colors][0] : null,
    command: (color) => {
      const commands: Command[] = ids.map((id) => ({
        type: 'updateTable',
        tableId: id,
        set: { color },
      }));
      return commands.length === 1 ? (commands[0] as Command) : { type: 'batch', commands };
    },
  };
}

/**
 * "그룹에서 빼기"(2026-11-21): 대상 테이블 가운데 그룹에 든 것을 모두 뺀다. 명령 하나(테이블이 여럿이면 batch, 실행 취소 한 번).
 * 그룹에 든 대상이 없으면 항목이 없다
 */
function ungroupEntry(editor: ErdEditor, tableId: string, label: string): MenuEntry[] {
  const schema = readModel(editor);
  const grouped = menuTables(editor, tableId).filter(
    (id) => schema.tables.find((t) => t.id === id)?.groupId !== undefined,
  );
  if (grouped.length === 0) return [];
  const commands: Command[] = grouped.map((id) => ({
    type: 'updateTable',
    tableId: id,
    set: { groupId: undefined },
  }));
  const command: Command =
    commands.length === 1 ? (commands[0] as Command) : { type: 'batch', commands };
  return [{ label, action: 'ungroup', run: { command } }];
}

/**
 * 영역 탭의 테이블 메뉴 항목(SPEC-AREA-001 REQ-AREA-010·013, design.md §3.3): "바깥 관계 테이블 넣기", "이 탭에서 빼기" = Delete와 같은
 * updateSubjectArea 하나. 대상은 색 칠하기와 같은 규칙(menuTables). "전체" 탭에서는 항목이 없다
 */
function areaEntries(editor: ErdEditor, tableId: string, L: UiLabels): MenuEntry[] {
  const areaId = editor.getView().subjectAreaId;
  const schema = readModel(editor);
  const area = schema.subjectAreas.find((a) => a.id === areaId);
  if (!area) return [];
  const ids = new Set(menuTables(editor, tableId));
  // "바깥 관계 테이블 넣기 (M)"(REQ-AREA-013, design.md §7.2): 대상과 관계로 이어진 영역 밖 테이블 M개를 넣기 규칙(바탕 자리 복사)으로, 명령 하나로 넣는다
  const members = new Set(area.tableIds);
  const outside = new Set<string>();
  for (const r of schema.relationships) {
    if (ids.has(r.parentTableId) && !members.has(r.childTableId)) outside.add(r.childTableId);
    if (ids.has(r.childTableId) && !members.has(r.parentTableId)) outside.add(r.parentTableId);
  }
  const add = insertIntoAreaCommand(schema, area.id, [...outside]);
  const remove: Command = {
    type: 'updateSubjectArea',
    subjectAreaId: area.id,
    set: { tableIds: area.tableIds.filter((id) => !ids.has(id)) },
  };
  return [
    ...(add
      ? [
          {
            label: `${L.addOutsideTables} (${outside.size})`,
            action: 'add-outside-tables',
            run: { command: add },
          },
        ]
      : []),
    {
      label: L.removeFromTab,
      action: 'remove-from-tab',
      key: 'delete',
      run: { command: remove },
    },
  ];
}

/** "모델에서 지우기" = removeTable batch 하나. Delete 키는 "전체" 탭에서만 같은 일을 한다(영역 탭에서는 그 탭에서 뺀다) */
function eraseEntry(editor: ErdEditor, tableId: string, L: UiLabels): MenuEntry {
  const commands = menuTables(editor, tableId).map((id): Command => ({
    type: 'removeTable',
    tableId: id,
  }));
  return {
    label: L.deleteFromModel,
    action: 'delete-from-model',
    ...(editor.getView().subjectAreaId === null && { key: 'delete' as const }),
    run: { command: { type: 'batch', commands } },
  };
}

/**
 * 캔버스 물건 메뉴(SPEC-CANVAS-001 REQ-CAN-019, design.md §13.6): 층 바꾸기, 같은 층 안 맨 앞·맨 뒤(배열 자리를 옮기는 batch 하나),
 * 잠그기·풀기, 다른 탭으로 옮기기(하위 목록), 삭제. 항목 하나 = 명령 하나(실행 취소 한 번)
 */
function objectEntries(editor: ErdEditor, object: CanvasObject, L: UiLabels): MenuSections {
  const schema = readModel(editor);
  const update = (set: CanvasObjectPatch): Command => ({
    type: 'updateCanvasObject',
    objectId: object.id,
    set,
  });
  const layer = canvasLayerOf(object);
  const list = schema.canvasObjects ?? [];
  const rest = list.filter((o) => o.id !== object.id);
  const same = rest.flatMap((o, i) => (canvasLayerOf(o) === layer ? [i] : []));
  const at = list.findIndex((o) => o.id === object.id);
  const top = same.length === 0 ? rest.length : (same[same.length - 1] as number) + 1;
  const bottom = same.length === 0 ? 0 : (same[0] as number);
  const moveTo = (index: number): Command => ({
    type: 'batch',
    commands: [
      { type: 'removeCanvasObject', objectId: object.id },
      { type: 'addCanvasObject', object, index },
    ],
  });
  // 옮길 탭: 지금 탭이 아닌 주제 영역들, 물건이 탭에 들어 있으면 "전체"(탭 없음)도
  const targets = [
    ...(object.area === undefined ? [] : [{ label: L.areaAll, area: undefined }]),
    ...schema.subjectAreas
      .filter((a) => a.id !== object.area)
      .map((a) => ({ label: a.name, area: a.id as string | undefined })),
  ];
  const order: MenuEntry[] = [
    layer === 'front'
      ? {
          label: L.menuLayerBack,
          action: 'layer-back',
          run: { command: update({ layer: 'back' }) },
        }
      : {
          label: L.menuLayerFront,
          action: 'layer-front',
          run: { command: update({ layer: 'front' }) },
        },
    ...(at !== top
      ? [{ label: L.menuToTop, action: 'to-top', run: { command: moveTo(top) } }]
      : []),
    ...(at !== bottom
      ? [{ label: L.menuToBottom, action: 'to-bottom', run: { command: moveTo(bottom) } }]
      : []),
    {
      label: object.locked === true ? L.menuUnlock : L.menuLock,
      action: 'lock',
      run: { command: update({ locked: object.locked === true ? undefined : true }) },
    },
  ];
  const tabs: MenuEntry[] = targets.map((t) => ({
    label: t.label,
    action: 'to-tab',
    run: { command: update({ area: t.area }) },
  }));
  return [
    order,
    tabs.length > 0
      ? [{ label: L.menuMoveToTab, action: 'move-to-tab', run: { submenu: tabs } }]
      : [],
    [
      {
        label: L.menuDelete,
        action: 'delete-object',
        key: 'delete',
        run: { command: { type: 'removeCanvasObject', objectId: object.id } },
      },
    ],
  ];
}

/**
 * 배치 항목 셋(SPEC-LAYOUT-001 REQ-LAY-032, REL-001 REQ-REL-016·CANVAS-001 REQ-CAN-019 개정): 전체 자동 배치, 선택 자동 배치(선택이 없으면 꺼짐),
 * 겹침 풀기. 빈 곳·표 위 메뉴에서는 "자동 배치 ▸" 하위 목록이다. 읽기 전용에서는 메뉴 자체를 열지 않는다
 */
function layoutEntries(editor: ErdEditor, L: UiLabels): MenuEntry[] {
  const submenu: MenuEntry[] = [
    { label: L.layoutAll, action: 'layout-all', key: 'layoutAll', run: { relayout: 'all' } },
    {
      label: L.layoutSelection,
      action: 'layout-selection',
      key: 'layoutSelection',
      disabled: editor.getSelection().length === 0,
      run: { relayout: 'selection' },
    },
    {
      label: L.layoutOverlaps,
      action: 'layout-overlaps',
      key: 'fixOverlaps',
      run: { relayout: 'overlaps' },
    },
  ];
  return [{ label: L.autoLayout, action: 'layout', run: { submenu } }];
}

/** 빈 캔버스 메뉴(design.md §13.6): 누른 점(캔버스 왼쪽 위 기준 CSS px)을 왼쪽 위로 하는 메모·도형·글자 하나 */
function emptyEntries(editor: ErdEditor, x: number, y: number, L: UiLabels): MenuSections {
  const v = editor.getViewport();
  const at = { x: v.x + x / v.zoom, y: v.y + y / v.zoom };
  const make = (kind: 'note' | 'shape' | 'text', label: string, key: ShownAction): MenuEntry => {
    const { command, id } = newObjectCommand(editor, kind, at);
    return { label, action: `new-${kind}`, key, run: { command, focus: id } };
  };
  // 주제 영역 탭: 그 탭의 테이블 목록(넣기·빼기)을 끝에 둔다
  const tables: MenuEntry[] =
    editor.getView().subjectAreaId && busOf(editor).openAreaTables
      ? [{ label: L.areaTables, action: 'area-tables', run: { areaTables: true } }]
      : [];
  return [
    [
      make('note', L.menuNoteHere, 'toolNote'),
      make('shape', L.menuShapeHere, 'toolShape'),
      make('text', L.menuTextHere, 'toolText'),
    ],
    layoutEntries(editor, L),
    tables,
  ];
}

function entriesOf(editor: ErdEditor, id: string | null, x = 0, y = 0): MenuSections {
  const L = busOf(editor).labels;
  if (id === null) return emptyEntries(editor, x, y, L);
  const found = findElement(readModel(editor), id);
  if (found?.kind === 'canvasObject') return objectEntries(editor, found.object, L);
  if (found?.kind === 'table' || found?.kind === 'column') {
    const tableId = found.table.id;
    const self: Command = {
      type: 'addRelationship',
      relationship: {
        parentTableId: tableId,
        childTableId: tableId,
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    };
    // "주제 영역에 추가 ▸"(SPEC-AREA-001 REQ-AREA-019, design.md §7.2): 영역이 하나라도 있으면. 하위 목록은 run.areas(대상 테이블)로 연다
    const addTo: MenuEntry[] =
      readModel(editor).subjectAreas.length > 0
        ? [
            {
              label: L.addToArea,
              action: 'add-to-area',
              run: { areas: menuTables(editor, tableId) },
            },
          ]
        : [];
    return [
      [
        {
          label: L.createRelationshipTo,
          action: 'connect',
          key: 'connect',
          run: { list: { mode: 'create', tableId } },
        },
        { label: L.selfRelationship, action: 'self', run: { command: self } },
      ],
      [
        {
          label: L.setColor,
          action: 'color',
          run: { palette: tablePalette(editor, tableId, L.colorPalette) },
        },
      ],
      [
        ...addTo,
        ...ungroupEntry(editor, tableId, L.removeFromGroup),
        ...areaEntries(editor, tableId, L),
      ],
      layoutEntries(editor, L),
      [eraseEntry(editor, tableId, L)],
    ];
  }
  // 그룹: 제목 바꾸기(인라인 편집기), 테두리색·바탕색 바꾸기(색 견본 창), 그룹 삭제
  // 접기·펼치기(SPEC-EDIT-001 REQ-EDIT-004): 지금 탭의 접힘만 바꾸는 명령 하나(model/fold.ts).
  // 그룹 삭제(SPEC-EDIT-001 REQ-EDIT-005): removeGroup 하나, 소속 테이블은 남고 그룹 없음이 된다.
  // 주석을 배열 글자 안에 두면 dist/ui.js에 남아 test:node 비ASCII 검사에 걸리므로 여기 둔다
  if (found?.kind === 'group') {
    const group = found.group;
    const schema = readModel(editor);
    const folded = isFoldedNow(schema, 'group', group);
    const colorOf = (key: 'color' | 'fill', label: string): PaletteRequest => ({
      label,
      current: group[key],
      command: (color) => ({ type: 'updateGroup', groupId: group.id, set: { [key]: color } }),
    });
    return [
      [{ label: L.renameGroup, action: 'rename', run: { rename: group.id } }],
      [
        {
          label: L.setBorderColor,
          action: 'border-color',
          run: { palette: colorOf('color', L.borderColor) },
        },
        {
          label: L.setFillColor,
          action: 'fill-color',
          run: { palette: colorOf('fill', L.fillColor) },
        },
        {
          label: folded ? L.expandGroup : L.collapseGroup,
          action: 'collapse-group',
          run: { command: foldCommand(schema, 'group', group.id, !folded) },
        },
      ],
      [
        {
          label: L.deleteGroup,
          action: 'delete-group',
          key: 'delete',
          run: { command: { type: 'removeGroup', groupId: group.id } },
        },
      ],
    ];
  }
  if (found?.kind !== 'relationship') return [];
  // 경로 초기화(SPEC-REL-001 M4, AC-REL-016 (7))는 경로 고정값이 있는 관계에만 둔다(삭제 바로 앞).
  // 주석을 배열 글자 안에 두면 dist/ui.js에 남아 test:node 비ASCII 검사에 걸리므로 여기 둔다
  const rel = found.relationship;
  const relationshipId = rel.id;
  const sides = editor.getView().relationshipSides;
  // 자기 참조는 두 끝이 같은 테이블이라 하나만 둔다
  const self = rel.parentTableId === rel.childTableId;
  // 다대다 관계에만: 매개 테이블과 식별 관계 둘로 푼다. 누르면 새 테이블로 초점이 간다
  const junction = junctionCommand(editor, relationshipId);
  return [
    [
      { label: L.menuGoToParent, action: 'go-parent', run: { goTo: rel.parentTableId } },
      ...(self
        ? []
        : [{ label: L.menuGoToChild, action: 'go-child', run: { goTo: rel.childTableId } }]),
    ],
    [
      {
        label: rel.identifying ? L.makeNonIdentifying : L.makeIdentifying,
        action: 'identifying',
        run: {
          command: {
            type: 'updateRelationship',
            relationshipId,
            set: { identifying: !rel.identifying },
          },
        },
      },
      {
        label: L.reverseRelationship,
        action: 'reverse',
        run: { command: { type: 'reverseRelationship', id: relationshipId } },
      },
      {
        label: L.changeParent,
        action: 'parent',
        run: { list: { mode: 'parent', relationshipId } },
      },
      { label: L.changeChild, action: 'child', run: { list: { mode: 'child', relationshipId } } },
      ...(junction
        ? [
            {
              label: L.resolveManyToMany,
              action: 'junction',
              run: { command: junction.command, focus: junction.tableId },
            },
          ]
        : []),
      ...(hasRoutePins(rel.route, sides)
        ? [
            {
              label: L.resetRoute,
              action: 'reset-route',
              run: {
                command: {
                  type: 'updateRelationship',
                  relationshipId,
                  set: { route: withoutRoutePins(rel.route, sides) },
                } as Command,
              },
            },
          ]
        : []),
    ],
    [
      {
        label: L.deleteRelationship,
        action: 'delete',
        key: 'delete',
        run: { command: { type: 'removeRelationship', relationshipId } },
      },
    ],
  ];
}

// @MX:NOTE: [AUTO] 메뉴의 바꾸는 항목은 읽기 전용에서 모두 빠진다(REQ-REL-019). 내장 항목 가운데 바꾸지 않는 것은 부모·자식으로 가기뿐이고
// 이것도 읽기 전용에서는 메뉴를 열지 않는다는 규칙을 따른다. 플러그인 명령(SPEC-PLUGIN-002)은 edits가 아닌 것만 읽기 전용 메뉴에 남는다
/** 겹침 층(layer)에 메뉴를 단다. 돌려준 함수를 부르면 뗀다 */
export function attachContextMenu(
  layer: HTMLElement,
  editor: ErdEditor,
  readOnly: boolean,
): () => void {
  const doc = layer.ownerDocument;
  const bus = busOf(editor);
  const menu = el(doc, 'div', {
    'data-erd-menu': true,
    'data-erd-pop': true,
    'data-erd-panel': true,
    role: 'menu',
    'aria-label': bus.labels.contextMenu,
  });
  menu.hidden = true;
  const alert = el(doc, 'div', { role: 'alert' });
  layer.appendChild(menu);
  // 색 견본 창: 메뉴의 색 바꾸기 항목(테이블 색, 그룹 테두리색·바탕색)이 메뉴 자리에 연다. 견본 하나 = 명령 하나
  const palette = el(doc, 'div', {
    'data-erd-color-pop': true,
    'data-erd-pop': true,
    'data-erd-panel': true,
    role: 'dialog',
    'aria-label': bus.labels.colorPalette,
  });
  palette.hidden = true;
  const paletteAlert = el(doc, 'div', { role: 'alert' });
  layer.appendChild(palette);
  let at = { x: 0, y: 0 };
  const closePalette = (returnFocus: boolean): void => {
    if (palette.hidden) return;
    palette.hidden = true;
    palette.replaceChildren();
    if (returnFocus) bus.canvasHost?.focus();
  };
  const openPalette = (request: PaletteRequest): void => {
    paletteAlert.hidden = true;
    paletteAlert.textContent = '';
    palette.setAttribute('aria-label', request.label);
    const labels = { ...bus.labels, colorPalette: request.label };
    const swatches: ColorSwatches = colorSwatches(doc, labels, (color) => {
      const result = editor.execute(request.command(color));
      if (result.ok) {
        closePalette(true);
        return;
      }
      paletteAlert.textContent = result.reason.message;
      paletteAlert.hidden = false;
    });
    swatches.show(request.current);
    palette.replaceChildren(swatches.node, paletteAlert);
    applyTheme(palette, editor);
    palette.hidden = false;
    placeAt(palette, layer, bus.canvasHost, at.x, at.y);
    swatches.focus();
  };
  palette.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      closePalette(true);
    }
  });

  const buttons = (): HTMLButtonElement[] => [
    ...menu.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"]:not([disabled]),[role="menuitemcheckbox"]',
    ),
  ];
  /** "관계 테이블도 함께 넣기" 체크(마운트 동안 기억, SPEC-AREA-001 design.md §7.2) */
  let withRelated = false;
  const close = (returnFocus: boolean): void => {
    if (menu.hidden) return;
    menu.hidden = true;
    menu.replaceChildren();
    if (returnFocus) bus.canvasHost?.focus();
  };

  /** 테이블을 고르고 초점을 준다. 이미 다 보이면 화면을 그대로 두고, 화면 밖이거나 속성 패널에 가렸으면 가운데로 옮긴다 */
  const goTo = (tableId: string): void => {
    const view = editor.getViewport();
    const shown = editor.getElementRect(tableId);
    editor.focusElement(tableId);
    const host = bus.canvasHost;
    const area = host?.getBoundingClientRect();
    if (!shown || !host || !area) return;
    const box = {
      left: area.left + shown.x,
      top: area.top + shown.y,
      right: area.left + shown.x + shown.width,
      bottom: area.top + shown.y + shown.height,
    };
    const panel = host.parentElement
      ?.querySelector('[data-erd-part="inspector"]')
      ?.getBoundingClientRect();
    const covered =
      panel !== undefined &&
      box.left < panel.right &&
      box.right > panel.left &&
      box.top < panel.bottom &&
      box.bottom > panel.top;
    const band = canvasToolChannel(host)?.visibleBand() ?? { top: 0, bottom: area.height };
    const inside =
      box.left >= area.left &&
      shown.y >= band.top &&
      box.right <= area.right &&
      shown.y + shown.height <= band.bottom;
    if (inside && !covered) editor.setViewport(view);
  };

  const choose = (entry: MenuEntry): void => {
    if (entry.disabled) return;
    if ('relayout' in entry.run) {
      editor.relayout(entry.run.relayout);
      close(true);
      return;
    }
    if ('palette' in entry.run) {
      close(false);
      openPalette(entry.run.palette);
      return;
    }
    if ('list' in entry.run) {
      const request = entry.run.list;
      close(false);
      bus.openConnectList?.(request);
      return;
    }
    if ('rename' in entry.run) {
      close(false);
      const host = bus.canvasHost;
      if (!bus.openInlineEditor?.(entry.run.rename, { returnFocus: () => host })) host?.focus();
      return;
    }
    if ('goTo' in entry.run) {
      close(true);
      goTo(entry.run.goTo);
      return;
    }
    if ('areas' in entry.run) {
      openAreas(entry.run.areas);
      return;
    }
    if ('areaTables' in entry.run) {
      close(false);
      bus.openAreaTables?.();
      return;
    }
    if ('submenu' in entry.run) {
      draw([entry.run.submenu]);
      focusFirst();
      return;
    }
    const focus = entry.run.focus;
    if (run(entry.run.command) && focus !== undefined) editor.focusElement(focus);
  };
  const run = (command: Command): boolean => {
    const result = editor.execute(command);
    if (result.ok) {
      close(true);
      return true;
    }
    // 거부되면 닫지 않고 이유를 메뉴 안에 보인다(문구는 텍스트 노드로만)
    alert.textContent = result.reason.message;
    alert.hidden = false;
    return false;
  };
  /** 묶음들을 메뉴에 그린다(빈 묶음은 건너뛰고 사이마다 구분선). extra는 내장 항목 뒤의 플러그인 명령 */
  const draw = (sections: MenuSections, extra: readonly HTMLElement[] = []): void => {
    const nodes = sections
      .filter((entries) => entries.length > 0)
      .flatMap((entries, i) => [
        ...(i > 0 ? [el(doc, 'div', { role: 'separator' })] : []),
        ...entries.map((entry) => {
          const item = el(doc, 'button', {
            type: 'button',
            role: 'menuitem',
            tabindex: -1,
            'data-action': entry.action,
            'aria-haspopup': 'areas' in entry.run || 'submenu' in entry.run ? 'menu' : undefined,
          });
          item.disabled = entry.disabled === true;
          item.textContent = entry.label;
          if (entry.key) showKey(item, editor, entry.key);
          item.addEventListener('click', () => choose(entry));
          return item;
        }),
      ]);
    alert.hidden = true;
    menu.replaceChildren(...nodes, ...extra, alert);
  };
  const focusFirst = (): void => {
    const first = buttons()[0];
    first?.setAttribute('tabindex', '0');
    first?.focus();
  };
  /** 하위 목록: 영역마다 한 줄(대상이 모두 이미 소속이면 흐림), 끝에 체크 하나. 줄 = 넣기 규칙 명령 하나 */
  const openAreas = (ids: readonly string[]): void => {
    const rows = readModel(editor).subjectAreas.map((area, i) => {
      const full = ids.every((id) => area.tableIds.includes(id));
      const row = el(doc, 'button', {
        type: 'button',
        role: 'menuitem',
        tabindex: i === 0 ? 0 : -1,
        'aria-disabled': full ? 'true' : undefined,
      });
      row.textContent = area.name;
      row.addEventListener('click', () => {
        if (full) return;
        const command = insertIntoAreaCommand(readModel(editor), area.id, ids, {
          neighbours: withRelated,
        });
        if (command) run(command);
        else close(true);
      });
      return row;
    });
    const check = el(doc, 'button', {
      type: 'button',
      role: 'menuitemcheckbox',
      tabindex: -1,
      'aria-checked': String(withRelated),
    });
    check.textContent = bus.labels.areaWithRelated;
    check.addEventListener('click', () => {
      withRelated = !withRelated;
      check.setAttribute('aria-checked', String(withRelated));
    });
    alert.hidden = true;
    menu.replaceChildren(...rows, check, alert);
    (rows[0] ?? check).focus();
  };

  const open = (id: string | null, x: number, y: number): void => {
    const entries = readOnly ? [] : entriesOf(editor, id, x, y);
    // 내장 항목 뒤 구분선, 그다음 대상 종류에 맞는 플러그인 명령(SPEC-PLUGIN-002 design.md §5.5). 읽기 전용이면 edits 명령은 빠진다
    const target = targetOf(editor, id);
    const plugins = commandItems(
      doc,
      target ? pluginCommands(editor, 'contextMenu', readOnly, target.kind) : [],
      (c) => {
        close(true);
        c.run(target);
      },
      'menuitem',
    ).slice(entries.length === 0 ? 1 : 0);
    close(false);
    closePalette(false);
    at = { x, y };
    if (entries.length === 0 && plugins.length === 0) return;
    draw(entries, plugins);
    applyTheme(menu, editor);
    menu.hidden = false;
    placeAt(menu, layer, bus.canvasHost, x, y);
    focusFirst();
  };

  // 방향키로 항목을 돈다(처음·끝에서 반대쪽으로). Escape는 닫고 캔버스로 돌아간다. 다른 키는 건드리지 않는다
  menu.addEventListener('keydown', (event) => {
    const all = buttons();
    const at = all.indexOf(doc.activeElement as HTMLButtonElement);
    const to = wrapIndex(event.key, at, all.length, 'y');
    if (to >= 0) {
      event.preventDefault();
      all.forEach((b, i) => b.setAttribute('tabindex', i === to ? '0' : '-1'));
      all[to]?.focus();
    } else if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      close(true);
    }
  });
  // 메뉴 밖을 누르면 닫는다(DOM 초점은 누른 곳이 가져간다)
  const onPointerDown = (event: Event): void => {
    const target = event.target as Node | null;
    if (!menu.hidden && target && !menu.contains(target)) close(false);
    if (!palette.hidden && target && !palette.contains(target)) closePalette(false);
  };
  doc.addEventListener('pointerdown', onPointerDown, true);
  const off = editor.on('contextmenu', (request) => open(request.id, request.x, request.y));
  if (!readOnly) bus.openContextMenu = open;
  return () => {
    bus.openContextMenu = null;
    off();
    doc.removeEventListener('pointerdown', onPointerDown, true);
    menu.remove();
    palette.remove();
  };
}

// @MX:NOTE: [AUTO] 내장 부품 contextMenu(SPEC-REL-001 M4 사용자 결정): 메뉴와 키보드 관계 목록을 부품 요소 하나 안에 단다.
// 부품 요소는 겹침 층 왼쪽 위의 크기 0 상자라, 놓을 자리(placeAt)는 둘러싼 겹침 층 크기로 자른다
/** 여덟 번째 내장 부품: 캔버스 메뉴와 키보드 관계 테이블 목록 */
export const createContextMenu: UiPartFactory = (slot, editor, _subscribe, context) => {
  const part = el(slot.ownerDocument, 'div', { 'data-erd-part': 'contextMenu' });
  slot.appendChild(part);
  const offList = attachConnectList(part, editor, context.readOnly);
  const offMenu = attachContextMenu(part, editor, context.readOnly);
  return () => {
    offMenu();
    offList();
    part.remove();
  };
};
