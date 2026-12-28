// 엔진 브라우저 시험 페이지 (SPEC-ENGINE-001 T-002, M3 확장). global-setup.ts가 esbuild로 묶는다(__ERD_DEV__ = true).
// 벤치마크 데이터는 같은 서버의 schema-<n>.json을 받아 쓴다. 엔진 계측 기록은 GL 계측 래퍼로만 읽는다.
// M3: 개발 빌드 전용 내부 연결(onInternals)로 이동 경로·저장소를 직접 구동한다(포인터 드래그는 M2, plan.md M3).
// M4: 마운트마다 시험용 글꼴을 새 @font-face 이름으로 선언하고(브라우저 글꼴 캐시를 피함) 엔진에 웹 글꼴로 넘긴다.
//     글꼴 서버(site.ts)가 응답 지연·실패를 정한다(AC-ENG-006). 기본은 지연 없이 내준다(acceptance.md §0.1 시험용 글꼴만 사용).
import {
  createErd,
  type EditorInternals,
  type ErdEditor,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { EditRequest } from '../../src/editor/types.js';
import { pluginHost } from '../../src/editor/plugin-host.js';
import { createFormatRegistry } from '../../src/formats/registry.js';
import { createStore } from '../../src/model/store.js';
import type { Schema } from '../../src/model/types.js';
import { DEFAULT_FALLBACK_FONT } from '../../src/render/glyph-atlas/fonts.js';
import {
  createGLRecorder,
  type FrameRecord,
  type GLRecorder,
} from '../../src/render/instrumentation.js';
import { movedBytesUpperBound } from '../../src/render/move.js';
import {
  EDGE_STYLE_ACTIVE,
  EDGE_STYLE_DASHED,
  EDGE_STYLE_DIM,
  SEGMENTS_PER_EDGE,
} from '../../src/render/render-data/edges.js';
import { ROW_KIND_ACTIVE } from '../../src/render/render-data/rows.js';
import { SYMBOL_STRIDE } from '../../src/render/render-data/symbols.js';
import { GLYPH_STRIDE } from '../../src/render/render-data/glyphs.js';
import { isHidden } from '../../src/render/render-data/field.js';
import { withDragSubject } from '../../test/support/drag-subject.js';
import { edgeSchemaWithNotation } from '../../test/support/edge-schema.js';
import { glyphSchema } from '../../test/support/glyph-schema.js';
import { selectionSchema } from '../../test/support/selection-schema.js';
import { lineageSchema } from '../../test/support/lineage-schema.js';
import { viewSchema } from '../../test/support/view-schema.js';
import { notationSchema } from '../../test/support/notation-schema.js';
import { layeringSchema, schemaWithout, withLayering } from '../../test/support/layering-schema.js';
import { markerSchema } from '../../test/support/marker-schema.js';
import { SYMBOL_KINDS } from '../../src/render/edges/symbol-atlas.js';
import { createHeldWorkers, type HeldWorkers } from './held-worker.js';
import { connectSchema, keyboardSchema } from '../../test/support/keyboard-schema.js';
import { rel013Schema, rel014Schema, s0Schema } from '../../test/support/rel-m2.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { tooltipLines } from '../../src/ui/tooltip.js';
import type {
  AtlasStats,
  CpuFrame,
  EdgeGeometry,
  EditorSlot,
  ErdMultiHarness,
  FocusLogEntry,
  GlyphFrameRecord,
  KeyLogEntry,
  MountFonts,
  MountOptions,
  ErdHarness,
  FrameSummary,
  GlyphSummary,
  PageRect,
  RendererInfo,
} from './harness-types.js';
import { apiHarness } from './api-harness.js';
import { layoutHarness } from './layout-harness.js';
import { lifecycleHarness } from './lifecycle-harness.js';
import { pluginHarness } from './plugin-harness.js';
import { uiHarness } from './ui-harness.js';
import { s0, uiMapHarness, uiPartsHarness } from './ui-m3-harness.js';

let editor: ErdEditor | null = null;
let internals: EditorInternals | null = null;
let recorder: GLRecorder | null = null;
let container: HTMLDivElement | null = null;
let fontStyle: HTMLStyleElement | null = null;
let mountFonts: MountFonts = { web: null, fallback: DEFAULT_FALLBACK_FONT };
let mountedAt = 0;
/** 마운트 뒤 받은 change 알림 수(M9 AC-ENG-013 (4)) */
let changeEvents = 0;
let fontSeq = 0;
const schemaCache = new Map<number, Schema>();
// M7a 컨텍스트 손실·복원(AC-ENG-011): 시험이 쓰는 WEBGL_lose_context(마운트 때 받아 둠), 엔진 알림 기록, 손실 이벤트의 defaultPrevented,
// 호스트 코드 감시자(감시 중 하네스가 부른 공개 API 이름)
let loseExt: WEBGL_lose_context | null = null;
let contextLog: string[] = [];
let lostPrevented: boolean[] = [];
let watchingHost = false;
let hostCalls: string[] = [];
// M8a 대리 지표(T-065): 엔진 프레임별 CPU 시간, 시험 변경 extra-draw가 그리기 호출을 낼 컨텍스트, 결과를 붙잡는 배치 워커
let cpuFrameLog: CpuFrame[] = [];
let extraDrawGl: WebGL2RenderingContext | null = null;
let heldWorkers: HeldWorkers | null = null;
/** SPEC-UI-003 M1: 이번 마운트에서 받은 editrequest 알림 */
let editRequestLog: EditRequest[] = [];

/** 공개 API 호출을 감시 중일 때 기록하는 감싼 에디터(AC-ENG-011 "호스트가 부른 엔진 함수 0개") */
function watchHost(target: ErdEditor): ErdEditor {
  return new Proxy(target, {
    get(t, prop, receiver) {
      const value = Reflect.get(t, prop, receiver) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        if (watchingHost) hostCalls.push(String(prop));
        return (value as (...a: unknown[]) => unknown).apply(t, args);
      };
    },
  });
}
/** 시험용 글꼴 경로(site.ts TEST_FONT_PATH) */
const TEST_FONT_PATH = 'font/test.woff2';

