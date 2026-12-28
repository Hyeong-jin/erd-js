// 마크다운 시험 페이지의 브라우저 쪽(SPEC-UI-001 M2). renderErdBlocks를 실제 엔진(createErd, WebGL2 SwiftShader)으로 돌리고
// window.erdMd로 시험이 쓸 조작·관찰 함수를 연다. 엔진은 createEditor 옵션으로 감싸 생성·해제·손실·복원 시각과 마지막 프레임 읽기를 기록한다.
// 블록 HTML은 전역 준비(site.ts)가 Node에서 markdown-it와 어댑터로 만들었다.
import {
  createErd,
  serializeErd,
  type CreateErdOptions,
  type ErdEditor,
  type Schema,
} from '@erd-js/core';
import { erdUi } from '@erd-js/core/ui';
import {
  renderErdBlocks,
  type ErdBlocks,
  type ErdImageStore,
  type RenderErdBlocksOptions,
} from '../../src/index.js';
import type { ChangeCall, EngineRecordInfo, MdPageApi, StillKind } from './page-api.js';

// 페이지 안 메모리 저장소(SPEC-MDVIEW-001 M2). start를 다시 불러도 같은 저장소다(AC-MDV-014 (나) 다시 시작)
const images = new Map<string, Blob>();
const storeCalls = { gets: 0, sets: 0 };
const memoryStore: ErdImageStore = {
  get(key) {
    storeCalls.gets++;
    return Promise.resolve(images.get(key) ?? null);
  },
  set(key, image) {
    storeCalls.sets++;
    images.set(key, image);
    return Promise.resolve();
  },
};

interface EngineRecord {
  readonly id: number;
  readonly block: string;
  readonly editor: ErdEditor;
  readonly gl: WebGL2RenderingContext | null;
  readonly createdAt: number;
  released: boolean;
  releasedAt: number | null;
  lostAt: number | null;
  restoredAt: number | null;
  lastFrame: ImageData | null;
  readonly causes: string[];
  /** drawOverview 호출 인자(null 또는 사각형 넓이) */
  readonly overviews: (number | null)[];
}

// 엔진이 만든 webgl2 컨텍스트(살아 있는 수를 센다). failWebgl2만큼은 null을 돌려준다(WebGL2 미지원 흉내)
const engineContexts: WebGL2RenderingContext[] = [];
let failWebgl2 = 0;
let rawMode = false;
const getContext = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (
  this: HTMLCanvasElement,
  ...args: Parameters<typeof getContext>
) {
  if (args[0] === 'webgl2' && !rawMode && failWebgl2 > 0) {
    failWebgl2--;
    return null;
  }
  const context = getContext.apply(this, args) as RenderingContext | null;
  if (context && args[0] === 'webgl2' && !rawMode) {
    const gl = context as WebGL2RenderingContext;
    if (!engineContexts.includes(gl)) engineContexts.push(gl);
  }
  return context;
} as typeof getContext;

const records: EngineRecord[] = [];
const changes: ChangeCall[] = [];
const rawContexts: WebGL2RenderingContext[] = [];
const loseExtensions = new Map<string, WEBGL_lose_context>();
let handle: ErdBlocks | null = null;

const sectionOf = (name: string): HTMLElement => {
  const section = document.querySelector<HTMLElement>(`section[data-name="${name}"]`);
  if (!section) throw new Error(`no block ${name}`);
  return section;
};
/** 블록 요소: 자리표시 요소, 없으면 원래 pre(분리 표시 사본 pre보다 문서 앞에 있다) */
const blockOf = (name: string): HTMLElement =>
  sectionOf(name).querySelector<HTMLElement>('[data-erd-js]') ??
  (sectionOf(name).querySelector<HTMLElement>('pre') as HTMLElement);
const nameOfElement = (el: Element): string =>
  (el.closest('section') as HTMLElement | null)?.dataset.name ?? '?';
const current = (name: string): EngineRecord | undefined => {
  const editor = handle?.editorOf(blockOf(name)) ?? null;
  return records.find((r) => r.editor === editor);
};

