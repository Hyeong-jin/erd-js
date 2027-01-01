// 아래 편집 도구 막대 (SPEC-CANVAS-001 REQ-CAN-020, design.md §13, 대응표 U-01·U-20·U-96~U-101).
// 캔버스 아래 가운데에 뜨는 한 줄 막대: 고르기·손바닥 | 테이블 추가·그룹 만들기·관계 잇기 | 메모·도형 ▾·글자·선. 아이콘만 보인다.
// 단추 누름은 공개 API setTool 하나, 만들기 도구 단추의 Enter는 화면 가운데에 만들기(execute 하나)다. 눌림 상태는 toolchange 알림으로 맞춘다.
// 도형 모양·선 종류(K30)·관계 종류(K31)와 툴팁 글자는 캔버스 호스트를 열쇠로 둔 내부 통로(editor/ui-host.ts)로 엔진과 주고받는다(공개 API를 늘리지 않음).
// 읽기 전용이면 아무것도 그리지 않는다.
import { canvasToolChannel } from '../editor/ui-host.js';
import type { ErdEditor } from '../editor/types.js';
import type { Command } from '../model/commands/types.js';
import { addTableCommand } from '../model/new-names.js';
import type { CanvasObject, ShapeKind, Table } from '../model/types.js';
import type { LineStyle, Tool } from '../interaction/canvas-object.js';
import { DEFAULT_CONNECT_PRESET, type ConnectPreset } from '../interaction/connect.js';
import type { KeyAction } from '../interaction/shortcuts.js';
import { applyTheme, busOf } from './bus.js';
import { attachButtonTips } from './button-tips.js';
import { el, iconButton, isComposingKey, modified, separator, wrapIndex } from './dom.js';
import { icon, type IconName } from './icons.js';
import { withKey } from './keys.js';
import type { UiLabels } from './labels.js';
import { freeId, freeNumber, readModel, selectedTableIds } from './model.js';
import { toolSide } from './tool-dock.js';
import type { UiPartFactory } from './types.js';

/** 화면 가운데의 월드 좌표(getViewport의 x, y는 왼쪽 위) */
export function viewCenter(editor: ErdEditor, host: HTMLElement | null): { x: number; y: number } {
  const v = editor.getViewport();
  const w = host?.clientWidth ?? 0;
  const h = host?.clientHeight ?? 0;
  return { x: v.x + w / 2 / v.zoom, y: v.y + h / 2 / v.zoom };
}

/** 같은 키로 종류를 바꿀 때 고르기 줄을 보이는 시간 */
const PEEK_MS = 1200;

/** 만들기 도구의 기본 크기(design.md §4.1: 메모 200×120, 도형 160×100, 글자 폭 200) */
export const OBJECT_SIZE = {
  note: { w: 200, h: 120 },
  shape: { w: 160, h: 100 },
  text: { w: 200, h: 24 },
} as const;

/**
 * 기본 크기 물건 하나를 왼쪽 위 at에 넣는 명령(화면 가운데 만들기·빈 캔버스 메뉴 "여기에 …"가 같이 쓴다).
 * 새 ID는 엔진 도구와 같은 freeId, 탭은 지금 보는 주제 영역(전체면 없음)
 */
export function newObjectCommand(
  editor: ErdEditor,
  kind: 'note' | 'shape' | 'text',
  at: { x: number; y: number },
  shape: ShapeKind = 'rect',
): { command: Command; id: string } {
  const id = freeId(readModel(editor), kind);
  const size = OBJECT_SIZE[kind];
  const object: CanvasObject = { id, kind, x: Math.round(at.x), y: Math.round(at.y), w: size.w };
  if (kind !== 'text') object.h = size.h;
  if (kind === 'shape' && shape !== 'rect') object.shape = shape;
  const area = editor.getView().subjectAreaId;
  if (area !== null) object.area = area;
  return { command: { type: 'addCanvasObject', object }, id };
}

/** 도형 모양 다섯과 이름표·아이콘 */
const SHAPES = (L: UiLabels): readonly (readonly [ShapeKind, string, IconName])[] => [
  ['rect', L.shapeRect, 'shape-rect'],
  ['rounded', L.shapeRounded, 'shape-rounded'],
  ['ellipse', L.shapeEllipse, 'shape-ellipse'],
  ['diamond', L.shapeDiamond, 'shape-diamond'],
  ['cylinder', L.shapeCylinder, 'shape-cylinder'],
];

