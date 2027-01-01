// 부품 붙이기·떼기 (SPEC-UI-001 design.md §1·§2, REQ-UI-001·002).
// 에디터 루트 = 캔버스 호스트(createErd가 받은 요소)의 부모. 부품 자리는 캔버스 호스트의 형제로 넣는다. 자식으로 넣으면
// 부품 입력칸의 키가 엔진의 캔버스 호스트 키 처리로 올라가고, 툴바가 탭 순서에서 캔버스 뒤로 밀린다(design.md §1).
// 자리는 루트 위 절대 위치이고 자리 자체는 포인터를 받지 않는다(부품 요소만 받음). 그래서 캔버스 입력을 가로막지 않는다.
import type { ErdUiAttach } from '../editor/create-erd.js';
import type { ErdEditor, ViewInsets } from '../editor/types.js';
import { canvasToolChannel, editorHost } from '../editor/ui-host.js';
import { attachAreaStrip } from './area-strip.js';
import { applyTheme, busOf } from './bus.js';
import { resolveLabels } from './labels.js';
import { applyLayout, contentWidth, hasHostLayout, isNarrow, layoutVar } from './layout.js';
import { attachHostMenu } from './menu.js';
import { builtinPart } from './parts.js';
import { attachPluginHost } from './dialog.js';
import { attachPluginPanels } from './plugin-panels.js';
import { attachRegions } from './regions.js';
import { UI_STYLE_TEXT } from './style.js';
import { attachViewDock, createGrip } from './view-dock.js';
import { type FitSink, type FitTools, watchFitInsets, watchToolbarInset } from './view-insets.js';
import { attachToolDock, toolSide } from './tool-dock.js';
import { attachWing } from './wing.js';
import {
  UI_PART_NAMES,
  type UiHandle,
  type UiOptions,
  type UiPartName,
  type UiSubscribe,
} from './types.js';

/** 붙박이 배치가 루트에 켜는 안쪽 변수(style.ts). 띄운 배치와 좁은 배치에는 없어서 대체값이 쓰인다 */
const dock = (name: 'edge' | 'top' | 'bottom', fallback: string): string =>
  `var(--erd-dock-${name},${fallback})`;
/** 붙일 때 루트 폭(CSS px)이 이보다 넓으면 오른쪽 날개를 연 채 시작한다 */
const WING_OPEN = 1000;
/** 캔버스 호스트 앞에 두는 부품(탭 순서에서 캔버스보다 먼저) */
const BEFORE_HOST: ReadonlySet<UiPartName> = new Set(['toolbar', 'importExportMenu']);
/** 캔버스 위에 겹치는 한 층(data-erd-layer="overlay") 안에 두는 부품 */
const IN_LAYER: ReadonlySet<UiPartName> = new Set(['tooltip', 'inlineEditor', 'contextMenu']);
// @MX:NOTE: [AUTO] 자리 위치(루트 기준): 툴바는 왼쪽 위에서 속성 패널 폭(300 + 여백) 앞까지, 속성 패널은 오른쪽 위에서 보기 카드 위까지,
// 메뉴는 열 때 연 버튼 아래로 옮긴다(menu.ts). SPEC-UI-002: 값마다 CSS 변수(layout.ts 표)이고 대체값은 지금 값 그대로다(REQ-UIH-001).
// 확대 버튼·미니맵 두 자리는 보기 카드(SPEC-VIEW-001 design.md §3.2) 안 흐름 배치라 위치·쌓임 인라인이 없고 카드가 갖는다(VIEW_CARD_POSITION).
// 겹침 층 안 자리는 부품이 그릴 때 위치를 정한다
const SLOT_POSITION: Readonly<Record<UiPartName, string>> = {
  toolbar: `top:${layoutVar('toolbarTop', dock('edge', '8px'))};left:${layoutVar('toolbarLeft', dock('edge', '8px'))};right:${layoutVar('toolbarRight', dock('edge', '324px'))}`,
  importExportMenu: `top:${layoutVar('menuTop', '48px')};left:${layoutVar('menuLeft', '8px')}`,
  inspector: `top:${layoutVar('inspectorTop', dock('top', '8px'))};right:${layoutVar('inspectorRight', dock('edge', '8px'))};bottom:${layoutVar('inspectorBottom', dock('bottom', '256px'))}`,
  zoomButtons: '',
  minimap: '',
  editTools:
    'left:calc(50% - var(--erd-dock-side, 0px) / 2);bottom:calc(var(--erd-area-strip-h, 0px) + 8px);transform:translateX(-50%);z-index:calc(var(--erd-ui-z, 0) + 3)',
  tooltip: 'left:0;top:0',
  inlineEditor: 'left:0;top:0',
  contextMenu: 'left:0;top:0',
};
/** 루트 안 자리와 겹침 층의 쌓임(design.md §5.1). 기본 auto라 그리기 순서가 지금과 같다(DD4) */
const STACK = `z-index:${layoutVar('zIndex', 'auto')}`;
/** 보기 카드에 드는 두 부품(SPEC-VIEW-001 design.md §3.2) */
const IN_VIEW_CARD: ReadonlySet<UiPartName> = new Set(['zoomButtons', 'minimap']);
/** 보기 카드 자리: 지도 칸이 붙으면 미니맵 변수, 아니면(minimap: false) 확대 버튼 변수(design.md §3.2 변수와 자리 장치) */
const VIEW_CARD_POSITION = (withMap: boolean): string =>
  withMap
    ? `right:${layoutVar('minimapRight', 'calc(var(--erd-dock-side,0px) + var(--erd-tools-card,0px) + 8px)')};bottom:${layoutVar('minimapBottom', '8px')}`
    : `right:${layoutVar('zoomRight', '8px')};bottom:${layoutVar('zoomBottom', layoutVar('minimapBottom', '8px'))}`;
