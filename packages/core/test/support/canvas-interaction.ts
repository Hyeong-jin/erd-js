// SPEC-CANVAS-001 상호작용 시험 도우미: 저장소 + 렌더 데이터 + 공간 색인 + 상호작용 제어기(test/interaction/pointer-lost.test.ts와 같은 짜임).
// 화면 점 = 월드 점 − 보기 원점(배율 1).
import {
  createInteraction,
  type EditRequest,
  type PointerInput,
} from '../../src/interaction/controller.js';
import type { Tool } from '../../src/interaction/canvas-object.js';
import { createStore } from '../../src/model/store.js';
import type { CanvasObject, Schema, Viewport } from '../../src/model/types.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';

export function canvasInteraction(
  schema: Schema,
  options: { readOnly?: boolean; origin?: { x: number; y: number }; mac?: boolean } = {},
) {
  const store = createStore(schema);
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  let viewport: Viewport = { x: options.origin?.x ?? 0, y: options.origin?.y ?? 0, zoom: 1 };
  syncStore(store, data, () => undefined);
  /** 제어기가 낸 편집 요청과 도구 바뀜(toolchange) 기록 */
  const edits: EditRequest[] = [];
  const tools: Tool[] = [];
  const ui = createInteraction(
    {
      store,
      data,
      index,
      getViewport: () => viewport,
      setViewport: (v) => {
        viewport = v;
      },
      invalidate: () => undefined,
      size: () => ({ width: 1600, height: 900 }),
      editRequest: (r) => edits.push(r),
      toolChanged: (t) => tools.push(t),
    },
    {
      marqueeMode: 'intersect',
      snap: false,
      ...(options.readOnly ? { readOnly: true } : {}),
      ...(options.mac !== undefined ? { mac: options.mac } : {}),
    },
  );
  store.subscribe(() => ui.pruneSelection());
  const p = (x: number, y: number, extra: Partial<PointerInput> = {}): PointerInput => ({
    id: 1,
    type: 'mouse',
    x: x - viewport.x,
    y: y - viewport.y,
    button: 0,
    shift: false,
    ...extra,
  });
  /** 월드 점에서 누르고 월드 점까지 끌어 놓는다(중간 점 하나) */
  const drag = (
    from: { x: number; y: number },
    to: { x: number; y: number },
    extra: Partial<PointerInput> = {},
  ) => {
    ui.pointerDown(p(from.x, from.y, extra));
    ui.pointerMove(p((from.x + to.x) / 2, (from.y + to.y) / 2, extra));
    ui.pointerMove(p(to.x, to.y, extra));
    ui.pointerUp(p(to.x, to.y, extra));
  };
  const click = (x: number, y: number) => {
    ui.pointerDown(p(x, y));
    ui.pointerUp(p(x, y));
  };
  const object = (id: string): CanvasObject | undefined =>
    store.getSchema().canvasObjects?.find((o) => o.id === id);
  return { store, data, ui, p, drag, click, object, viewport: () => viewport, edits, tools };
}

/** 빈 문서 */
export function emptySchema(): Schema {
  return { version: 1, tables: [], relationships: [], groups: [], subjectAreas: [] };
}