/** 이번 마운트의 시험용 웹 글꼴을 선언하고 family 이름을 돌려준다. 'none'이면 웹 글꼴 없음 */
function declareTestFont(serve: MountOptions['font']): string | null {
  fontStyle?.remove();
  fontStyle = null;
  if (serve === 'none') return null;
  const family = `ErdTestFont${++fontSeq}`;
  const query = new URLSearchParams({ n: String(fontSeq) });
  if (serve?.delayMs) query.set('delay', String(serve.delayMs));
  if (serve?.fail) query.set('fail', '1');
  fontStyle = document.createElement('style');
  fontStyle.textContent = `@font-face{font-family:"${family}";src:url("${TEST_FONT_PATH}?${query}") format("woff2");}`;
  document.head.appendChild(fontStyle);
  return family;
}

// requestAnimationFrame 호출 수(AC-ENG-003). 엔진은 컨테이너 문서의 창(= window)에서 이 함수를 부른다
let rafCalls = 0;
const originalRaf = window.requestAnimationFrame.bind(window);
const lastFrameIndex = (): number => {
  const frames = recorder?.frames ?? [];
  return frames.length === 0 ? 0 : (frames[frames.length - 1] as FrameRecord).index;
};
// M8a CPU 프레임 시간(design.md §9.2 "프레임 함수 앞뒤 performance.now()"): 콜백을 감싸 앞뒤 시각을 재고, 그 콜백이 이 페이지
// 에디터의 계측 기록에 프레임을 남겼을 때만(= 엔진 프레임 함수) 기록한다. 시험 쪽 콜백(nextFrame 등)은 프레임을 남기지 않아 빠진다
window.requestAnimationFrame = (cb: FrameRequestCallback): number => {
  rafCalls++;
  return originalRaf((time) => {
    const owner = recorder;
    const before = lastFrameIndex();
    const start = performance.now();
    cb(time);
    const end = performance.now();
    const index = lastFrameIndex();
    if (owner !== null && recorder === owner && index !== before)
      cpuFrameLog.push({ index, ms: end - start, end });
  });
};

const summarize = (frame: FrameRecord): FrameSummary => {
  const { calls, glyphsGenerated, drawnTableIds, drawnRowCounts, rankUploads, ...rest } = frame;
  void rankUploads;
  // 호출 목록·그려진 테이블 목록은 크고 시험 쪽에서 개수만 쓰므로 넘기지 않는다(목록은 lastDrawn())
  void calls;
  void drawnRowCounts;
  return { ...rest, glyphsGenerated: glyphsGenerated.length, drawnTables: drawnTableIds.length };
};

async function loadSchema(tables: number): Promise<Schema> {
  const cached = schemaCache.get(tables);
  if (cached) return cached;
  const response = await fetch(`schema-${tables}.json`);
  if (!response.ok) throw new Error(`schema-${tables}.json: HTTP ${response.status}`);
  const loaded = (await response.json()) as Schema;
  schemaCache.set(tables, loaded);
  return loaded;
}

/** 위치를 지운 테이블 사본(M8a 자동 배치 중 패닝, layout-harness.ts와 같은 방법) */
function withoutPosition(table: Schema['tables'][number]): Schema['tables'][number] {
  const copy = { ...table };
  delete copy.position;
  return copy;
}

function requireEditor(): ErdEditor {
  if (!editor) throw new Error('mount() first');
  return editor;
}

function requireInternals(): EditorInternals {
  if (!internals) throw new Error('mount() first');
  return internals;
}

function rendererInfo(): RendererInfo {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl)
    return { webgl2: false, renderer: '', vendor: '', version: '', userAgent: navigator.userAgent };
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const info: RendererInfo = {
    webgl2: true,
    renderer: String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    vendor: String(gl.getParameter(ext ? ext.UNMASKED_VENDOR_WEBGL : gl.VENDOR)),
    version: String(gl.getParameter(gl.VERSION)),
    userAgent: navigator.userAgent,
  };
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return info;
}