// @MX:NOTE: [AUTO] 바깥 툴바 자리(design.md §4.1, DD5·DD6): 컨테이너 맨 끝의 흐름 배치. 안쪽 거리 변수와 --erd-ui-z는 쓰지 않는다
// (컨테이너는 루트 밖일 수 있어 루트 변수를 상속하지 않는다). z-index 2의 쌓임 맥락이 팝업(더 보기·검색 결과·메뉴)을 에디터 자리 위에 그린다
const OUTER_TOOLBAR = 'position:relative;z-index:2;pointer-events:none';

/** toolbarContainer 값 검사(design.md §2): 요소이고 캔버스 호스트도 그 안도 아니면 그 요소, 아니면 null(예외 없이 무시) */
function toolbarContainerOf(value: unknown, canvasHost: HTMLElement): HTMLElement | null {
  if (typeof value !== 'object' || value === null) return null;
  const el = value as HTMLElement;
  if (el.nodeType !== 1 || typeof el.appendChild !== 'function') return null;
  return canvasHost.contains(el) ? null : el;
}
// @MX:NOTE: [AUTO] 호스트 계약(design.md §5): 캔버스 호스트는 위치 지정 요소가 아니어야 한다(앞에 둔 툴바·메뉴 자리를 덮음).
// 어기고 루트의 계산된 --erd-ui-z가 양의 정수가 아니면(빈 값·0·auto) mount마다 한 번 경고한다. 호스트·루트 스타일은 바꾸지 않는다(DD15)
const HOST_WARNING =
  'erd-js: the canvas host is a positioned element, so it paints over the built-in UI slots placed before it. ' +
  'Keep the canvas host non-positioned, or set --erd-ui-z (for example 1) on the editor root.';

function warnPositionedHost(win: Window | null, canvasHost: HTMLElement, root: HTMLElement): void {
  if (!win) return;
  const position = win.getComputedStyle(canvasHost).position;
  if (position === '' || position === 'static') return;
  const z = win.getComputedStyle(root).getPropertyValue('--erd-ui-z').trim();
  if (/^[1-9]\d*$/.test(z)) return;
  console.warn(HOST_WARNING);
}