function createEditor(container: HTMLElement, options: CreateErdOptions): ErdEditor {
  // 내장 UI(미니맵)의 drawOverview 호출도 기록한다. 내장 UI는 createErd가 만든 그 객체를 요구하므로 감싸지 않고 그 자리에서 바꾼다
  const overviews: (number | null)[] = [];
  const record = (raw: ErdEditor): void => {
    const draw = raw.drawOverview.bind(raw);
    (raw as { drawOverview: ErdEditor['drawOverview'] }).drawOverview = (rect, bounds) => {
      overviews.push(rect ? rect.width * rect.height : null);
      return draw(rect, bounds);
    };
  };
  const ui = options.ui;
  let patched = false;
  const editor = createErd(
    container,
    ui
      ? {
          ...options,
          ui: (raw) => {
            record(raw);
            patched = true;
            return ui(raw);
          },
        }
      : options,
  );
  if (!patched) record(editor);
  const canvas = container.querySelector('canvas');
  const rec: EngineRecord = {
    id: records.length + 1,
    block: nameOfElement(container),
    editor: undefined as unknown as ErdEditor,
    // 원래 getContext로 엔진이 만든 같은 컨텍스트를 받는다(가로챈 함수의 failWebgl2 셈에 들지 않게)
    gl: canvas ? (getContext.call(canvas, 'webgl2') as WebGL2RenderingContext | null) : null,
    createdAt: performance.now(),
    released: false,
    releasedAt: null,
    lostAt: null,
    restoredAt: null,
    lastFrame: null,
    causes: [],
    overviews,
  };
  editor.on('contextlost', () => {
    rec.lostAt = performance.now();
  });
  editor.on('contextrestored', () => {
    rec.restoredAt = performance.now();
  });
  editor.on('change', (event) => rec.causes.push(event.cause));
  const wrapped: ErdEditor = {
    ...editor,
    readFrame: () => {
      const frame = editor.readFrame();
      if (frame) rec.lastFrame = frame;
      return frame;
    },
    release: () => {
      if (!rec.released) {
        rec.released = true;
        rec.releasedAt = performance.now();
      }
      editor.release();
    },
  };
  (rec as { editor: ErdEditor }).editor = wrapped;
  records.push(rec);
  return wrapped;
}

const info = (r: EngineRecord): EngineRecordInfo => ({
  id: r.id,
  block: r.block,
  released: r.released,
  createdAt: r.createdAt,
  releasedAt: r.releasedAt,
  lostAt: r.lostAt,
  restoredAt: r.restoredAt,
  causes: [...r.causes],
});

const stillOf = (name: string) =>
  sectionOf(name).querySelector<HTMLElement>('.erd-js-frame > .erd-js-still');