const harness: ErdHarness = {
  async mount(options) {
    harness.release();
    let schema: Schema;
    if (options.schema) {
      schema = options.schema;
    } else if (options.fixture === 'layering') {
      schema = layeringSchema({ lOnTop: options.lOnTop ?? false });
    } else if (options.fixture === 'markers') {
      schema = markerSchema(options.notation ?? 'ie');
    } else if (options.fixture === 'edges') {
      schema = edgeSchemaWithNotation(options.notation ?? 'ie');
    } else if (options.fixture === 'glyphs') {
      schema = glyphSchema();
    } else if (options.fixture === 'selection') {
      schema = selectionSchema();
    } else if (options.fixture === 'view') {
      schema = viewSchema();
    } else if (options.fixture === 'lineage') {
      schema = lineageSchema();
    } else if (options.fixture === 'notation') {
      schema = notationSchema();
    } else {
      const loaded = await loadSchema(options.tables);
      const base = options.unpositioned
        ? { ...loaded, tables: loaded.tables.map(withoutPosition) }
        : loaded;
      schema = options.dragSubject ? withDragSubject(base) : base;
      if (options.layeringBench) schema = withLayering(schema, { lOnTop: options.lOnTop ?? false });
      if (options.notation) {
        schema = {
          ...schema,
          view: { names: 'logical', notation: options.notation, visibleFields: [] },
        };
      }
    }
    if (options.exclude) schema = schemaWithout(schema, options.exclude);
    // 엔진 기본값은 그림자 켬이지만(2026-11-20 변경), 그리기 호출·층 판정·기준 이미지 시험은 그림자 끈 화면을 기준으로 쓰였다.
    // 시험이 shadow를 주지 않고 데이터에도 tableShadow가 없으면 끈다. 기본값 자체는 public-api·ui 시험이 따로 본다
    const shadow = options.shadow ?? (schema.view?.tableShadow === undefined ? false : undefined);
    if (shadow !== undefined) {
      schema = {
        ...schema,
        view: {
          names: schema.view?.names ?? 'logical',
          notation: schema.view?.notation ?? 'ie',
          ...schema.view,
          tableShadow: shadow,
        },
      };
    }
    container = document.createElement('div');
    container.style.cssText = 'position:fixed;inset:0;overflow:hidden';
    document.body.appendChild(container);
    recorder = createGLRecorder({ maxFrames: 20_000, now: () => performance.now() });
    cpuFrameLog = [];
    extraDrawGl = null;
    if (options.regression === 'extra-draw') {
      // 시험 변경(AC-ENG-023): 프레임 끝(마지막 그리기 뒤, 기록 닫기 전)에 계측된 컨텍스트로 실제 그리기 호출 하나를 더 낸다
      const rec = recorder;
      const endFrame = rec.endFrame.bind(rec);
      rec.endFrame = () => {
        if (extraDrawGl) {
          rec.setPipeline('regression-extra-draw');
          extraDrawGl.drawArrays(extraDrawGl.POINTS, 0, 0);
          rec.setPipeline(null);
        }
        return endFrame();
      };
    }
    heldWorkers = options.layoutHold
      ? createHeldWorkers(new URL('./layout-worker.js', import.meta.url), true)
      : null;
    const family = declareTestFont(options.font);
    if (options.preloadFont && family !== null) await document.fonts.load(`16px "${family}"`);
    mountFonts = {
      web: family === null ? null : `"${family}", ${DEFAULT_FALLBACK_FONT}`,
      fallback: DEFAULT_FALLBACK_FONT,
    };
    const createOptions: InternalCreateErdOptions = {
      schema,
      instrumentation: recorder,
      fonts: { webFonts: family === null ? [] : [family] },
      onInternals: (value) => {
        internals = value;
      },
      ...(options.lowEnd === undefined ? {} : { lowEnd: options.lowEnd }),
      ...(options.readOnly === undefined ? {} : { readOnly: options.readOnly }),
      ...(options.glyphBudgetMs === undefined ? {} : { glyphBudgetMs: options.glyphBudgetMs }),
      ...(options.marqueeMode === undefined ? {} : { marqueeMode: options.marqueeMode }),
      ...(options.snap === undefined ? {} : { snap: options.snap }),
      ...(options.emptyAreaDrag === undefined ? {} : { emptyAreaDrag: options.emptyAreaDrag }),
      ...(options.regression === 'full-upload' ? { fullUpload: true } : {}),
      ...(heldWorkers ? { layoutWorker: heldWorkers.factory } : {}),
    };
    mountedAt = performance.now();
    const created = createErd(container, createOptions);
    contextLog = [];
    lostPrevented = [];
    hostCalls = [];
    watchingHost = false;
    changeEvents = 0;
    created.on('change', () => changeEvents++);
    editRequestLog = [];
    created.on('editrequest', (request) => editRequestLog.push(request));
    created.on('contextlost', () => contextLog.push('contextlost'));
    created.on('contextrestored', () => contextLog.push('contextrestored'));
    const canvas = container.querySelector('canvas');
    // 엔진 컨텍스트(계측 래퍼가 같은 객체에 씌워져 있다). 시험 변경 extra-draw의 그리기 호출도 이 컨텍스트로 낸다
    const engineGl = canvas?.getContext('webgl2') ?? null;
    if (options.regression === 'extra-draw') extraDrawGl = engineGl;
    loseExt = engineGl?.getExtension('WEBGL_lose_context') ?? null;
    // 엔진의 손실 처리(먼저 붙음) 뒤에 불리는 리스너로 defaultPrevented를 읽는다
    canvas?.addEventListener('webglcontextlost', (e) => lostPrevented.push(e.defaultPrevented));
    if (options.decorate === 'every-10th') {
      const columns = schema.tables.flatMap((t) => t.columns).filter((_, k) => k % 10 === 9);
      pluginHost(created)?.setDecorations(
        'bench',
        columns.flatMap((c) =>
          (['highlight', 'badge'] as const).map((kind) => ({
            target: { kind: 'column' as const, id: c.id },
            kind,
            token: 'warning' as const,
            text: '벤치',
          })),
        ),
      );
    }
    editor = watchHost(created);
    if (options.viewport) editor.setViewport(options.viewport);
  },
  async settle(maxFrames = 2_000) {
    let frames = 0;
    while (requireInternals().scheduler.bits !== 0 && frames < maxFrames) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      frames++;
    }
    // 마지막 프레임 함수가 끝난 뒤(같은 rAF 차례의 다음 콜백)까지 기다린다
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    // 진단(T-082): 다시 켜진 상태 비트와 글꼴 상태를 함께 알린다(글꼴 도착이 깨운 것인지 가린다)
    const bits = requireInternals().scheduler.bits;
    if (bits !== 0)
      throw new Error(
        `not settled after ${frames} frames (bits ${bits}, font ${requireInternals().fontState()})`,
      );
    return frames;
  },
  async waitForFont(timeoutMs = 20_000) {
    const start = performance.now();
    while (requireInternals().fontState() === 'waiting') {
      if (performance.now() - start > timeoutMs) throw new Error('font still waiting');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return requireInternals().fontState();
  },
  async waitForWebFont(timeoutMs = 20_000) {
    const start = performance.now();
    while (requireInternals().fontState() !== 'web') {
      if (performance.now() - start > timeoutMs)
        throw new Error(`web font not loaded (font ${requireInternals().fontState()})`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  },
  fontState: () => requireInternals().fontState(),
  mountFonts: () => mountFonts,
  glyphTimeline(from = 0): GlyphFrameRecord[] {
    return (recorder?.frames ?? [])
      .filter((f) => f.index >= from)
      .map((f) => ({
        t: (f.time ?? 0) - mountedAt,
        generated: f.glyphsGenerated.length,
        fonts: [...new Set(f.glyphsGenerated.map((g) => g.font))],
        genMs: f.glyphGenMs,
        pending: f.glyphPending,
        cleared: f.atlasCleared,
        atlasFull: f.atlasFull,
      }));
  },
  glyphChars() {
    const { glyphs } = requireInternals().renderData;
    const out = new Set<string>();
    // 빈 자리(데이터만 바뀐 프레임에 비운 옛 구간, M6b)는 그린 글자가 아니다
    for (let k = 0; k < glyphs.count; k++) if (!glyphs.blankAt(k)) out.add(glyphs.charAt(k));
    return [...out];
  },
  atlasStats(): AtlasStats {
    const { atlas } = requireInternals().glyphs;
    return {
      pageSize: atlas.pageSize,
      pages: atlas.pageStats(),
      evictions: atlas.evictions,
      count: atlas.count,
    };
  },
  nextFrame: () =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  frames: () => (recorder ? recorder.frames.map(summarize) : []),
  lastFrame() {
    const frames = recorder?.frames ?? [];
    const last = frames[frames.length - 1];
    if (!last) throw new Error('no frame recorded yet');
    return summarize(last);
  },
  frameCount: () => recorder?.frames.length ?? 0,
  cpuFrames: (from = 0) => cpuFrameLog.filter((f) => f.index >= from).map((f) => ({ ...f })),
  mountedAt: () => mountedAt,
  layoutHeld: () => heldWorkers?.held() ?? [],
  getViewport: () => requireEditor().getViewport(),
  setViewport: (viewport) => requireEditor().setViewport(viewport),
  columnZoom() {
    const first = requireInternals().store.getSchema().tables[0]?.position ?? { x: 0, y: 0 };
    requireEditor().setViewport({ x: first.x - 40, y: first.y - 40, zoom: 1 });
  },
  zoomToTable(tableId) {
    const rect = harness.tableRect(tableId);
    if (!rect) throw new Error(`no table ${tableId}`);
    requireEditor().setViewport({ x: rect.x - 100, y: rect.y - 100, zoom: 1 });
  },
  setZoom(zoom) {
    const e = requireEditor();
    const v = e.getViewport();
    const w = container?.clientWidth ?? 0;
    const h = container?.clientHeight ?? 0;
    const cx = v.x + w / 2 / v.zoom;
    const cy = v.y + h / 2 / v.zoom;
    e.setViewport({ x: cx - w / 2 / zoom, y: cy - h / 2 / zoom, zoom });
  },
  canvasSize() {
    const canvas = container?.querySelector('canvas');
    if (!canvas) throw new Error('no canvas');
    return {
      width: canvas.width,
      height: canvas.height,
      cssWidth: canvas.clientWidth,
      cssHeight: canvas.clientHeight,
    };
  },
  readFrame() {
    const image = requireEditor().readFrame();
    if (!image) return null;
    let binary = '';
    for (let i = 0; i < image.data.length; i += 0x8000)
      binary += String.fromCharCode(...image.data.subarray(i, i + 0x8000));
    return { width: image.width, height: image.height, rgbaBase64: btoa(binary) };
  },
  glError() {
    const gl = container?.querySelector('canvas')?.getContext('webgl2');
    return gl ? gl.getError() : -1;
  },
  rendererInfo,
  moveTable: (tableId, x, y) => requireInternals().moveTables([{ tableId, x, y }]),
  tableRect(tableId) {
    const data = requireInternals().renderData;
    const i = data.tables.indexOf(tableId);
    return i < 0 ? null : data.tables.rect(i);
  },
  uploadBound: (tableId, raised) =>
    movedBytesUpperBound(requireInternals().renderData, tableId, raised),
  glyphRangeBytes(tableId) {
    const data = requireInternals().renderData;
    const range = data.glyphs.rangeOf(data.tables.indexOf(tableId));
    return (range?.[1] ?? 0) * data.glyphs.field.components * Float32Array.BYTES_PER_ELEMENT;
  },
  neighbourRange: (tableId) => requireInternals().renderData.neighbourRange(tableId),
  drainRewritten: () => requireInternals().renderData.drainRewritten(),
  execute: (command) => requireInternals().store.execute(command).ok,
  clearRenderDataKeepsModel() {
    const { store, renderData } = requireInternals();
    const model = store.getSchema();
    const before = JSON.stringify(model);
    renderData.clear();
    return store.getSchema() === model && JSON.stringify(model) === before;
  },
  schedulerBits: () => requireInternals().scheduler.bits,
  lastDrawn() {
    const last = recorder?.frames[recorder.frames.length - 1];
    return { ids: [...(last?.drawnTableIds ?? [])], rows: [...(last?.drawnRowCounts ?? [])] };
  },
  symbols() {
    const data = requireInternals().renderData.symbols;
    // 기록에는 UV가 없으므로 GPU 칸(x, y, w, h, u0, v0, u1, v1, …)에서 같은 사각형 인스턴스를 찾아 UV를 붙인다(빈 자리는 넓이 0)
    const a = data.field.array;
    const uvs = new Map<string, [number, number, number, number]>();
    for (let k = 0; k < data.count; k++) {
      const at = k * SYMBOL_STRIDE;
      const key = [a[at], a[at + 1], a[at + 2], a[at + 3]].join(',');
      uvs.set(key, [a[at + 4], a[at + 5], a[at + 6], a[at + 7]] as [
        number,
        number,
        number,
        number,
      ]);
    }
    return data.instances().map((s) => {
      const uv = uvs.get(
        [Math.fround(s.x), Math.fround(s.y), Math.fround(s.w), Math.fround(s.h)].join(','),
      );
      return { ...s, color: [...s.color], ...(uv ? { uv } : {}) };
    });
  },
  edgeGeometry() {
    const data = requireInternals().renderData;
    const out: EdgeGeometry[] = [];
    for (let slot = 0; slot < data.edges.slots; slot++) {
      const rel = data.relationshipAt(slot);
      const ends = data.edgeEnds(slot);
      if (!rel || !ends) continue;
      const segments: number[][] = [];
      const along: number[] = [];
      for (let k = slot * SEGMENTS_PER_EDGE; k < (slot + 1) * SEGMENTS_PER_EDGE; k++) {
        if (isHidden(data.edges.style.array[k] as number)) continue;
        segments.push([
          data.edges.x0.array[k] as number,
          data.edges.y0.array[k] as number,
          data.edges.x1.array[k] as number,
          data.edges.y1.array[k] as number,
        ]);
        along.push(data.edges.along.array[k] as number);
      }
      const first = slot * SEGMENTS_PER_EDGE;
      out.push({
        id: rel.id,
        identifying: rel.identifying,
        dashed:
          ((data.edges.style.array[slot * SEGMENTS_PER_EDGE] as number) & EDGE_STYLE_DASHED) !== 0,
        segments,
        along,
        total: data.edges.total.array[first] as number,
        solidHead: data.edges.solidHead.array[first] as number,
        solidTail: data.edges.solidTail.array[first] as number,
        trunk: data.trunkOf(rel.id) ?? '',
        lane: data.laneRecord(rel.id) ?? null,
        parent: {
          tableId: rel.parentTableId,
          columnId: rel.parentColumnIds[0] ?? '',
          x: ends.parent.x,
          y: ends.parent.y,
        },
        child: {
          tableId: rel.childTableId,
          columnId: rel.childColumnIds[0] ?? '',
          x: ends.child.x,
          y: ends.child.y,
        },
      });
    }
    return out;
  },
  glyphSummary(): GlyphSummary {
    const { glyphs } = requireInternals().renderData;
    const zoom = requireEditor().getViewport().zoom;
    const roles: Record<string, number> = {};
    let min: number | null = null;
    let count = 0;
    for (let k = 0; k < glyphs.count; k++) {
      if (glyphs.blankAt(k)) continue;
      count++;
      const role = glyphs.roleAt(k);
      roles[role] = (roles[role] ?? 0) + 1;
      const px = glyphs.sizeAt(k) * zoom;
      if (min === null || px < min) min = px;
    }
    return { count, roles, minScreenPx: min };
  },
  hitTest: (x, y) => requireInternals().hitTest(x, y),
  marquee: (rect) => requireInternals().marquee(rect),
  resetRafCount() {
    rafCalls = 0;
  },
  rafCount: () => rafCalls,
  worldToClient(x, y) {
    const v = requireEditor().getViewport();
    const r = container?.getBoundingClientRect();
    return { x: (x - v.x) * v.zoom + (r?.left ?? 0), y: (y - v.y) * v.zoom + (r?.top ?? 0) };
  },
  headerPoint(tableId) {
    const rect = harness.tableRect(tableId);
    if (!rect) throw new Error(`no table ${tableId}`);
    return harness.worldToClient(rect.x + rect.w / 2, rect.y + 10);
  },
  modelPosition(tableId) {
    const t = requireInternals()
      .store.getSchema()
      .tables.find((x) => x.id === tableId);
    return t?.position ? { x: t.position.x, y: t.position.y } : null;
  },
  modelJson: () => JSON.stringify(requireInternals().store.getSchema()),
  serialize: (format) => requireEditor().serialize(format),
  canUndo: () => requireInternals().store.canUndo(),
  undo: () => requireInternals().store.undo() !== null,
  getSelection: () => requireEditor().getSelection(),
  selectionItems: () => requireInternals().interaction.selection.items(),
  guides: () => [...requireInternals().interaction.guides],
  marqueeRect: () => requireInternals().interaction.marqueeRect,
  inputMode: () => requireInternals().interaction.state.mode,
  zoomBy: (factor) => requireEditor().zoomBy(factor),
  fitAll: () => requireEditor().fitAll(),
  fitSelection: () => requireEditor().fitSelection(),
  selectTables(ids) {
    const { interaction, renderData } = requireInternals();
    interaction.selection.replace(ids.map((id) => ({ kind: 'table', id })));
    renderData.setSelected(ids, []);
    requireInternals().scheduler.invalidate('dataDirty');
  },
  focus() {
    container?.focus();
  },
  dataBounds: () => requireInternals().renderData.bounds(),
  getView: () => requireEditor().getView(),
  setView: (patch) => requireEditor().setView(patch).ok,
  getTheme: () => requireEditor().getTheme(),
  setTheme: (name) => requireEditor().setTheme(name),
  resizeContainer(width, height) {
    if (!container) throw new Error('mount() first');
    container.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:${height}px;overflow:hidden`;
  },
  measureText(text, px) {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.font = `${px}px ${mountFonts.web ?? mountFonts.fallback}`;
    return ctx.measureText(text).width;
  },
  drawnGlyphText(tableId) {
    const data = requireInternals().renderData;
    const i = data.tables.indexOf(tableId);
    const range = i < 0 ? undefined : data.glyphs.rangeOf(i);
    const out: Record<string, string> = {};
    if (!range) return out;
    for (let k = range[0]; k < range[0] + range[1]; k++) {
      const role = data.glyphs.roleAt(k);
      out[role] = (out[role] ?? '') + data.glyphs.charAt(k);
    }
    return out;
  },
  drawnTypes(tableId) {
    const data = requireInternals().renderData;
    const i = data.tables.indexOf(tableId);
    const range = i < 0 ? undefined : data.glyphs.rangeOf(i);
    const out: Record<string, string> = {};
    if (!range) return out;
    const top = data.tables.rect(i).y + HEADER_HEIGHT;
    const columns = data.rowColumns(i);
    const a = data.glyphs.field.array;
    for (let k = range[0]; k < range[0] + range[1]; k++) {
      if (data.glyphs.blankAt(k) || data.glyphs.roleAt(k) !== 'type') continue;
      // 글리프 세로 가운데로 행을 정한다(행 가운데 = top + j × 행 높이 + 행 높이 / 2)
      const y = (a[k * GLYPH_STRIDE + 1] as number) + (a[k * GLYPH_STRIDE + 3] as number) / 2;
      const column = columns[Math.floor((y - top) / ROW_HEIGHT)];
      if (column) out[column.id] = (out[column.id] ?? '') + data.glyphs.charAt(k);
    }
    return out;
  },
  typeCell(tableId) {
    const data = requireInternals().renderData;
    const i = data.tables.indexOf(tableId);
    const cell = data.layoutAt(i)?.cells.find((c) => c.kind === 'type');
    return cell
      ? { width: cell.end - cell.start, columns: data.rowColumns(i).map((c) => c.id) }
      : null;
  },
  hoverInfo: (id) => requireEditor().getHoverInfo(id),
  tooltipLines(id) {
    const info = requireEditor().getHoverInfo(id);
    return info ? tooltipLines(info) : [];
  },
  describeSelection: () => requireEditor().describeSelection(),
  redo: () => requireInternals().store.redo() !== null,
  drawOverview: (rect) => requireEditor().drawOverview(rect),
  nameRect: (id) => requireEditor().getNameRect(id),
  uiS0: () => s0(),
  cellRect: (id, field) => requireEditor().getCellRect(id, field),
  elementRect: (id) => requireEditor().getElementRect(id),
  editRequests: () => [...editRequestLog],
  rowGlyphColors(tableId, row) {
    const data = requireInternals().renderData;
    const i = data.tables.indexOf(tableId);
    const range = i < 0 ? undefined : data.glyphs.rangeOf(i);
    const out: Record<string, [number, number, number]> = {};
    if (!range) return out;
    const top = data.tables.rect(i).y + HEADER_HEIGHT + row * ROW_HEIGHT;
    const a = data.glyphs.field.array;
    for (let k = range[0]; k < range[0] + range[1]; k++) {
      if (data.glyphs.blankAt(k) || data.glyphs.charAt(k) === '·') continue;
      const at = k * GLYPH_STRIDE;
      const y = (a[at + 1] as number) + (a[at + 3] as number) / 2;
      const role = data.glyphs.roleAt(k);
      if (y < top || y >= top + ROW_HEIGHT || out[role]) continue;
      out[role] = [a[at + 8] as number, a[at + 9] as number, a[at + 10] as number];
    }
    return out;
  },
  placeholderCount(tableId) {
    const data = requireInternals().renderData;
    const i = data.tables.indexOf(tableId);
    const range = i < 0 ? undefined : data.glyphs.rangeOf(i);
    let n = 0;
    if (range) {
      for (let k = range[0]; k < range[0] + range[1]; k++) {
        if (!data.glyphs.blankAt(k) && data.glyphs.charAt(k) === '·') n++;
      }
    }
    return n;
  },
  tableRows(tableId) {
    const data = requireInternals().renderData;
    const i = data.tables.indexOf(tableId);
    const range = i < 0 ? undefined : data.rows.rangeOf(i);
    if (!range) return null;
    const kinds: number[] = [];
    for (let j = 0; j < range.length; j++)
      kinds.push(data.rows.kind.array[range.start + j] as number);
    const pk = data.pkArea(i);
    return {
      columns: data.rowColumns(i).map((c) => c.id),
      kinds,
      pkArea: pk ? { x: pk.x, y: pk.y, w: pk.w, h: pk.h, dividerY: pk.dividerY } : null,
    };
  },
  rowPens(tableId) {
    const { renderData: data, glyphs: system } = requireInternals();
    const { fontPx, radius } = system.rasterizer;
    const range = data.glyphs.rangeOf(data.tables.indexOf(tableId));
    if (!range) return [];
    const a = data.glyphs.field.array;
    const stride = data.glyphs.field.components;
    const out: { role: string; y: number; left: number; right: number }[] = [];
    let last: { role: string; y: number; left: number; right: number; k: number } | null = null;
    for (let k = range[0]; k < range[0] + range[1]; k++) {
      if (data.glyphs.blankAt(k)) continue;
      const role = data.glyphs.roleAt(k);
      const scale = data.glyphs.sizeAt(k) / fontPx;
      const pen = (a[k * stride] as number) + radius * scale;
      const advance = (system.atlas.get(data.glyphs.charAt(k))?.advance ?? 0) * scale;
      const y = (a[k * stride + 1] as number) + (a[k * stride + 3] as number) / 2;
      // 같은 역할이 바로 이어지고 같은 줄(세로 가운데 1px 안)이면 한 묶음
      if (last && last.role === role && last.k === k - 1 && Math.abs(last.y - y) < 1) {
        last.right = pen + advance;
        last.k = k;
        continue;
      }
      if (last) out.push({ role: last.role, y: last.y, left: last.left, right: last.right });
      last = { role, y, left: pen, right: pen + advance, k };
    }
    if (last) out.push({ role: last.role, y: last.y, left: last.left, right: last.right });
    return out;
  },
  penSpan(tableId, role) {
    const { renderData: data, glyphs: system } = requireInternals();
    const { fontPx, radius } = system.rasterizer;
    const range = data.glyphs.rangeOf(data.tables.indexOf(tableId));
    if (!range) return null;
    const run: number[] = [];
    for (let k = range[0]; k < range[0] + range[1]; k++) {
      const same = data.glyphs.roleAt(k) === role;
      if (same && (run.length === 0 || run[run.length - 1] === k - 1)) run.push(k);
      else if (run.length > 0) break;
    }
    const first = run[0];
    const end = run[run.length - 1];
    if (first === undefined || end === undefined) return null;
    const v = requireEditor().getViewport();
    const scale = data.glyphs.sizeAt(first) / fontPx;
    const a = data.glyphs.field.array;
    const pen = (k: number) => (a[k * GLYPH_STRIDE] as number) + radius * scale;
    const advance = (system.atlas.get(data.glyphs.charAt(end))?.advance ?? 0) * scale;
    return { left: (pen(first) - v.x) * v.zoom, right: (pen(end) + advance - v.x) * v.zoom };
  },
  replaceVia(format, change) {
    const next = createStore(requireInternals().store.getSchema());
    if (!next.execute(change).ok) return { ok: false, changed: false, errors: 0 };
    const text = createFormatRegistry().get(format).serialize(next.getSchema());
    const result = requireEditor().load({ format, text });
    return result.ok
      ? { ok: true, changed: result.changed, errors: result.errors.length }
      : { ok: false, changed: false, errors: 0 };
  },
  uploadsSince(from) {
    let buffers = 0;
    let atlas = 0;
    let rank = 0;
    const generated: string[] = [];
    for (const f of recorder?.frames.slice(from) ?? []) {
      for (const c of f.calls) {
        if (c.kind !== 'upload') continue;
        if (c.pipeline === 'rank') rank += c.bytes;
        else if (c.name.startsWith('tex')) atlas += c.bytes;
        else buffers += c.bytes;
      }
      generated.push(...f.glyphsGenerated.map((g) => g.char));
    }
    return { buffers, atlas, rank, generated };
  },
  rankBytesSince: (from) => harness.uploadsSince(from).rank,
  rankUploadsSince(from) {
    const data = requireInternals().renderData;
    return (recorder?.frames.slice(from) ?? []).map((f) => {
      const ranks: Record<string, number> = {};
      for (const [slot, rank] of f.rankUploads ?? []) {
        const id = data.tables.idAt(slot);
        if (id !== undefined) ranks[id] = rank;
      }
      return { index: f.index, ranks };
    });
  },
  ranks() {
    const data = requireInternals().renderData;
    const out: Record<string, number> = {};
    for (const t of requireInternals().store.getSchema().tables) {
      out[t.id] = data.stacking.rankOf(data.tables.indexOf(t.id));
    }
    return out;
  },
  depthBits: () => recorder?.depthBits ?? null,
  changeCount: () => changeEvents,
  modelSchema: () => requireInternals().store.getSchema(),
  loadSchema(next) {
    const text = createFormatRegistry().get('json').serialize(next);
    return requireEditor().load({ format: 'json', text }).ok;
  },
  loadText: (format, text) => requireEditor().load({ format, text }).ok,
  copySelection: () => requireEditor().copySelection()?.text ?? null,
  paste(text, at) {
    requireEditor().paste(text, at);
  },
  focusElement: (id) => requireEditor().focusElement(id),
  getFocus: () => requireEditor().getFocus(),
  setFocusTo(target) {
    requireEditor().setFocus(target);
  },
  hasDomFocus: () => container !== null && document.activeElement === container,
  overlayColors: () =>
    requireInternals()
      .interaction.overlay(1)
      .map((r) => r.color.slice(0, 3).map((c) => Math.round(c * 255)) as [number, number, number]),
  selectItems(items) {
    requireInternals().interaction.select(items);
  },
  groupRect(groupId) {
    const data = requireInternals().renderData;
    const i = data.groups.indexOf(groupId);
    return i < 0 ? null : data.groups.rect(i);
  },
  markerParts: () =>
    // 끝 기호 선 부품 기록(T-092·T-093). 색은 요약에 넣지 않는다
    requireInternals()
      .renderData.markers.parts()
      .map(({ relationshipId, role, part, shape }) => ({ relationshipId, role, part, shape })),
  themeRgb() {
    const t = requireInternals().renderData.theme;
    const to255 = (c: readonly number[]): [number, number, number] => [
      Math.round((c[0] as number) * 255),
      Math.round((c[1] as number) * 255),
      Math.round((c[2] as number) * 255),
    ];
    return { canvasBg: to255(t.canvasBg), relLine: to255(t.relLine) };
  },
  symbolAtlasKinds: () => [...SYMBOL_KINDS],
  lineageState() {
    const data = requireInternals().renderData;
    const edges: Record<string, 'active' | 'dim' | 'plain'> = {};
    for (let slot = 0; slot < data.edges.slots; slot++) {
      const id = data.edges.idAt(slot);
      if (id === undefined) continue;
      const bits = data.edges.farStyle.array[slot] as number;
      edges[id] =
        (bits & EDGE_STYLE_ACTIVE) !== 0
          ? 'active'
          : (bits & EDGE_STYLE_DIM) !== 0
            ? 'dim'
            : 'plain';
    }
    const rows: string[] = [];
    for (let i = 0; i < data.tables.count; i++) {
      const id = data.tables.idAt(i);
      const range = data.rows.rangeOf(i);
      if (id === undefined || !range) continue;
      data.rowColumns(i).forEach((c, j) => {
        if (((data.rows.kind.array[range.start + j] as number) & ROW_KIND_ACTIVE) !== 0) {
          rows.push(`${id}#${c.id}`);
        }
      });
    }
    return { edges, rows: rows.sort() };
  },
  loseContext() {
    if (!loseExt) throw new Error('no WEBGL_lose_context');
    loseExt.loseContext();
  },
  restoreContext() {
    if (!loseExt) throw new Error('no WEBGL_lose_context');
    loseExt.restoreContext();
  },
  contextLog: () => [...contextLog],
  lostPrevented: () => [...lostPrevented],
  async waitForContextLog(count, timeoutMs = 20_000) {
    const start = performance.now();
    while (contextLog.length < count) {
      if (performance.now() - start > timeoutMs)
        throw new Error(`context log ${JSON.stringify(contextLog)} < ${count}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return [...contextLog];
  },
  liveResources() {
    if (!recorder) throw new Error('mount() first');
    return recorder.liveResources();
  },
  watchHostCalls(on) {
    watchingHost = on;
    if (on) hostCalls = [];
  },
  hostCalls: () => [...hostCalls],
  release() {
    editor?.release();
    container?.remove();
    fontStyle?.remove();
    fontStyle = null;
    loseExt = null;
    editor = null;
    internals = null;
    recorder = null;
    container = null;
    heldWorkers = null;
    extraDrawGl = null;
  },
};

window.erdHarness = harness;
window.erdLifecycle = lifecycleHarness;
window.erdLayout = layoutHarness;
window.erdApi = apiHarness;
// SPEC-UI-001 M1: UI 부품 끄기·교체 계약 (AC-UI-001·002)
window.erdUi = uiHarness;
// SPEC-UI-001 M3: 동작 대응표(AC-UI-003)와 내장 부품(AC-UI-004~011·022~024)
window.erdUiMap = uiMapHarness;
window.erdUiParts = uiPartsHarness;
// SPEC-PLUGIN-002 M1: 플러그인 화면 자리(AC-PLG2-003·004)
window.erdPlugins = pluginHarness;

// ── M2b 여러 에디터 페이지 (AC-ENG-014·015·016) ──────────────────────────────────────────────
// 구조: <div id="P">[ed-first][ed-third(나중)]</div> <button id="B"> <div id="ed-second">. P에 keydown 리스너 L(거품 단계).
interface MultiEntry {
  readonly container: HTMLDivElement;
  readonly editor: ErdEditor;
  readonly internals: EditorInternals;
  readonly focusLog: (FocusLogEntry | null)[];
  changes: number;
}
const multi = new Map<EditorSlot, MultiEntry>();
let multiRoot: HTMLElement[] = [];
let multiParent: HTMLDivElement | null = null;
let multiFixture: 'keyboard' | 'connect' | 'rel-s0' | 'rel-013' | 'rel-014' = 'keyboard';
/** 고정 자료 이름 → 스키마. SPEC-REL-001 M2 장면은 컨테이너를 크게(900×600) 둔다 */
const MULTI_SCHEMAS = {
  keyboard: keyboardSchema,
  connect: connectSchema,
  'rel-s0': s0Schema,
  'rel-013': rel013Schema,
  'rel-014': rel014Schema,
} as const;
let multiReadOnly = false;
const keyLog: KeyLogEntry[] = [];
const CONTAINER_CSS = 'width:420px;height:300px;flex:none;outline:none';

function multiEntry(slot: EditorSlot): MultiEntry {
  const entry = multi.get(slot);
  if (!entry) throw new Error(`no editor in slot ${slot}`);
  return entry;
}

function mountMulti(slot: EditorSlot, container: HTMLDivElement): void {
  container.id = `ed-${slot}`;
  container.style.cssText = multiFixture.startsWith('rel-')
    ? 'width:900px;height:600px;flex:none;outline:none'
    : CONTAINER_CSS;
  let internalsValue: EditorInternals | null = null;
  const options: InternalCreateErdOptions = {
    schema: MULTI_SCHEMAS[multiFixture](),
    fonts: { webFonts: [] },
    readOnly: multiReadOnly,
    onInternals: (value) => {
      internalsValue = value;
    },
  };
  const editor = createErd(container, options);
  const internals = internalsValue as unknown as EditorInternals;
  const entry: MultiEntry = { container, editor, internals, focusLog: [], changes: 0 };
  internals.store.subscribe(() => {
    entry.changes++;
  });
  editor.on('focuschange', (f) => entry.focusLog.push(f ? { ...f } : null));
  multi.set(slot, entry);
}

const pageRect = (r: DOMRect): PageRect => ({
  left: r.left,
  top: r.top,
  right: r.right,
  bottom: r.bottom,
});

function toClient(slot: EditorSlot, x: number, y: number): { x: number; y: number } {
  const { editor, container } = multiEntry(slot);
  const v = editor.getViewport();
  const r = container.getBoundingClientRect();
  return { x: (x - v.x) * v.zoom + r.left, y: (y - v.y) * v.zoom + r.top };
}

function multiTableRect(slot: EditorSlot, tableId: string) {
  const data = multiEntry(slot).internals.renderData;
  const i = data.tables.indexOf(tableId);
  if (i < 0) throw new Error(`no table ${tableId}`);
  return data.tables.rect(i);
}

const erdMulti: ErdMultiHarness = {
  async mount({ fixture, editors = 1, readOnly = false }) {
    erdMulti.release();
    harness.release();
    multiFixture = fixture;
    multiReadOnly = readOnly;
    document.body.style.cssText =
      'margin:0;padding:24px;display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap';
    multiParent = document.createElement('div');
    multiParent.id = 'P';
    multiParent.style.cssText = 'display:flex;gap:16px';
    multiParent.addEventListener('keydown', (e) =>
      keyLog.push({ key: e.key, shift: e.shiftKey, defaultPrevented: e.defaultPrevented }),
    );
    const first = document.createElement('div');
    multiParent.appendChild(first);
    const button = document.createElement('button');
    button.id = 'B';
    button.textContent = 'B';
    const second = document.createElement('div');
    document.body.append(multiParent, button, second);
    multiRoot = [multiParent, button, second];
    mountMulti('first', first);
    if (editors === 2) mountMulti('second', second);
    for (const slot of multi.keys()) await erdMulti.settle(slot);
  },
  async addThird() {
    if (!multiParent) throw new Error('mount() first');
    const third = document.createElement('div');
    multiParent.appendChild(third);
    mountMulti('third', third);
    await erdMulti.settle('third');
  },
  async settle(slot) {
    const { scheduler } = multiEntry(slot).internals;
    for (let frames = 0; scheduler.bits !== 0 && frames < 2_000; frames++) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  },
  setViewport: (slot, viewport) => multiEntry(slot).editor.setViewport(viewport),
  focusContainer: (slot) => multiEntry(slot).container.focus(),
  activeElementId: () => document.activeElement?.id ?? '',
  getFocus: (slot) => multiEntry(slot).editor.getFocus(),
  setFocus: (slot, target) =>
    multiEntry(slot).editor.setFocus(target as Parameters<ErdEditor['setFocus']>[0]),
  getSelection: (slot) => multiEntry(slot).editor.getSelection(),
  focusLog: (slot) => [...multiEntry(slot).focusLog],
  clearFocusLog: (slot) => {
    multiEntry(slot).focusLog.length = 0;
  },
  keyLog: () => [...keyLog],
  clearKeyLog: () => {
    keyLog.length = 0;
  },
  execute(slot, command) {
    const result = multiEntry(slot).editor.execute(command);
    return { ok: result.ok, message: result.ok ? '' : result.reason.message };
  },
  undo: (slot) => multiEntry(slot).editor.undo(),
  modelJson: (slot) => JSON.stringify(multiEntry(slot).internals.store.getSchema()),
  canUndo: (slot) => multiEntry(slot).internals.store.canUndo(),
  canRedo: (slot) => multiEntry(slot).internals.store.canRedo(),
  changeCount: (slot) => multiEntry(slot).changes,
  tableIds: (slot) =>
    multiEntry(slot)
      .internals.store.getSchema()
      .tables.map((t) => t.id),
  columnIds: (slot, tableId) =>
    multiEntry(slot)
      .internals.store.getSchema()
      .tables.find((t) => t.id === tableId)
      ?.columns.map((c) => c.id) ?? [],
  modelPosition(slot, tableId) {
    const t = multiEntry(slot)
      .internals.store.getSchema()
      .tables.find((x) => x.id === tableId);
    return t?.position ? { x: t.position.x, y: t.position.y } : null;
  },
  rowPoint(slot, tableId, row, dx) {
    const r = multiTableRect(slot, tableId);
    return toClient(slot, r.x + dx, r.y + HEADER_HEIGHT + row * ROW_HEIGHT + ROW_HEIGHT / 2);
  },
  headerPoint(slot, tableId) {
    const r = multiTableRect(slot, tableId);
    return toClient(slot, r.x + r.w / 2, r.y + HEADER_HEIGHT / 2);
  },
  tableClientRect(slot, tableId) {
    const r = multiTableRect(slot, tableId);
    const a = toClient(slot, r.x, r.y);
    const b = toClient(slot, r.x + r.w, r.y + r.h);
    return { left: a.x, top: a.y, right: b.x, bottom: b.y };
  },
  canvasClientRect(slot) {
    const canvas = multiEntry(slot).container.querySelector('canvas');
    if (!canvas) throw new Error('no canvas');
    return pageRect(canvas.getBoundingClientRect());
  },
  rejectionRect(slot) {
    const el = multiEntry(slot).container.querySelector('[data-erd-rejection]');
    return el ? pageRect(el.getBoundingClientRect()) : null;
  },
  rejectionText: (slot) =>
    multiEntry(slot).container.querySelector('[data-erd-rejection]')?.textContent ?? null,
  inputMode: (slot) => multiEntry(slot).internals.interaction.state.mode,
  connectHandles(slot) {
    return multiEntry(slot)
      .internals.interaction.connectHandles()
      .map(({ tableId, side, rect }) => {
        const a = toClient(slot, rect.x, rect.y);
        const b = toClient(slot, rect.x + rect.w, rect.y + rect.h);
        return { tableId, side, rect: { left: a.x, top: a.y, right: b.x, bottom: b.y } };
      });
  },
  connectDrop: (slot) => multiEntry(slot).internals.interaction.connectDrop,
  connectPreview(slot) {
    const preview = multiEntry(slot).internals.interaction.connectPreview;
    return preview
      ? { segments: preview.segments.map((s) => [...s] as const), routeCount: preview.routeCount }
      : null;
  },
  worldRow(slot, tableId, row) {
    const r = multiTableRect(slot, tableId);
    return {
      x: r.x,
      y: r.y,
      w: r.w,
      h: r.h,
      rowY: r.y + HEADER_HEIGHT + row * ROW_HEIGHT + ROW_HEIGHT / 2,
    };
  },
  getViewport: (slot) => multiEntry(slot).editor.getViewport(),
  rowKind(slot, tableId, columnId) {
    const data = multiEntry(slot).internals.renderData;
    const i = data.tables.indexOf(tableId);
    const k = i < 0 ? -1 : data.rowColumns(i).findIndex((c) => c.id === columnId);
    const range = i < 0 ? undefined : data.rows.rangeOf(i);
    return k < 0 || !range ? -1 : (data.rows.kind.array[range.start + k] as number);
  },
  release() {
    for (const entry of multi.values()) entry.editor.release();
    multi.clear();
    for (const el of multiRoot) el.remove();
    multiRoot = [];
    multiParent = null;
    keyLog.length = 0;
    document.body.style.cssText = '';
  },
};

window.erdMulti = erdMulti;
