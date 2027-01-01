// SPEC-UI-001 M1 UI 부품 계약 시험 페이지 조각 (AC-UI-001·002). harness-entry.ts가 window.erdUi에 건다.
// 에디터 루트(1000×700, 고정 위치) 안에 캔버스 호스트(루트를 채움)를 두고, createErd 옵션 ui(erdUi)로 부품을 붙인다.
// 'replace' 구성의 호스트 툴바·속성 패널은 부품 생성 계약(자리, 공개 API, 구독 함수)만 쓴다.
import { createErd, type ErdEditor } from '../../src/editor/create-erd.js';
import type { Schema } from '../../src/model/types.js';
import {
  erdUi,
  mountUi,
  type UiHandle,
  type UiOptions,
  type UiPartFactory,
} from '../../src/ui/index.js';
import type {
  ErdUiHarness,
  UiHarnessConfig,
  UiLayoutMountConfig,
  UiLayoutRect,
  UiLayoutRects,
} from './harness-types.js';

/** 시험 스키마: 테이블 member(첫 테이블, "T1")·orders. 엄격한 CSP 시험 페이지(csp-entry.ts)도 쓴다 */
export function uiSchema(): Schema {
  return {
    version: 1,
    tables: [
      {
        id: 'member',
        physicalName: 'member',
        logicalName: '회원',
        position: { x: 0, y: 0 },
        columns: [
          {
            id: 'member.id',
            physicalName: 'member_id',
            dataType: 'INT',
            nullable: false,
            primaryKey: true,
          },
          {
            id: 'member.email',
            physicalName: 'email',
            dataType: 'VARCHAR(255)',
            nullable: false,
            primaryKey: false,
            comment: '로그인 이메일',
          },
        ],
      },
      {
        id: 'orders',
        physicalName: 'orders',
        logicalName: '주문',
        position: { x: 400, y: 0 },
        columns: [
          {
            id: 'orders.id',
            physicalName: 'order_id',
            dataType: 'INT',
            nullable: false,
            primaryKey: true,
          },
        ],
      },
    ],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
}

/** 호스트 툴바: "테이블 추가" 버튼 하나. 공개 API execute(addTable)를 부른다 */
const hostToolbar: UiPartFactory = (slot, editor) => {
  const el = slot.ownerDocument.createElement('div');
  el.dataset.hostPart = 'toolbar';
  const button = slot.ownerDocument.createElement('button');
  button.type = 'button';
  button.textContent = 'add table';
  let n = 0;
  button.addEventListener('click', () => {
    n += 1;
    editor.execute({
      type: 'addTable',
      table: {
        id: `host_t${n}`,
        physicalName: `host_t${n}`,
        columns: [],
        position: { x: 0, y: 300 },
      },
    });
  });
  el.appendChild(button);
  slot.appendChild(el);
  return () => el.remove();
};

/** 호스트 속성 패널: 선택 알림을 구독 함수로 받아 선택한 ID를 글자로 보인다 */
const hostInspector: UiPartFactory = (slot, _editor, subscribe) => {
  const el = slot.ownerDocument.createElement('div');
  el.dataset.hostPart = 'inspector';
  slot.appendChild(el);
  const off = subscribe('selectionchange', (ids) => {
    el.textContent = ids.join(',');
  });
  return () => {
    off();
    el.remove();
  };
};

const CONFIGS: Readonly<Record<UiHarnessConfig, UiOptions>> = {
  default: {},
  none: {
    toolbar: false,
    inspector: false,
    minimap: false,
    zoomButtons: false,
    inlineEditor: false,
    tooltip: false,
    importExportMenu: false,
    contextMenu: false,
    // SPEC-CANVAS-001 DC14: 아홉째 부품도 다른 부품처럼 끈다
    editTools: false,
  },
  replace: { toolbar: hostToolbar, inspector: hostInspector },
};

let editor: ErdEditor | null = null;
let root: HTMLDivElement | null = null;
let host: HTMLDivElement | null = null;
let hovered: (string | null)[] = [];
/** mountLayout: 루트의 부모 요소(#wrap), mountUi 손잡이, 미니맵이 마지막으로 등록한 영역, mount 동안 받은 console.warn 글 */
let wrap: HTMLDivElement | null = null;
let handle: UiHandle | null = null;
let overview: { x: number; y: number; width: number; height: number } | null = null;
let warnings: string[] = [];
/** SPEC-UI-002 M3 mountSecond: 두 번째 에디터(#root2)와 #wrap 밖일 때의 부모 #wrap2, 그 mountUi 손잡이 */
let second: {
  root?: HTMLDivElement;
  wrap?: HTMLDivElement;
  editor?: ErdEditor;
  handle?: UiHandle;
} = {};

/** 요소의 경계 상자(에디터 루트 경계 상자 기준, 정수 CSS px). 요소가 없으면 null */
function rectOf(el: Element | null, base: DOMRect): UiLayoutRect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return {
    x: Math.round(r.left - base.left),
    y: Math.round(r.top - base.top),
    width: Math.round(r.width),
    height: Math.round(r.height),
    right: Math.round(r.right - base.left),
    bottom: Math.round(r.bottom - base.top),
  };
}