/** 선 종류 여섯(K30). 새 선은 고른 종류의 값을 받는다 */
export type LinePreset = 'plain' | 'arrow' | 'both' | 'dashed' | 'elbow' | 'curve';
/** 선 종류마다 새 선 값(빈 키 = 기본값: 직선, 끝 화살촉, 실선) */
export const LINE_PRESETS: Readonly<Record<LinePreset, LineStyle>> = {
  plain: { arrow: 'none' },
  arrow: {},
  both: { arrow: 'both' },
  dashed: { dashed: true },
  elbow: { route: 'elbow' },
  curve: { route: 'curve' },
};
const LINES = (L: UiLabels): readonly (readonly [LinePreset, string, IconName])[] => [
  ['plain', L.linePlain, 'line-plain'],
  ['arrow', L.lineArrow, 'line-arrow'],
  ['both', L.lineBoth, 'line-both'],
  ['dashed', L.lineDashed, 'line-dashed'],
  ['elbow', L.lineElbow, 'line-elbow'],
  ['curve', L.lineCurve, 'line-curve'],
];

/** 관계 종류(K31, 부모 : 자식): 이름·아이콘·화면 읽기 이름. 차례는 CONNECT_PRESETS와 같다 */
export const RELATIONSHIPS = (
  L: UiLabels,
): readonly (readonly [ConnectPreset, string, IconName, string])[] => [
  ['oneToMany', L.relOneToMany, 'rel-one-many', L.relOneToManySpoken],
  ['oneToOneOrMany', L.relOneToOneOrMany, 'rel-one-one-many', L.relOneToOneOrManySpoken],
  ['oneToOne', L.relOneToOne, 'rel-one-one', L.relOneToOneSpoken],
  ['oneToZeroOrOne', L.relOneToZeroOrOne, 'rel-one-zero-one', L.relOneToZeroOrOneSpoken],
  ['identifying', L.relIdentifying, 'rel-identifying', L.relIdentifyingSpoken],
  ['optionalToMany', L.relOptionalToMany, 'rel-zero-one-many', L.relOptionalToManySpoken],
  ['manyToMany', L.relManyToMany, 'rel-many-many', L.relManyToManySpoken],
];

/** 고른 테이블을 새 그룹 하나로 옮긴다(묶음 명령 하나). 만든 뒤 선택을 푼다 */
export function groupSelection(editor: ErdEditor): void {
  const L = busOf(editor).labels;
  const schema = readModel(editor);
  const tableIds = selectedTableIds(schema, editor.getSelection());
  if (tableIds.length === 0) return;
  const n = freeNumber(
    schema.groups.map((g) => g.name),
    `${L.groupName} `,
  );
  const id = freeId(schema, `group_${n}`);
  const result = editor.execute({
    type: 'batch',
    commands: [
      { type: 'addGroup', group: { id, name: `${L.groupName} ${n}` } },
      ...tableIds.map((tableId): Command => ({
        type: 'updateTable',
        tableId,
        set: { groupId: id },
      })),
    ],
  });
  if (result.ok) editor.clearSelection();
}

/** 화면 가운데에 새 테이블 하나(명령 하나). 만든 테이블의 ID, 거부되면 undefined */
export function addTableAtCenter(
  editor: ErdEditor,
  names: Partial<Pick<Table, 'physicalName' | 'logicalName'>> = {},
): string | undefined {
  const command = addTableCommand(
    readModel(editor),
    viewCenter(editor, busOf(editor).canvasHost),
    editor.getView().subjectAreaId,
  );
  for (const c of command.type === 'batch' ? command.commands : [command])
    if (c.type === 'addTable') Object.assign(c.table, names);
  const result = editor.execute(command);
  return result.ok ? result.event?.tables.added[0] : undefined;
}