const api: MdPageApi = {
  start(options = {}) {
    failWebgl2 = options.failWebgl2 ?? 0;
    const click: RenderErdBlocksOptions = {
      ...(options.activation === undefined ? {} : { activation: options.activation }),
      ...(options.noWebFonts ? { editor: { fonts: { webFonts: [] } } } : {}),
      ...(options.active === undefined
        ? {}
        : {
            active: {
              editor: {
                ...(options.active.readOnly === undefined
                  ? {}
                  : { readOnly: options.active.readOnly }),
                ...(options.active.ui ? { ui: erdUi({ toolbar: false }) } : {}),
              },
              ...(options.active.hideInline ? { hideInline: options.active.hideInline } : {}),
              ...(options.active.expandable === undefined
                ? {}
                : { expandable: options.active.expandable }),
            },
          }),
      ...(options.labels === undefined ? {} : { labels: options.labels }),
      ...(options.cache === undefined
        ? {}
        : { cache: { store: memoryStore, version: options.cache.version } }),
    };
    handle = renderErdBlocks(document.body, {
      ...click,
      createEditor,
      height: options.height ?? 300,
      ...(options.maxEngines === undefined ? {} : { maxEngines: options.maxEngines }),
      ...(options.restoreTimeoutMs === undefined
        ? {}
        : { restoreTimeoutMs: options.restoreTimeoutMs }),
      ...(options.rootMargin === undefined ? {} : { rootMargin: options.rootMargin }),
      onChange: (block, text, lineInfo) => {
        const name = nameOfElement(block);
        changes.push({
          block: name,
          isBlockElement: block === blockOf(name),
          text,
          line: lineInfo.line,
          hasLineKey: 'line' in lineInfo,
        });
      },
    });
    return handle.blocks.map(nameOfElement);
  },
  states() {
    const out: Record<string, string | null> = {};
    for (const s of document.querySelectorAll<HTMLElement>('section[data-name]')) {
      const name = s.dataset.name as string;
      out[name] = handle?.stateOf(blockOf(name)) ?? null;
    }
    return out;
  },
  engineCount: () => records.filter((r) => !r.released).length,
  liveContexts: () => engineContexts.filter((c) => !c.isContextLost()).length,
  records: () => records.map(info),
  currentRecord: (name) => current(name)?.id ?? null,
  stillKind(name): StillKind {
    const still = stillOf(name);
    if (!still) return 'none';
    if (getComputedStyle(still).display === 'none') return 'hidden';
    if (still.querySelector('canvas')) return 'snapshot';
    return still.querySelector('pre > code.language-erd') ? 'source' : 'none';
  },
  sourceState(name) {
    const section = sectionOf(name);
    const source = blockOf(name).matches('pre')
      ? blockOf(name)
      : (blockOf(name).querySelector('pre') as HTMLElement);
    return {
      visible: getComputedStyle(source).display !== 'none',
      hasFrame: section.querySelector('.erd-js-frame') !== null,
      hasNotice: (section.textContent ?? '').includes('이 브라우저에서는 표시할 수 없습니다'),
    };
  },
  onScreen(name) {
    const frame = sectionOf(name).querySelector('.erd-js-frame') ?? blockOf(name);
    const r = frame.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  },
  compareSnapshot(name) {
    const canvas = stillOf(name)?.querySelector('canvas');
    const rec = records.filter((r) => r.block === name && r.released).at(-1);
    if (!canvas || !rec?.lastFrame) return null;
    const shown = (canvas.getContext('2d') as CanvasRenderingContext2D).getImageData(
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const frame = rec.lastFrame;
    if (shown.width !== frame.width || shown.height !== frame.height) {
      return { ratio: 1, width: shown.width, height: shown.height, colors: 0 };
    }
    let differ = 0;
    const colors = new Set<number>();
    for (let i = 0; i < frame.data.length; i += 4) {
      const a = shown.data;
      const b = frame.data;
      if (
        Math.abs((a[i] ?? 0) - (b[i] ?? 0)) > 8 ||
        Math.abs((a[i + 1] ?? 0) - (b[i + 1] ?? 0)) > 8 ||
        Math.abs((a[i + 2] ?? 0) - (b[i + 2] ?? 0)) > 8 ||
        Math.abs((a[i + 3] ?? 0) - (b[i + 3] ?? 0)) > 8
      ) {
        differ++;
      }
      if (colors.size < 64)
        colors.add(((b[i] ?? 0) << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0));
    }
    return {
      ratio: differ / (frame.width * frame.height),
      width: frame.width,
      height: frame.height,
      colors: colors.size,
    };
  },
  lose(name) {
    const rec = current(name);
    if (!rec?.gl) throw new Error(`no attached engine on ${name}`);
    const ext = rec.gl.getExtension('WEBGL_lose_context');
    if (!ext) throw new Error('WEBGL_lose_context unavailable');
    loseExtensions.set(name, ext);
    const at = performance.now();
    ext.loseContext();
    return at;
  },
  restore(name) {
    loseExtensions.get(name)?.restoreContext();
  },
  now: () => performance.now(),
  serialize: (name, format = 'json') => current(name)?.editor.serialize(format) ?? null,
  getViewport: (name) => current(name)?.editor.getViewport() ?? null,
  setViewport(name, viewport) {
    current(name)?.editor.setViewport({ ...viewport });
  },
  execute: (name, command) =>
    current(name)?.editor.execute(command as Parameters<ErdEditor['execute']>[0]).ok ?? false,
  undo: (name) => current(name)?.editor.undo() ?? null,
  selection: (name) => current(name)?.editor.getSelection() ?? null,
  namePoint(name, tableId) {
    const rec = current(name);
    const canvas = sectionOf(name).querySelector('.erd-js-frame canvas');
    const rect = rec?.editor.getNameRect(tableId);
    if (!rect || !canvas) return null;
    const c = canvas.getBoundingClientRect();
    return { x: c.left + rect.x + rect.width / 2, y: c.top + rect.y + rect.height / 2 };
  },
  changes: () => [...changes],
  source: (name) => {
    const block = blockOf(name);
    return (block.querySelector('code') ?? block).textContent ?? '';
  },
  editedText(name, removeTable, columnId, dataType) {
    const json = current(name)?.editor.serialize('json');
    if (!json) throw new Error(`no attached engine on ${name}`);
    const schema = JSON.parse(json) as Schema;
    const next: Schema = {
      ...schema,
      tables: schema.tables
        .filter((t) => t.id !== removeTable)
        .map((t) => ({
          ...t,
          columns: t.columns.map((c) => (c.id === columnId ? { ...c, dataType } : c)),
        })),
    };
    return serializeErd(next);
  },
  update: (name, text) => handle?.updateBlock(blockOf(name), text) ?? false,
  makeRawContexts(n) {
    rawMode = true;
    try {
      for (let i = 0; i < n; i++) {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const gl = canvas.getContext('webgl2');
        if (!gl) break;
        gl.clearColor(1, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        rawContexts.push(gl);
      }
    } finally {
      rawMode = false;
    }
    return rawContexts.length;
  },
  freeRawContexts() {
    let n = 0;
    for (const gl of rawContexts.splice(0)) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      n++;
    }
    return n;
  },
  release() {
    handle?.release();
    handle = null;
  },
  activeBlock() {
    const block = handle?.activeBlock();
    return block ? nameOfElement(block) : null;
  },
  isExpanded: () => handle?.isExpanded() ?? false,
  activate: (name, expanded) => handle?.activate(blockOf(name), { expanded: !!expanded }) ?? false,
  focusImage(name) {
    stillOf(name)?.focus();
  },
  focused() {
    const el = document.activeElement;
    if (!el || el === document.body) return 'body';
    const frame = el.closest('.erd-js-frame');
    if (frame && el.classList.contains('erd-js-still')) return `image:${nameOfElement(el)}`;
    if (frame && el.querySelector(':scope > canvas')) return `container:${nameOfElement(el)}`;
    return el.tagName.toLowerCase();
  },
  overviewCalls(name) {
    const rec = current(name) ?? records.filter((r) => r.block === name).at(-1);
    return rec ? [...rec.overviews] : [];
  },
  slot(name, part) {
    const frame = sectionOf(name).querySelector('.erd-js-frame') as HTMLElement;
    const slot = frame.querySelector<HTMLElement>(`[data-erd-slot="${part}"]`);
    if (!slot) return null;
    const r = slot.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    return {
      display: getComputedStyle(slot).display,
      rect: { x: r.x, y: r.y, width: r.width, height: r.height },
      insideFrame:
        r.left >= f.left - 0.5 &&
        r.top >= f.top - 0.5 &&
        r.right <= f.right + 0.5 &&
        r.bottom <= f.bottom + 0.5,
    };
  },
  a11y(name) {
    const frame = sectionOf(name).querySelector('.erd-js-frame') as HTMLElement;
    const still = stillOf(name) as HTMLElement;
    const control = (kind: string) => {
      const el = frame.querySelector<HTMLElement>(`[data-erd-js-control="${kind}"]`);
      return el ? { tag: el.tagName.toLowerCase(), label: el.getAttribute('aria-label') } : null;
    };
    return {
      image: {
        role: still.getAttribute('role'),
        tabindex: still.getAttribute('tabindex'),
        label: still.getAttribute('aria-label'),
      },
      expand: control('expand'),
      close: control('close'),
      dialog: {
        role: frame.getAttribute('role'),
        modal: frame.getAttribute('aria-modal'),
        label: frame.getAttribute('aria-label'),
      },
    };
  },
  frameRect(name) {
    const r = (
      sectionOf(name).querySelector('.erd-js-frame') as HTMLElement
    ).getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  },
  canvasWidth(name) {
    const canvas = [...sectionOf(name).querySelectorAll<HTMLElement>('.erd-js-frame canvas')].find(
      (c) => c.closest('.erd-js-still') === null,
    );
    return canvas ? canvas.getBoundingClientRect().width : null;
  },
  imagePoint(name) {
    const r = (stillOf(name) as HTMLElement).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  },
  stillTouchActions: () =>
    [...document.querySelectorAll<HTMLElement>('.erd-js-still canvas')].map(
      (c) => getComputedStyle(c).touchAction,
    ),
  tooltipText(name) {
    const tip = sectionOf(name).querySelector<HTMLElement>('[data-erd-part="tooltip"]');
    return tip && !tip.hidden ? (tip.textContent ?? '') : null;
  },
  inspector(name) {
    const slot = sectionOf(name).querySelector<HTMLElement>('[data-erd-slot="inspector"]');
    if (!slot) return null;
    const inputs = [...slot.querySelectorAll<HTMLInputElement>('input, select, textarea')];
    return {
      text: slot.textContent ?? '',
      inputs: inputs.length,
      allReadOnly: inputs.every((i) => i.readOnly || i.disabled),
    };
  },
  storeInfo: () => ({
    ...storeCalls,
    keys: images.size,
    types: [...new Set([...images.values()].map((b) => b.type))],
  }),
  stillPixelSize(name) {
    const canvas = stillOf(name)?.querySelector('canvas');
    return canvas ? { width: canvas.width, height: canvas.height } : null;
  },
};

window.erdMd = api;