export const uiHarness: ErdUiHarness = {
  mount(config) {
    uiHarness.release();
    root = document.createElement('div');
    root.style.cssText = 'position:fixed;left:0;top:0;width:1000px;height:700px;overflow:hidden';
    host = document.createElement('div');
    host.style.cssText = 'width:100%;height:100%';
    root.appendChild(host);
    document.body.appendChild(root);
    editor = createErd(host, {
      schema: uiSchema(),
      fonts: { webFonts: [] },
      ui: erdUi({ arrangement: 'floating', ...CONFIGS[config] }),
    });
    // 두 테이블이 툴바 자리(왼쪽 위)와 겹치지 않게 가운데 쪽으로 옮긴다
    editor.setViewport({ x: -250, y: -250, zoom: 1 });
    hovered = [];
    editor.on('hover', (t) => hovered.push(t ? t.id : null));
  },
  editor() {
    if (!editor) throw new Error('erdUi.mount first');
    return editor;
  },
  root() {
    if (!root) throw new Error('erdUi.mount first');
    return root;
  },
  namePoint(elementId) {
    const r = uiHarness.editor().getNameRect(elementId);
    const box = host?.querySelector('canvas')?.getBoundingClientRect();
    if (!r || !box) return null;
    return { x: box.left + r.x + r.width / 2, y: box.top + r.y + r.height / 2 };
  },
  hovered: () => [...hovered],
  tableIds: () =>
    (JSON.parse(uiHarness.editor().serialize('json')) as { tables: { id: string }[] }).tables.map(
      (t) => t.id,
    ),
  mountLayout(config: UiLayoutMountConfig) {
    uiHarness.release();
    wrap = document.createElement('div');
    wrap.id = 'wrap';
    root = document.createElement('div');
    root.style.cssText = `position:fixed;left:0;top:0;width:${config.width}px;height:${config.height}px;overflow:hidden`;
    for (const [name, value] of Object.entries(config.rootVars ?? {})) {
      root.style.setProperty(name, value);
    }
    for (const [name, value] of Object.entries(config.parentVars ?? {})) {
      wrap.style.setProperty(name, value);
    }
    host = document.createElement('div');
    host.style.cssText = 'width:100%;height:100%';
    if (config.hostPosition) host.style.position = config.hostPosition;
    root.appendChild(host);
    wrap.appendChild(root);
    // SPEC-UI-002 M2: 툴바 컨테이너 #bar(빈 #mine 하나). 쌓임 맥락을 만들지 않는 보통 흐름 블록이다(design.md DD6의 전제 — 고정 위치나
    // z-index를 주면 컨테이너가 쌓임 맥락이 되어 툴바 자리의 z-index 2가 그 안에 갇힌다). 루트 앞이면 창 왼쪽 위(본문 여백 0)이고 루트를 그 아래로 내린다
    let bar: HTMLDivElement | null = null;
    if (config.toolbarContainer) {
      const c = config.toolbarContainer;
      bar = document.createElement('div');
      bar.id = 'bar';
      bar.style.cssText = `width:${c.width}px;height:${c.height}px`;
      const mine = document.createElement('span');
      mine.id = 'mine';
      bar.appendChild(mine);
      if (c.place === 'before') {
        root.style.top = `${c.height}px`;
        wrap.insertBefore(bar, root);
      } else {
        root.insertBefore(bar, host);
      }
    }
    document.body.appendChild(wrap);
    const schema = config.schemaJson ? (JSON.parse(config.schemaJson) as Schema) : uiSchema();
    editor = createErd(host, { schema, fonts: { webFonts: [] } });
    editor.setViewport(config.viewport ?? { x: -250, y: -250, zoom: 1 });
    // 미니맵이 등록한 영역을 읽으려고 drawOverview를 감싼다(관찰만, 호출을 더하지 않음 — ui-m3-harness.ts와 같은 방식)
    const drawOverview = editor.drawOverview.bind(editor);
    editor.drawOverview = (rect, bounds) => {
      overview = rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
      return drawOverview(rect, bounds);
    };
    const warn = console.warn;
    warnings = [];
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(' '));
    };
    try {
      handle = mountUi(editor, {
        arrangement: 'floating',
        ...config.ui,
        ...(bar ? { toolbarContainer: bar } : {}),
      });
    } finally {
      console.warn = warn;
    }
  },
  mountWithUi() {
    uiHarness.release();
    root = document.createElement('div');
    root.style.cssText = 'position:fixed;left:0;top:0;width:1200px;height:700px;overflow:hidden';
    host = document.createElement('div');
    host.style.cssText = 'width:100%;height:100%';
    root.appendChild(host);
    document.body.appendChild(root);
    // 처음 화면 위치를 주지 않는다: 내장 툴바 여백 알림의 처음 한 번 다시 맞춤이 createErd 안에서 끝나는지 본다
    editor = createErd(host, {
      schema: uiSchema(),
      fonts: { webFonts: [] },
      ui: erdUi({ arrangement: 'floating' }),
    });
  },
  host() {
    if (!host) throw new Error('erdUi.mount first');
    return host;
  },
  rects() {
    const base = uiHarness.root().getBoundingClientRect();
    const out: UiLayoutRects = { slots: {}, parts: {}, layer: null };
    for (const el of document.querySelectorAll<HTMLElement>('[data-erd-slot]')) {
      out.slots[el.dataset.erdSlot ?? ''] = rectOf(el, base);
    }
    for (const el of document.querySelectorAll<HTMLElement>('[data-erd-part]')) {
      out.parts[el.dataset.erdPart ?? ''] = rectOf(el, base);
    }
    out.layer = rectOf(document.querySelector('[data-erd-layer]'), base);
    return out;
  },
  overview: () => overview,
  warnings: () => [...warnings],
  mountSecond(config) {
    if (!wrap) throw new Error('erdUi.mountLayout first');
    const parent = config.inWrap ? wrap : document.createElement('div');
    if (!config.inWrap) {
      parent.id = 'wrap2';
      document.body.appendChild(parent);
      second.wrap = parent as HTMLDivElement;
    }
    const root2 = document.createElement('div');
    root2.id = 'root2';
    root2.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:400px;overflow:hidden';
    const host2 = document.createElement('div');
    host2.style.cssText = 'width:100%;height:100%';
    root2.appendChild(host2);
    let bar2: HTMLDivElement | null = null;
    if (config.toolbarContainer) {
      bar2 = document.createElement('div');
      bar2.id = 'bar2';
      bar2.style.cssText = 'width:600px;height:48px';
      parent.appendChild(bar2);
    }
    parent.appendChild(root2);
    second.root = root2;
    second.editor = createErd(host2, { schema: uiSchema(), fonts: { webFonts: [] } });
    second.handle = mountUi(second.editor, {
      arrangement: 'floating',
      ...(bar2 ? { toolbarContainer: bar2 } : {}),
    });
  },
  release() {
    second.handle?.destroy();
    second.editor?.release();
    second.root?.remove();
    second.wrap?.remove();
    second = {};
    handle?.destroy();
    editor?.release();
    root?.remove();
    wrap?.remove();
    editor = null;
    root = null;
    host = null;
    wrap = null;
    handle = null;
    overview = null;
    warnings = [];
    hovered = [];
  },
};