const STYLE_ATTRIBUTE = 'data-erd-js-ui';
/** 자리는 포인터를 받지 않고 부품 요소만 받는다(design.md §1). 문서마다 한 번 넣는다 */
const STYLE_TEXT = UI_STYLE_TEXT;

/** UI가 붙어 있는 에디터 */
const mounted = new WeakSet<object>();

// @MX:NOTE: [AUTO] nonce 규칙(SPEC-UI-002 design.md §7.1, REQ-UIH-017): 요소 없음 → 만든다(nonce가 있으면 달고), nonce 없는 요소 + nonce 있음 →
// 같은 글의 nonce 요소로 같은 자리에서 바꾼다, 그 밖에는 그대로(먼저 있는 nonce 유지). nonce는 문서에 넣기 전 내용 속성으로 달고,
// 읽을 때는 IDL nonce(브라우저는 내용 속성을 비울 수 있음)와 내용 속성(happy-dom 21.0.4에는 IDL이 없음)을 함께 본다(plan.md R16)
function ensureStyle(doc: Document, nonce: string): void {
  const existing = doc.querySelector<HTMLStyleElement>(`style[${STYLE_ATTRIBUTE}]`);
  if (existing && (!nonce || existing.nonce || existing.getAttribute('nonce'))) return;
  const style = doc.createElement('style');
  style.setAttribute(STYLE_ATTRIBUTE, '');
  if (nonce) style.setAttribute('nonce', nonce);
  style.textContent = STYLE_TEXT;
  if (existing) existing.replaceWith(style);
  else (doc.head ?? doc.documentElement).appendChild(style);
}

// @MX:ANCHOR: [AUTO] 부품 생성 계약의 진입점 — 내장 부품과 호스트 부품이 모두 여기서 같은 인자(자리, 공개 API, 구독, 맥락)로 붙는다
// @MX:REASON: createErd 옵션 ui(erdUi), React·마크다운 래퍼(M2·M5), AC-UI-001~003 시험이 모두 이 함수를 거친다. 자리 순서(탭 순서)와 해제 순서를 바꾸면 F6 구역 이동(M4)과 대응표 감시(M3)가 깨진다
/**
 * 에디터에 내장 UI를 붙인다. 옵션을 주지 않은 부품은 내장 부품을 붙이고, false면 붙이지 않고, 생성 함수면 호스트 부품으로 바꾼다.
 * 에디터는 createErd로 만든 것이어야 하고 캔버스 호스트에 부모 요소(에디터 루트)가 있어야 한다. 한 에디터에는 한 번만 붙는다.
 * 캔버스 호스트는 위치 지정 요소가 아니어야 한다(루트 안 툴바·메뉴 자리를 덮는다). 꼭 위치 지정해야 하면 에디터 루트에 `--erd-ui-z`를
 * 양의 정수(예: 1)로 준다. 어기면 mount마다 console.warn을 한 번 낸다(SPEC-UI-002 design.md §5)
 */