// @MX:ANCHOR: [AUTO] 내장 부품 editTools 생성 — 도구 단추 하나가 setTool 하나, 만들기 단추 Enter가 execute 하나(대응표 U-96~U-101)
// @MX:REASON: AC-CAN-020이 막대 자식 차례·툴팁·aria-pressed·새 그룹 비활성을 읽는다. 차례나 단추 계약을 바꾸면 그 AC와 대응표가 깨진다
export const createEditTools: UiPartFactory = (slot, editor, subscribe, context) => {
  if (context.readOnly) return () => undefined;
  const doc = slot.ownerDocument;
  const bus = busOf(editor);
  const L = bus.labels;
  const channel = (): ReturnType<typeof canvasToolChannel> => canvasToolChannel(bus.canvasHost);
  const bar = el(doc, 'div', {
    'data-erd-part': 'editTools',
    'data-erd-panel': true,
    role: 'toolbar',
    'aria-label': L.editToolsBar,
  });

  /** 막대가 있는 변 */
  const side = () => toolSide(bus.canvasHost?.parentElement);
  /** 도구 → 그 도구 키의 동작 이름 */
  const toolAction = (tool: Tool): KeyAction =>
    `tool${tool.charAt(0).toUpperCase()}${tool.slice(1)}` as KeyAction;
  /** 툴팁 "이름 (글자)". 호스트가 그 도구 키를 껐으면 이름만 */
  const tip = (label: string, tool: Tool): string => withKey(editor, label, toolAction(tool));
  /** 도구 단추: 누르면 setTool, aria-pressed는 toolchange로 맞춘다 */
  const toolButtons = new Map<Tool, HTMLButtonElement>();
  const toolButton = (tool: Tool, label: string, iconName: IconName): HTMLButtonElement => {
    const node = iconButton(doc, label, iconName, () => editor.setTool(tool), {
      'aria-pressed': 'false',
      'data-erd-tool': tool,
    });
    node.title = tip(label, tool);
    toolButtons.set(tool, node);
    return node;
  };
  /** 화면 가운데에 물건 하나(U-101): 명령 하나, 만든 물건에 초점 */
  const createAtCenter = (kind: 'note' | 'shape' | 'text'): void => {
    const c = viewCenter(editor, bus.canvasHost);
    const size = OBJECT_SIZE[kind];
    const at = { x: c.x - size.w / 2, y: c.y - size.h / 2 };
    const { command, id } = newObjectCommand(editor, kind, at, lastShape);
    if (editor.execute(command).ok) editor.focusElement(id);
  };
  const createTableAtCenter = (): void => void addTableAtCenter(editor);

  const select = toolButton('select', L.toolSelect, 'pointer');
  const hand = toolButton('hand', L.toolHand, 'hand');
  const table = toolButton('table', L.addTable, 'table-add');
  // 그룹 만들기(REQ-UI-021, U-20 규칙 그대로): 고른 테이블을 새 그룹 하나로 옮기는 묶음 명령 하나, 만든 뒤 선택 해제
  const newGroup = iconButton(doc, L.newGroup, 'group', () => groupSelection(editor));
  const relationship = toolButton('relationship', L.toolRelationship, 'link');
  const note = toolButton('note', L.toolNote, 'note');
  const shape = toolButton('shape', L.toolShape, 'shape-rect');
  const text = toolButton('text', L.toolText, 'text');
  const line = toolButton('line', L.toolLine, 'line-arrow');

  // ── 도형 ▾ 모양 고르기(design.md §13.4)·선 ▾ 종류 고르기(K30)·관계 ▾ 종류 고르기(K31): 단추 누름은 마지막 고른 값으로 도구를 켜고,
  // 펼침 표시 누름·ArrowDown은 고르기를 연다. 고르기는 아이콘 단추의 한 줄이고(이름은 title, 화면 읽기 이름이 따로 있으면 aria-label),
  // 단추는 지금 고른 값의 아이콘과 이름을 보인다 ──
  /**
   * 펼침 표시(▾)와 한 줄 고르기 하나. name = 'shape' | 'line' | 'relationship'(속성 이름 data-erd-{name}-menu·-arrow, 항목 data-{name}).
   * 항목의 넷째 값은 화면 읽기 이름이다(없으면 이름 그대로)
   */
  const picker = <K extends string>(
    button: HTMLButtonElement,
    tool: Tool,
    name: 'shape' | 'line' | 'relationship',
    menuLabel: string,
    withLabel: string,
    entries: readonly (readonly [K, string, IconName, string?])[],
    initial: K,
    onPick: (key: K) => void,
  ) => {
    const arrow = icon(doc, 'dropdown');
    arrow.setAttribute(`data-erd-${name}-arrow`, '');
    button.insertBefore(arrow, button.lastChild);
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    const menu = el(doc, 'div', {
      role: 'menu',
      'aria-label': menuLabel,
      'aria-orientation': 'horizontal',
      'data-erd-pop': true,
      'data-erd-panel': true,
      [`data-erd-${name}-menu`]: true,
    });
    menu.hidden = true;
    /** 같은 키로 바꾸는 동안 잠깐 보인 고르기를 닫는 타이머 */
    let peek: ReturnType<typeof setTimeout> | undefined;
    /** 값을 고른다: 엔진 값(onPick), 단추 아이콘·이름·툴팁, 고르기 눌림 표시를 한 번에 맞춘다 */
    const pick = (key: K): void => {
      onPick(key);
      const found = entries.find(([k]) => k === key) ?? entries[0];
      if (!found) return;
      const [, label, iconName, spoken] = found;
      const full = withLabel.replace(`{${name}}`, label);
      button.firstElementChild?.replaceWith(icon(doc, iconName));
      button.setAttribute('aria-label', withLabel.replace(`{${name}}`, spoken ?? label));
      button.title = tip(full, tool);
      const span = button.querySelector('[data-erd-label]');
      if (span) span.textContent = full;
      for (const item of items)
        item.setAttribute('aria-checked', String(item.dataset[name] === key));
    };
    const items = entries.map(([key, label, iconName, spoken]) => {
      const item = el(doc, 'button', {
        type: 'button',
        role: 'menuitemradio',
        tabindex: -1,
        title: tip(label, tool),
        'aria-label': spoken ?? label,
        'aria-checked': String(key === initial),
        [`data-${name}`]: key,
      });
      item.append(icon(doc, iconName));
      item.addEventListener('click', () => {
        pick(key);
        close(true);
        editor.setTool(tool);
      });
      return item;
    });
    menu.append(...items);
    pick(initial);
    /**
     * 고르기를 막대에서 캔버스 쪽으로 편다. 막대가 위·아래면 단추 왼쪽에 맞추되, 창이 좁으면 오른쪽 끝이 잘리지 않게 왼쪽으로 당긴다.
     * 막대가 옆이면 단추 높이에 맞춰 옆으로 편다
     */
    const place = (): void => {
      const at = side();
      const beside = at === 'left' || at === 'right';
      menu.style.cssText = beside
        ? `top:${button.offsetTop}px;bottom:auto;${at}:calc(100% + 4px)`
        : at === 'top'
          ? 'top:calc(100% + 4px);bottom:auto'
          : '';
      if (beside) return;
      const area = (slot.parentElement ?? slot).getBoundingClientRect();
      const room = area.right - 8 - bar.getBoundingClientRect().left - menu.offsetWidth;
      menu.style.left = `${area.width > 0 ? Math.min(button.offsetLeft, room) : button.offsetLeft}px`;
    };
    const open = (): void => {
      menu.hidden = false;
      place();
      button.setAttribute('aria-expanded', 'true');
      applyTheme(menu, editor);
      const at = items.find((b) => b.getAttribute('aria-checked') === 'true') ?? items[0];
      at?.focus();
    };
    const close = (refocus: boolean): void => {
      clearTimeout(peek);
      if (menu.hidden) return;
      menu.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      if (refocus) button.focus();
    };
    // 펼침 표시를 누르면 도구를 켜지 않고 메뉴만 연다(단추 click보다 먼저 받아 막는다)
    button.addEventListener(
      'click',
      (event) => {
        if (!arrow.contains(event.target as Node)) return;
        event.stopImmediatePropagation();
        if (menu.hidden) open();
        else close(false);
      },
      true,
    );
    // 한 줄 고르기: 좌우(위아래도) 방향키로 돌며 옮기고, Enter·Space는 단추 click(고르기), Escape는 닫고 그 단추로
    menu.addEventListener('keydown', (event) => {
      const at = items.indexOf(doc.activeElement as HTMLButtonElement);
      const to = wrapIndex(event.key, at, items.length, 'xy');
      if (event.key === 'Escape' && !isComposingKey(event, false)) close(true);
      else if (to < 0) return;
      else items[to]?.focus();
      event.preventDefault();
      event.stopPropagation();
    });
    /** 고르기·단추 밖 누름이면 닫는다 */
    const outside = (target: Node | null): void => {
      if (!menu.hidden && target && !menu.contains(target) && !button.contains(target))
        close(false);
    };
    /** 다음 종류로 바꾼다(끝이면 처음). 고르기가 닫혀 있으면 초점을 옮기지 않고 잠깐 보여 무엇으로 바뀌었는지 알린다 */
    const next = (): void => {
      const at = items.findIndex((b) => b.getAttribute('aria-checked') === 'true');
      const item = items[(at + 1) % items.length];
      const key = item?.dataset[name] as K | undefined;
      if (!item || key === undefined) return;
      pick(key);
      if (menu.contains(doc.activeElement)) {
        item.focus();
        return;
      }
      menu.hidden = false;
      place();
      applyTheme(menu, editor);
      clearTimeout(peek);
      peek = setTimeout(() => {
        // 그사이 고르기 안으로 초점이 들어왔으면 열어 둔다
        if (!menu.contains(doc.activeElement)) close(false);
      }, PEEK_MS);
    };
    return { menu, open, close, next, outside, pick };
  };

  let lastShape: ShapeKind = 'rect';
  const shapeMenu = picker(
    shape,
    'shape',
    'shape',
    L.shapeMenu,
    L.toolShapeWith,
    SHAPES(L),
    lastShape,
    (kind) => {
      lastShape = kind;
      channel()?.setShapeKind(kind);
    },
  );
  // 선 종류(K30): 새 선마다 그 종류의 값(모양·화살촉·점선). 처음은 "화살표"(직선·끝 화살촉, 예전 선 도구와 같다)
  const lineMenu = picker(
    line,
    'line',
    'line',
    L.lineMenu,
    L.toolLineWith,
    LINES(L),
    'arrow',
    (preset) => {
      channel()?.setLineStyle(LINE_PRESETS[preset]);
    },
  );
  // 관계 종류(K31): 관계 도구의 두 번 고르기와 연결 드래그가 그 종류로 관계를 만든다. 처음은 1 : 0..N(예전 고정 값)
  const relationshipMenu = picker(
    relationship,
    'relationship',
    'relationship',
    L.relationshipMenu,
    L.toolRelationshipWith,
    RELATIONSHIPS(L),
    DEFAULT_CONNECT_PRESET,
    (preset) => {
      channel()?.setConnectPreset(preset);
    },
  );
  const menus = [shapeMenu, lineMenu, relationshipMenu];
  /** 켜져 있는 도구의 키를 다시 눌렀다: 종류가 있는 도구면 다음 종류로 */
  const again = (tool: Tool): void => {
    if (tool === 'shape') shapeMenu.next();
    else if (tool === 'line') lineMenu.next();
    else if (tool === 'relationship') relationshipMenu.next();
  };
  channel()?.onToolAgain(again);
  // 연결 손잡이의 부채꼴에서 고른 종류를 막대 단추에도 보인다
  channel()?.onConnectPreset(relationshipMenu.pick);
  const onPointerDown = (event: Event): void => {
    const target = event.target as Node | null;
    for (const m of menus) m.outside(target);
  };
  doc.addEventListener('pointerdown', onPointerDown, true);

  bar.append(
    select,
    hand,
    separator(doc),
    table,
    newGroup,
    relationship,
    separator(doc),
    note,
    shape,
    text,
    line,
    shapeMenu.menu,
    lineMenu.menu,
    relationshipMenu.menu,
  );
  slot.appendChild(bar);
  applyTheme(bar, editor);
  const offTips = attachButtonTips(
    slot,
    bar,
    editor,
    () => (({ left: 'right', right: 'left', top: 'below', bottom: 'above' }) as const)[side()],
  );

  // ── 키: 방향키 roving(위 툴바와 같은 규칙, 끝에서 멈춤), 만들기 단추 Enter = 화면 가운데에 만들기, 도형 ArrowDown = 메뉴 ──
  const roving = (): HTMLButtonElement[] =>
    [...bar.querySelectorAll<HTMLButtonElement>(':scope > button')].filter((b) => !b.disabled);
  const setCurrent = (current: HTMLElement): void => {
    for (const b of bar.querySelectorAll<HTMLButtonElement>(':scope > button'))
      b.tabIndex = b === current ? 0 : -1;
  };
  bar.addEventListener('focusin', (event) => {
    const target = event.target as HTMLElement;
    if (target.parentElement === bar) setCurrent(target);
  });
  // 막대에 초점이 있어도 도구 글자 키가 듣는다(캔버스와 같은 규칙: 켜져 있으면 다음 종류). 한글 자판이면 key 대신 code로 안다
  bar.addEventListener('keydown', (event) => {
    if (modified(event) || event.shiftKey) return;
    if (event.isComposing) return;
    for (const tool of toolButtons.keys()) {
      const keys = channel()?.actionKeys(toolAction(tool)) ?? [];
      if (!keys.some((k) => k === event.key.toUpperCase() || `Key${k}` === event.code)) continue;
      event.preventDefault();
      if (event.repeat) return;
      if (editor.getTool() === tool) again(tool);
      else editor.setTool(tool);
      return;
    }
  });
  bar.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    if (target.parentElement !== bar || isComposingKey(event, false)) return;
    if (modified(event)) return;
    // 옆에 선 막대는 위아래로 옮기고 캔버스 쪽 화살표로 고르기를 연다
    const at = side();
    const beside = at === 'left' || at === 'right';
    const step = [
      beside ? 'ArrowUp' : 'ArrowLeft',
      '',
      beside ? 'ArrowDown' : 'ArrowRight',
    ].indexOf(event.key);
    if (step >= 0) {
      const list = roving();
      const next = list[list.indexOf(target as HTMLButtonElement) + step - 1];
      event.preventDefault();
      if (!next) return;
      setCurrent(next);
      next.focus();
      return;
    }
    const menuOf =
      target === shape
        ? shapeMenu
        : target === line
          ? lineMenu
          : target === relationship
            ? relationshipMenu
            : null;
    if (
      event.key === (beside ? (at === 'left' ? 'ArrowRight' : 'ArrowLeft') : 'ArrowDown') &&
      menuOf
    ) {
      event.preventDefault();
      menuOf.open();
      return;
    }
    if (event.key !== 'Enter') return;
    if (target === table) createTableAtCenter();
    else if (target === note) createAtCenter('note');
    else if (target === shape) createAtCenter('shape');
    else if (target === text) createAtCenter('text');
    else if (target === relationship) {
      // 관계 잇기 Enter: 도구를 켜고 초점을 캔버스로(design.md §4.4 키보드 길)
      editor.setTool('relationship');
      bus.canvasHost?.focus();
    } else return;
    event.preventDefault();
  });

  // ── 상태 맞추기: 눌림(toolchange), 그룹 만들기 켜짐(선택·모델) ──
  const syncTool = (tool: Tool): void => {
    for (const [name, node] of toolButtons)
      node.setAttribute('aria-pressed', String(name === tool));
    // 다른 도구로 바뀌면 잠깐 보인 고르기 줄을 닫는다(초점이 안에 있으면 둔다)
    for (const m of menus) if (!m.menu.contains(doc.activeElement)) m.close(false);
  };
  const syncGroup = (): void => {
    newGroup.disabled = selectedTableIds(readModel(editor), editor.getSelection()).length === 0;
  };
  // 자리가 바뀌면 열린 고르기를 닫고 막대 방향을 알린다
  const syncSide = (): void => {
    for (const m of menus) m.close(false);
    bar.setAttribute('aria-orientation', /left|right/.test(side()) ? 'vertical' : 'horizontal');
  };
  bus.toolListeners.add(syncSide);
  bus.narrowListeners.add(syncSide);
  syncSide();
  syncTool(editor.getTool());
  syncGroup();
  setCurrent(select);
  const offs = [
    subscribe('toolchange', syncTool),
    subscribe('selectionchange', syncGroup),
    subscribe('change', syncGroup),
  ];
  const onTheme = (): void => {
    applyTheme(bar, editor);
    for (const m of menus) applyTheme(m.menu, editor);
  };
  bus.themeListeners.add(onTheme);
  return () => {
    for (const off of offs) off();
    bus.themeListeners.delete(onTheme);
    bus.toolListeners.delete(syncSide);
    bus.narrowListeners.delete(syncSide);
    doc.removeEventListener('pointerdown', onPointerDown, true);
    offTips();
    channel()?.onToolAgain(null);
    channel()?.onConnectPreset(null);
    for (const m of menus) m.close(false);
    bar.remove();
  };
};
