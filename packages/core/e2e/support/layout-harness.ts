// M7b 자동 배치 워커 연동 시험 페이지 조각 (SPEC-ENGINE-001 T-060·T-061, AC-ENG-020). harness-entry.ts가 window.erdLayout에 건다.
// 에디터 하나(화면 전체 1280×800). 배치 워커는 시험 페이지의 layout-worker.js(엔진 배포 청크와 같은 소스)를 붙잡는 래퍼로 연다.
// 'none'이면 워커 공장이 null을 돌려 메인 스레드 대체 실행을 쓴다(console.warn 한 번).
// 위치 없는 데이터는 벤치마크 데이터(schema-<n>.json)에서 위치만 지운 것이다.
import {
  createErd,
  type EditorInternals,
  type ErdEditor,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { Command } from '../../src/model/commands/types.js';
import type { Schema, Table } from '../../src/model/types.js';
import { createGLRecorder, type GLRecorder } from '../../src/render/instrumentation.js';
import { createHeldWorkers, type HeldWorkers } from './held-worker.js';
import type {
  ErdLayoutHarness,
  LayoutCheck,
  LayoutFirstFrame,
  LayoutGridCheck,
} from './harness-types.js';

interface State {
  readonly editor: ErdEditor;
  readonly internals: EditorInternals;
  readonly recorder: GLRecorder;
  readonly container: HTMLDivElement;
  readonly workers: HeldWorkers | null;
  /** 요청 번호 → 요청 시점 테이블 ID 순서(결과 Float32Array의 순서) */
  readonly requestIds: Map<number, string[]>;
  readonly changes: string[];
  firstFrame: LayoutFirstFrame | null;
  frames: number;
}

let state: State | null = null;

function current(): State {
  if (!state) throw new Error('erdLayout.mount first');
  return state;
}

async function benchSchema(tables: number): Promise<Schema> {
  const response = await fetch(`schema-${tables}.json`);
  if (!response.ok) throw new Error(`schema-${tables}.json: HTTP ${response.status}`);
  return (await response.json()) as Schema;
}

function withoutPosition(table: Table): Table {
  const copy = { ...table };
  delete copy.position;
  return copy;
}

const nextFrame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

/** 새로 보낸 요청의 번호에 지금 모델의 테이블 ID 순서를 붙여 둔다 */
function noteRequests(s: State): void {
  if (!s.workers) return;
  const ids = s.internals.store.getSchema().tables.map((t) => t.id);
  for (const p of s.workers.posted()) if (!s.requestIds.has(p.id)) s.requestIds.set(p.id, ids);
}

/** 위치 없는 테이블의 렌더링 데이터 사각형이 ⌈√k⌉열 격자이고 서로 겹치지 않는가 */
function gridCheck(s: State): LayoutGridCheck {
  const rd = s.internals.renderData;
  const rects = s.internals.store
    .getSchema()
    .tables.filter((t) => t.position === undefined)
    .map((t) => rd.tables.rect(rd.tables.indexOf(t.id)));
  const k = rects.length;
  const rows = new Map<number, typeof rects>();
  for (const r of rects) rows.set(r.y, [...(rows.get(r.y) ?? []), r]);
  const ys = [...rows.keys()].sort((a, b) => a - b);
  let overlapFree = true;
  let maxPerRow = 0;
  for (let j = 0; j < ys.length; j++) {
    const row = (rows.get(ys[j] as number) ?? []).sort((a, b) => a.x - b.x);
    maxPerRow = Math.max(maxPerRow, row.length);
    for (let i = 0; i + 1 < row.length; i++) {
      const a = row[i] as (typeof row)[number];
      if (a.x + a.w > (row[i + 1] as (typeof row)[number]).x) overlapFree = false;
    }
    const bottom = Math.max(...row.map((r) => r.y + r.h));
    if (j + 1 < ys.length && bottom > (ys[j + 1] as number)) overlapFree = false;
  }
  const expectedCols = Math.ceil(Math.sqrt(k));
  return {
    unplaced: k,
    cols: maxPerRow,
    expectedCols,
    rows: ys.length,
    expectedRows: k === 0 ? 0 : Math.ceil(k / expectedCols),
    overlapFree,
  };
}

function positionsOf(s: State): Map<string, { x: number; y: number } | null> {
  return new Map(
    s.internals.store.getSchema().tables.map((t) => [t.id, t.position ? { ...t.position } : null]),
  );
}

export const layoutHarness: ErdLayoutHarness = {
  async mount({ tables, positioned, hold, worker }) {
    layoutHarness.release();
    const loaded = await benchSchema(tables);
    const schema: Schema = positioned
      ? loaded
      : { ...loaded, tables: loaded.tables.map(withoutPosition) };
    const container = document.createElement('div');
    container.style.cssText =
      'position:fixed;left:0;top:0;width:1280px;height:800px;overflow:hidden';
    document.body.appendChild(container);
    const recorder = createGLRecorder({ maxFrames: 50 });
    const workers =
      worker === 'real'
        ? createHeldWorkers(new URL('./layout-worker.js', import.meta.url), hold)
        : null;
    let internals: EditorInternals | null = null;
    const changes: string[] = [];
    const editor = createErd(container, {
      schema,
      instrumentation: recorder,
      fonts: { webFonts: [] },
      layoutWorker: workers ? workers.factory : () => null,
      onInternals: (value) => {
        internals = value;
      },
    } as InternalCreateErdOptions);
    editor.on('change', (e) => changes.push(e.cause));
    const s: State = {
      editor,
      internals: internals as unknown as EditorInternals,
      recorder,
      container,
      workers,
      requestIds: new Map(),
      changes,
      firstFrame: null,
      frames: 0,
    };
    state = s;
    noteRequests(s);
    // 엔진의 첫 프레임은 마운트 때 걸렸으므로 같은 프레임에서 그 뒤에 돈다
    await nextFrame();
    const stats = s.internals.layoutStats();
    s.firstFrame = {
      framesDrawn: recorder.frames.length,
      drawnTables: recorder.frames[0]?.drawnTableIds.length ?? 0,
      appliedAtFirstFrame: stats.applied,
      requestsAtFirstFrame: stats.requests,
      allUnplaced: s.internals.store.getSchema().tables.every((t) => t.position === undefined),
      grid: gridCheck(s),
    };
    return { tables: schema.tables.length, ids: schema.tables.map((t) => t.id) };
  },
  firstFrame: () => current().firstFrame,
  stats: () => current().internals.layoutStats(),
  changes: () => [...current().changes],
  posted: () => current().workers?.posted() ?? [],
  async waitHeld(count, timeoutMs = 60_000) {
    const s = current();
    const start = performance.now();
    while ((s.workers?.held().length ?? 0) < count) {
      if (performance.now() - start > timeoutMs) throw new Error(`waitHeld(${count}) timed out`);
      await nextFrame();
    }
    return s.workers?.held() ?? [];
  },
  release(id?: number) {
    if (id !== undefined) return current().workers?.release(id) ?? false;
    if (state) {
      state.editor.release();
      state.container.remove();
      state = null;
    }
    return true;
  },
  async waitApplied(count, { pan, timeoutMs = 60_000 }) {
    const s = current();
    const start = performance.now();
    let frames = 0;
    const changesBefore = s.changes.length;
    while (s.internals.layoutStats().applied < count) {
      if (performance.now() - start > timeoutMs) throw new Error(`waitApplied(${count}) timed out`);
      if (pan) {
        const v = s.editor.getViewport();
        s.editor.setViewport({ x: v.x + 3 / v.zoom, y: v.y, zoom: v.zoom });
      }
      await nextFrame();
      frames++;
    }
    // 적용 직후 한 프레임을 더 돌려 그 사이 알림까지 센다
    await nextFrame();
    return {
      ms: performance.now() - start,
      frames,
      changesDuring: s.changes.length - changesBefore,
    };
  },
  async settle(frames = 3) {
    for (let k = 0; k < frames; k++) await nextFrame();
  },
  tableIds: () =>
    current()
      .internals.store.getSchema()
      .tables.map((t) => t.id),
  position(id) {
    const t = current()
      .internals.store.getSchema()
      .tables.find((x) => x.id === id);
    return t ? (t.position ? { ...t.position } : null) : undefined;
  },
  select(ids) {
    current().internals.interaction.select(ids.map((id) => ({ kind: 'table' as const, id })));
  },
  relayout(target) {
    const s = current();
    s.editor.relayout(target);
    noteRequests(s);
  },
  execute(command: Command) {
    return current().editor.execute(command).ok;
  },
  undo: () => current().editor.undo(),
  serializeJson: () => current().editor.serialize('json'),
  load(text) {
    const s = current();
    const ok = s.editor.load({ format: 'json', text }).ok;
    noteRequests(s);
    return ok;
  },
  snapshot() {
    const s = current();
    const map = positionsOf(s);
    return [...map.entries()];
  },
  compare(snapshot, exclude = []) {
    const s = current();
    const now = positionsOf(s);
    const skip = new Set(exclude);
    const mismatches: string[] = [];
    let checked = 0;
    for (const [id, p] of snapshot) {
      if (skip.has(id)) continue;
      checked++;
      const q = now.get(id);
      if (q === undefined || p?.x !== q?.x || p?.y !== q?.y) {
        if (mismatches.length < 5)
          mismatches.push(`${id}: ${JSON.stringify(p)} vs ${JSON.stringify(q)}`);
        else mismatches.push('…');
      }
    }
    return { checked, mismatches: mismatches.slice(0, 6), mismatchCount: mismatches.length };
  },
  checkResult(requestId, exclude = []): LayoutCheck {
    const s = current();
    const result = s.workers?.result(requestId);
    const ids = s.requestIds.get(requestId);
    if (!result || !ids) throw new Error(`no result for request ${requestId}`);
    const skip = new Set(exclude);
    const now = positionsOf(s);
    const mismatches: string[] = [];
    let checked = 0;
    let matched = 0;
    ids.forEach((id, i) => {
      if (skip.has(id) || !now.has(id)) return;
      checked++;
      const p = now.get(id);
      const x = result[2 * i] as number;
      const y = result[2 * i + 1] as number;
      if (p && p.x === x && p.y === y) matched++;
      else if (mismatches.length < 5)
        mismatches.push(`${id}: ${JSON.stringify(p)} vs (${x}, ${y})`);
    });
    return { checked, matched, mismatches };
  },
  pushCheck(snapshot, selected) {
    const s = current();
    const rd = s.internals.renderData;
    const now = positionsOf(s);
    const chosen = new Set(selected);
    const before = new Map(snapshot);
    const boxes = new Map<string, { x: number; y: number; w: number; h: number }>();
    for (const [id, p] of now) {
      if (!p) continue;
      const r = rd.tables.rect(rd.tables.indexOf(id));
      boxes.set(id, { x: p.x, y: p.y, w: r.w, h: r.h });
    }
    type Box = { x: number; y: number; w: number; h: number };
    const overlaps = (a: Box, b: Box) =>
      a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const close = (a: Box, b: Box) =>
      a.x < b.x + b.w + 40 && b.x < a.x + a.w + 40 && a.y < b.y + b.h + 40 && b.y < a.y + a.h + 40;
    const all = [...boxes.entries()];
    let pushed = 0;
    let closePushed = 0;
    for (const [id, b] of all) {
      if (chosen.has(id)) continue;
      const p = before.get(id);
      if (p?.x === b.x && p?.y === b.y) continue;
      pushed++;
      if (all.some(([other, o]) => other !== id && close(b, o))) closePushed++;
    }
    let crossOverlaps = 0;
    for (const id of selected) {
      const a = boxes.get(id);
      if (!a) continue;
      for (const [other, o] of all) if (!chosen.has(other) && overlaps(a, o)) crossOverlaps++;
    }
    return { pushed, closePushed, crossOverlaps };
  },
  dragPoint(id) {
    const s = current();
    const rd = s.internals.renderData;
    const r = rd.tables.rect(rd.tables.indexOf(id));
    // 테이블 헤더가 화면 가운데 오도록 배율 1로 옮긴다(헤더 높이 28의 가운데)
    s.editor.setViewport({ x: r.x + r.w / 2 - 640, y: r.y + 14 - 400, zoom: 1 });
    const box = s.container.getBoundingClientRect();
    return { x: box.left + 640, y: box.top + 400 };
  },
};