export function mountUi(editor: ErdEditor, options: UiOptions = {}): UiHandle {
  const host = editorHost(editor);
  if (!host) throw new TypeError('mountUi: editor was not created by createErd');
  const canvasHost = host.canvasHost;
  const root = canvasHost.parentElement;
  if (!root) throw new Error('mountUi: canvas host has no parent element (editor root)');
  if (mounted.has(editor)) throw new Error('mountUi: UI is already mounted on this editor');
  mounted.add(editor);

  const doc = root.ownerDocument;
  // 빈 문자열과 문자열이 아닌 값은 nonce 없음으로 본다(design.md §2)
  ensureStyle(doc, typeof options.styleNonce === 'string' ? options.styleNonce : '');
  // 내장 부품끼리의 연결점(bus.ts)에 캔버스 호스트를 둔다(두 번 누름·포인터 위치·크기를 읽는다)
  const bus = busOf(editor);
  bus.canvasHost = canvasHost;
  bus.labels = resolveLabels(options.labels);
  // 메뉴를 끄면 내장 툴바가 가져오기·내보내기 버튼을 만들지 않는다(DD7). 호스트 부품이면 버튼을 만들고 메뉴 자리를 그 팝업으로 쓴다
  // (SPEC-UI-003 개정 W4). 부품을 만들기 전에 적는다
  bus.history = options.history ?? null;
  bus.shortcuts = options.shortcuts ?? {};
  bus.toolbarHide = options.toolbarHide ?? [];
  bus.menuBuiltin = (options.importExportMenu ?? true) === true;
  bus.menuHost = typeof options.importExportMenu === 'function';
  // 비었을 때 숨김이 기본이다(2026-12-09 사용자 결정). 'show'일 때만 선택 없이도 보인다. 내장 속성 패널이 읽는다
  bus.hideEmptyInspector = options.inspectorWhenEmpty !== 'show';
  const container = toolbarContainerOf(options.toolbarContainer, canvasHost);
  // 자리 변수를 루트에 적는다(design.md §3.3). 되돌리기는 해제 때 루트 position 되돌리기와 같은 자리에서 한다
  const restoreLayout = applyLayout(root, options.layout);
  const previousPosition = root.style.position;
  const computed = doc.defaultView?.getComputedStyle(root).position ?? '';
  const setPosition = computed === '' || computed === 'static';
  if (setPosition) root.style.position = 'relative';
  // 좁은 배치(SPEC-EDIT-001 REQ-EDIT-018·019, design.md §6): 부품을 만들기 전에 정한다
  const setNarrow = (narrow: boolean): void => {
    bus.narrow = narrow;
    root.toggleAttribute('data-erd-narrow', narrow);
    root.toggleAttribute('data-erd-docked', bus.docked && !narrow);
  };
  // 날개를 여닫는 단추와 아래 탭 띠가 내장 툴바에 딸려 있으므로 내장 툴바가 있을 때만 붙박이다
  bus.docked =
    options.arrangement !== 'floating' &&
    (options.toolbar ?? true) === true &&
    !hasHostLayout(root);
  // 붙박이 날개의 속성 탭은 선택이 없으면 "선택 없음"을 보인다
  if (bus.docked) bus.hideEmptyInspector = false;
  setNarrow(isNarrow(root));
  let lastWidth = contentWidth(root);

  const offs = new Set<() => void>();
  const subscribe: UiSubscribe = (type, listener) => {
    const off = editor.on(type, listener);
    offs.add(off);
    return () => {
      if (offs.delete(off)) off();
    };
  };
  const slots = new Map<UiPartName, HTMLElement>();
  const disposers: (() => void)[] = [];
  /** 넣은 요소(루트 안 자리와 겹침 층, 바깥 툴바 자리와 그 안 메뉴 자리). 해제 때 이것만 지운다 — 컨테이너와 그 다른 자식은 그대로 */
  const inserted: HTMLElement[] = [];
  let layer: HTMLElement | null = null;
  /** 보기 카드와 손잡이 막대(지도·줄이 함께 붙을 때만, design.md §3.6) */
  let card: HTMLElement | null = null;
  let grip: HTMLElement | null = null;
  const mapOn = (options.minimap ?? true) !== false;
  const rowOn = (options.zoomButtons ?? true) !== false;
  /** 확대 단추를 아래 탭 띠의 오른쪽 끝에 붙인다(내장 툴바가 있어 띠가 생길 때). 카드에는 미니맵만 남는다 */
  const rowInStrip = bus.docked && rowOn;
  /** 캔버스 호스트 뒤에 넣은 마지막 요소. 다음 자리는 그 뒤에 넣는다 */
  let after: Element = canvasHost;
  let destroyed = false;

  const insertAfterHost = (el: HTMLElement): void => {
    root.insertBefore(el, after.nextSibling);
    after = el;
    inserted.push(el);
  };
  const place = (slot: HTMLElement, part: UiPartName): void => {
    // 바깥 툴바(design.md §4.2): 툴바 자리는 컨테이너 맨 끝, 메뉴 자리는 그 툴바 자리 안(DD6 — 메뉴 위치 계산의 기준이 툴바 자리)
    const toolbarSlot = slots.get('toolbar');
    if (container && part === 'toolbar') {
      container.appendChild(slot);
      inserted.push(slot);
    } else if (container && part === 'importExportMenu' && toolbarSlot) {
      toolbarSlot.appendChild(slot);
      inserted.push(slot);
    } else if (BEFORE_HOST.has(part)) {
      root.insertBefore(slot, canvasHost);
      inserted.push(slot);
    } else if (IN_LAYER.has(part)) {
      if (!layer) {
        layer = doc.createElement('div');
        layer.dataset.erdLayer = 'overlay';
        layer.style.cssText = `position:absolute;inset:0;pointer-events:none;overflow:hidden;${STACK}`;
        insertAfterHost(layer);
      }
      layer.appendChild(slot);
    } else if (rowInStrip && part === 'zoomButtons') {
      slot.setAttribute('data-erd-in-strip', '');
      if (mapOn) slot.dataset.erdMap = 'true';
      insertAfterHost(slot);
    } else if (IN_VIEW_CARD.has(part)) {
      // 보기 카드(design.md §3.2): 두 자리 가운데 처음 붙는 것이 만든다. DOM 차례는 막대 → 확대 버튼 → 미니맵(보이는 차례는 CSS order)
      if (!card) {
        card = doc.createElement('div');
        card.setAttribute('data-erd-view-card', '');
        card.style.cssText = `position:absolute;${STACK};${VIEW_CARD_POSITION(mapOn)}`;
        if (!mapOn) card.setAttribute('data-erd-no-map', '');
        if (!rowOn) card.setAttribute('data-erd-no-row', '');
        if (rowInStrip) card.setAttribute('data-erd-map-only', '');
        if (!doc.fullscreenEnabled) card.setAttribute('data-erd-no-fs', '');
        if (mapOn && rowOn) {
          grip = createGrip(doc, bus.labels.viewMove);
          card.appendChild(grip);
        }
        insertAfterHost(card);
      }
      card.appendChild(slot);
    } else {
      insertAfterHost(slot);
    }
  };

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    const errors: unknown[] = [];
    // 붙인 순서의 반대로 뗀다. 한 부품이 실패해도 나머지를 모두 정리한다
    for (const dispose of disposers.reverse()) {
      try {
        dispose();
      } catch (error) {
        errors.push(error);
      }
    }
    for (const off of offs) off();
    offs.clear();
    for (const el of inserted) el.remove();
    slots.clear();
    bus.canvasHost = null;
    bus.docked = false;
    setNarrow(false);
    if (setPosition) root.style.position = previousPosition;
    restoreLayout();
    mounted.delete(editor);
    if (errors.length > 0) throw errors[0];
  };

  const toolbarOn = (options.toolbar ?? true) !== false;
  let toolbarBar: HTMLElement | null = null;
  // @MX:NOTE: [AUTO] 붙이는 동안의 여백 알림(위 툴바, 아래 탭 띠·편집 도구 막대)을 모아 붙이기 끝에 setViewInsets 한 번으로 보낸다.
  // 엔진의 처음 한 번 다시 맞춤(SPEC-UI-005 REQ-FIT-004)은 첫 변경 한 번만 쓰므로, 따로 보내면 위쪽만 피해 맞추고 아래 막대에
  // 내용이 붙었다(SPEC-CANVAS-001 2026-12-09 보고). 붙인 뒤의 알림은 곧바로 엔진에 간다
  let pendingInsets: Partial<ViewInsets> | null = {};
  // 이 감시들이 쓴 값까지 아는 지금 여백(맞춤 여백 감시가 카드 자리를 고를 때 엔진을 부르지 않고 읽는다)
  let known: ViewInsets | null = null;
  const insetSink: FitSink = {
    getViewInsets: () => ({ ...editor.getViewInsets(), ...(pendingInsets ?? {}) }),
    setViewInsets(next) {
      known = { ...(known ?? editor.getViewInsets()), ...next };
      if (pendingInsets) Object.assign(pendingInsets, next);
      else editor.setViewInsets(next);
    },
    peekInsets: () => (known ??= editor.getViewInsets()),
    setBarBottom: (px) => canvasToolChannel(canvasHost)?.setBarBottom(px),
    getContentBounds: () => editor.getContentBounds(),
    on: (type, listener) => editor.on(type, listener),
  };
  try {
    for (const part of UI_PART_NAMES) {
      const option = options[part] ?? true;
      if (option === false) continue;
      // 메뉴는 툴바 안에서 열린다: 툴바를 끄면 메뉴도 붙이지 않는다(design.md §2)
      if (part === 'importExportMenu' && !toolbarOn) continue;
      const slot = doc.createElement('div');
      slot.dataset.erdSlot = part;
      slot.style.cssText =
        container && part === 'toolbar'
          ? OUTER_TOOLBAR
          : IN_VIEW_CARD.has(part)
            ? 'pointer-events:none'
            : IN_LAYER.has(part) || part === 'editTools'
              ? `position:absolute;pointer-events:none;${SLOT_POSITION[part]}`
              : `position:absolute;pointer-events:none;${STACK};${SLOT_POSITION[part]}`;
      // 미니맵은 보조 기술에서 숨긴다(design.md §4.4)
      if (part === 'minimap') slot.setAttribute('aria-hidden', 'true');
      place(slot, part);
      slots.set(part, slot);
      const factory = option === true ? builtinPart : option;
      const dispose = factory(slot, editor, subscribe, { part, readOnly: host.readOnly });
      if (typeof dispose === 'function') disposers.push(dispose);
      // 플러그인 패널 모음(SPEC-PLUGIN-002 §5.2): 속성 패널 자리 안, 부품(내장·교체) 뒤. 꺼진 속성 패널이면 자리가 없어 붙지 않는다
      if (part === 'inspector') disposers.push(attachPluginPanels(slot, editor, subscribe));
      if (part === 'inspector' && bus.docked)
        disposers.push(
          attachWing(
            slot,
            root,
            editor,
            subscribe,
            options.wingTabs ?? [],
            lastWidth >= WING_OPEN,
            host.readOnly,
          ),
        );
      // 루트 안 내장 툴바만 캔버스 위쪽을 덮는 높이를 알린다(SPEC-UI-005 REQ-FIT-007·009). 바깥 툴바·호스트 부품은 덮지 않거나 호스트가 안다
      const bar =
        part === 'toolbar' && !container && option === true
          ? slot.querySelector<HTMLElement>('[data-erd-part="toolbar"]')
          : null;
      if (bar) toolbarBar = bar;
      // 호스트 가져오기·내보내기 부품: 메뉴 자리 자신을 "파일" 단추의 팝업으로(호스트 부품이 받은 자리 요소는 그대로, design.md §16.5)
      if (part === 'importExportMenu' && option !== true)
        disposers.push(attachHostMenu(slot, editor));
    }
    // 그리기 도구 막대의 자리(tool-dock.ts)는 붙박이 배치에서만 고른다
    const toolBar =
      options.editTools === undefined || options.editTools === true
        ? (slots.get('editTools')?.querySelector<HTMLElement>('[data-erd-part="editTools"]') ??
          null)
        : null;
    if (toolBar && bus.docked)
      disposers.push(
        attachToolDock(toolBar, root, bus, options.toolPlacement, options.onToolPlacement),
      );
    const fitTools: FitTools | undefined = toolBar
      ? { bar: toolBar, side: () => toolSide(root), moved: bus.toolListeners }
      : undefined;
    if (toolbarBar) disposers.push(watchToolbarInset(toolbarBar, canvasHost, insetSink, fitTools));
    // 속성 패널을 끄면 날개가 없다
    if (bus.wingToggle && !bus.wing) bus.wingToggle.hidden = true;
    // F6 구역 이동·속성 패널 Escape 복귀(design.md §4.6.1): 부품을 모두 붙인 뒤 에디터 루트에 단다. 떼기는 맨 먼저다.
    // 바깥 툴바면 루트로 올라가지 않는 키를 받으려고 툴바 자리에도 단다(SPEC-UI-002 design.md §4.3)
    // 손잡이 막대 옮기기·붙기·접기(design.md §3.4·§3.6). 부품 뒤에 붙여 해제는 부품보다 먼저다
    if (card && grip) disposers.push(attachViewDock(card, grip, root, canvasHost, bus));
    // @MX:NOTE: [AUTO] 아래 탭 띠(SPEC-AREA-001 design.md §4.1): 내장 툴바가 붙을 때만(루트 안이든 바깥 컨테이너든) 루트 안 카드 뒤·겹침 층 앞에 둔다.
    // 루트의 data-erd-has-strip이 띠 높이 변수 --erd-area-strip-h(32, 툴바 숨김이면 0)를 켜고, 카드·좁은 속성 패널 아래와 카드 붙기 R이 그 값을 쓴다
    let strip: HTMLElement | null = null;
    if (toolbarOn && (options.toolbar ?? true) === true) {
      const area = attachAreaStrip(canvasHost, editor, host.readOnly);
      // 쌓임은 style.ts 층 차례(고정 패널 3, --erd-ui-z를 바탕으로 더함)가 정한다
      strip = area.strip;
      root.insertBefore(strip, (layer as HTMLElement | null) ?? after.nextSibling);
      inserted.push(strip);
      root.setAttribute('data-erd-has-strip', '');
      root.toggleAttribute('data-erd-row-in-strip', rowInStrip);
      disposers.push(area.dispose, () => {
        root.removeAttribute('data-erd-has-strip');
        root.removeAttribute('data-erd-row-in-strip');
      });
    }
    // @MX:NOTE: [AUTO] 맞춤 여백 감시 하나(K26 — SPEC-CANVAS-001 run, SPEC-UI-005 결정 2 개정): 아래 막대(띠·편집 도구 막대), 보기 카드(미니맵·확대 단추),
    // 보이는 속성 패널을 피해 처음 맞춤·fitAll이 내용을 놓는다. 숨거나 접힌 부품은 없음으로 친다
    const partOf = (part: UiPartName): HTMLElement | null =>
      slots.get(part)?.querySelector<HTMLElement>(`[data-erd-part="${part}"]`) ?? null;
    const bars = strip ? [strip] : [];
    // 손잡이 막대도 카드의 일부다: 미니맵 위 16 px 띠 밑에 내용이 숨지 않게 함께 피한다(부품이 숨으면 막대도 숨는다)
    const cardParts = [grip, partOf('minimap'), partOf('zoomButtons')].filter(
      (e): e is HTMLElement => e !== null,
    );
    const panel = bus.docked ? (slots.get('inspector') ?? null) : partOf('inspector');
    if (bars.length > 0 || cardParts.length > 0 || panel || fitTools)
      disposers.push(
        watchFitInsets(
          { bars, tools: fitTools ?? null, card: cardParts, inspector: panel },
          canvasHost,
          insetSink,
        ),
      );
    // 모은 여백을 한 번에(바뀐 값이 없으면 부르지 않는다, REQ-FIT-008)
    const mountInsets = pendingInsets;
    pendingInsets = null;
    if (Object.keys(mountInsets).length > 0) editor.setViewInsets(mountInsets);
    // 미니맵은 마운트 폭 < 600이면 접힌 채 시작한다(자리 변수와 무관, DE12). 뒤의 폭 변화로는 접거나 펴지 않는다
    if (lastWidth < 600) bus.viewFold?.toggle();
    // @MX:WARN: [AUTO] 루트 크기 관찰은 폭이 바뀔 때만 좁은 배치를 다시 정한다(마운트 뒤 자리 변수 변경은 다음 폭 변화 때 반영, spec.md §5.4)
    // @MX:REASON: 관찰자는 해제 때 끊어야 한다(끊지 않으면 뗀 에디터의 루트를 계속 잡고 속성 패널 듣개를 부른다). 같은 값이면 표시를 건드리지 않는다(B9)
    const win = doc.defaultView;
    if (win && 'ResizeObserver' in win) {
      const observer = new win.ResizeObserver(() => {
        const width = contentWidth(root);
        if (width === lastWidth) return;
        lastWidth = width;
        const narrow = isNarrow(root);
        if (narrow === bus.narrow) return;
        setNarrow(narrow);
        for (const listener of [...bus.narrowListeners]) listener();
      });
      observer.observe(root);
      disposers.push(() => observer.disconnect());
    }
    const outerToolbar = container ? slots.get('toolbar') : undefined;
    disposers.push(
      attachRegions(
        root,
        canvasHost,
        editor,
        (part) => slots.get(part) ?? null,
        outerToolbar ? [outerToolbar] : [],
      ),
    );
    // 플러그인 대화상자 층·알림 영역(SPEC-PLUGIN-002 §5.3·§5.4): web 런타임이 붙어 있을 때만 루트에 생긴다(결정 D-M2-1)
    disposers.push(attachPluginHost(root, editor));
    // 테마 적기 한 곳(SPEC-UI-003 design.md §16.4, DD21): 붙인 직후, 그리고 테마가 바뀔 때마다(엔진 알림 themechange, 툴바 테마 단추)
    // 모든 자리의 내장 부품·팝업·호스트 메뉴 자리에 지금 테마를 적는다. 부품 자신의 듣개(툴바·미니맵 등)도 같은 묶음으로 불린다
    const retheme = (): void => {
      // 보기 카드는 부품 밖이라 따로 적는다(손잡이 막대는 카드의 토큰을 물려받음, design.md §3.2 토큰)
      if (card) applyTheme(card, editor);
      if (strip) {
        applyTheme(strip, editor);
        for (const el of strip.querySelectorAll<HTMLElement>('[data-erd-pop]'))
          applyTheme(el, editor);
      }
      for (const slot of slots.values()) {
        if (slot.matches('[data-erd-host-menu],[data-erd-wing]')) applyTheme(slot, editor);
        for (const el of slot.querySelectorAll<HTMLElement>(
          '[data-erd-part],[data-erd-pop],[data-erd-plugin-panels]',
        )) {
          applyTheme(el, editor);
        }
      }
    };
    bus.themeListeners.add(retheme);
    disposers.push(() => bus.themeListeners.delete(retheme));
    subscribe('themechange', () => {
      for (const listener of [...bus.themeListeners]) listener();
    });
    retheme();
    warnPositionedHost(doc.defaultView, canvasHost, root);
  } catch (error) {
    // 먼저 붙인 부품을 떼고 생성 함수의 예외를 그대로 낸다(정리 중 예외는 이 예외보다 뒤다)
    try {
      destroy();
    } catch {
      // 생성 함수의 예외를 우선한다
    }
    throw error;
  }

  return {
    root,
    slot: (part) => slots.get(part) ?? null,
    destroy,
  };
}

// @MX:ANCHOR: [AUTO] createErd 옵션 ui의 공개 진입점(결정 D6) — 부착 함수는 엔진을 만든 직후 한 번 불리고, 돌려주는 해제 함수는 release() 때 엔진보다 먼저 불린다
// @MX:REASON: React 래퍼(erd-editor.tsx)·마크다운 블록(render-blocks.ts의 editor 옵션)·Next.js 예제·하네스가 이 값을 그대로 넘긴다. 모양(editor => release)을 바꾸면 세 패키지가 함께 깨진다
/**
 * createErd 옵션 ui에 넘길 부착 함수를 만든다(D6): `createErd(el, { ui: erdUi({ minimap: false }) })`.
 * React·마크다운 래퍼는 이 값을 엔진 옵션으로 그대로 넘긴다. 호스트 계약은 mountUi와 같다: 캔버스 호스트는 위치 지정 요소가 아니어야 하고,
 * 꼭 위치 지정해야 하면 에디터 루트에 `--erd-ui-z`를 양의 정수로 준다
 */
export function erdUi(options: UiOptions = {}): ErdUiAttach {
  return (editor) => {
    const ui = mountUi(editor, options);
    return () => ui.destroy();
  };
}
