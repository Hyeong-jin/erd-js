import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { Schema } from '../../src/model/index.js';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { FAR_EDGE_CAP } from '../../src/render/lod.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createRenderer } from '../../src/render/renderer.js';
import { hitTest } from '../../src/render/spatial-index/hit-test.js';
import { createSpatialIndex, viewRectOf } from '../../src/render/spatial-index/index.js';
import { benchSchemaWithPositions } from '../support/bench-schema.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { createFakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';

// 전체 보기(멀리 단계) 테이블 잡기 (사용자 결정 2026-11-09, design.md §3.3):
// (1) 멀리 단계에서는 테이블을 관계선보다 먼저 잡는다.
// (2) 보이는 관계선 수가 상한(5,000. 시작값 2,000을 M8 기준 기기 측정 뒤 2026-11-11 사용자 결정으로 5,000으로 정함, T-084)을
//     넘으면 그 프레임에는 관계선을 그리지도 잡지도 않는다.

/** 테이블 A·B와 그 사이 관계 하나. A의 중심 잇는 선은 A 상자 안을 지난다 */
const pair: Schema = {
  version: 1,
  tables: [
    {
      id: 'A',
      physicalName: 'A',
      columns: [
        { id: 'A.id', physicalName: 'id', dataType: 'INT', nullable: false, primaryKey: true },
      ],
      position: { x: 0, y: 0 },
    },
    {
      id: 'B',
      physicalName: 'B',
      columns: [
        { id: 'B.a', physicalName: 'a', dataType: 'INT', nullable: true, primaryKey: false },
      ],
      position: { x: 1_000, y: 0 },
    },
  ],
  relationships: [
    {
      id: 'AB',
      parentTableId: 'A',
      parentColumnIds: ['A.id'],
      childTableId: 'B',
      childColumnIds: ['B.a'],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
  ],
  groups: [],
  subjectAreas: [],
};

const FAR = 0.1;

describe('멀리 단계 잡기 순서', () => {
  it('상한은 5,000이다(2026-11-11 사용자 결정, T-084)', () => {
    expect(FAR_EDGE_CAP).toBe(5_000);
  });

  it('멀리 단계에서는 관계선 위라도 테이블 안이면 테이블(또는 컬럼 행)을 잡는다', () => {
    const data = createRenderData(pair);
    const index = createSpatialIndex(data);
    const a = data.tables.rect(data.tables.indexOf('A'));
    const cy = a.y + a.h / 2;
    // A 오른쪽 끝 가까이, 중심 잇는 선 위
    const hit = hitTest(index, a.x + a.w - 2, cy, FAR);
    expect(hit?.kind === 'table' || hit?.kind === 'column').toBe(true);
    // 두 테이블 사이 빈 곳의 선은 관계선
    expect(hitTest(index, 600, cy, FAR)).toEqual({ kind: 'relationship', relationshipId: 'AB' });
  });

  it('가까이·중간 단계도 테이블 안의 점은 테이블이다(M9 층 개정: 관계선은 모든 테이블 아래, design.md §5). 테이블 밖은 관계선', () => {
    const data = createRenderData(pair);
    const index = createSpatialIndex(data);
    const s = data.edges.slotOf('AB');
    const k = s * 5;
    const x = data.edges.x0.array[k] as number;
    const y = data.edges.y0.array[k] as number;
    const hit = hitTest(index, x - 1, y, 1);
    expect(hit?.kind === 'table' || hit?.kind === 'column').toBe(true);
    expect(hit && 'tableId' in hit ? hit.tableId : null).toBe('A');
    expect(hitTest(index, x + 1, y, 1)).toEqual({ kind: 'relationship', relationshipId: 'AB' });
  });
});

describe('멀리 단계 관계선 수 상한', () => {
  it('보이는 선 수가 상한 이하이면 그리고 잡는다, 넘으면 그리지도 잡지도 않는다', () => {
    const data = createRenderData(pair);
    const index = createSpatialIndex(data, { farEdgeCap: 0 });
    const view = viewRectOf({ x: -200, y: -200, zoom: FAR }, 1280, 800);
    expect(index.updateFarEdges(view, 1)).toBe(true);
    expect(index.farEdgesHidden).toBe(true);
    const a = data.tables.rect(data.tables.indexOf('A'));
    expect(hitTest(index, 600, a.y + a.h / 2, FAR)).toBeNull();
    // 가까이 단계는 상한과 무관
    const s = data.edges.slotOf('AB');
    const k = s * 5;
    expect(
      hitTest(index, (data.edges.x0.array[k] as number) + 1, data.edges.y0.array[k] as number, 1),
    ).toEqual({ kind: 'relationship', relationshipId: 'AB' });
    const roomy = createSpatialIndex(data, { farEdgeCap: 1 });
    expect(roomy.updateFarEdges(view, 1)).toBe(false);
    expect(hitTest(roomy, 600, a.y + a.h / 2, FAR)).toEqual({
      kind: 'relationship',
      relationshipId: 'AB',
    });
  });

  it('렌더러: 상한을 넘은 멀리 단계 프레임은 관계선 인스턴스 0(그리기 호출 수는 그대로 1), 상한 안이면 그린다', () => {
    const schema = benchSchemaWithPositions(1_000);
    const run = (cap: number) => {
      const recorder = createGLRecorder();
      const gl = instrumentGL(createFakeGL(), recorder);
      const data = createRenderData(schema);
      const index = createSpatialIndex(data, { farEdgeCap: cap });
      const renderer = createRenderer(gl, {
        data,
        glyphs: createTestGlyphs(recorder),
        recorder,
        index,
      });
      const b = data.bounds();
      if (!b) throw new Error('no bounds');
      const zoom = Math.min(1280 / b.w, 800 / b.h);
      const frame = renderer.frame({
        viewport: { x: b.x, y: b.y, zoom },
        cssWidth: 1280,
        cssHeight: 800,
        pixelRatio: 1,
      });
      return { frame, index, live: data.edges.live };
    };
    const hidden = run(10);
    expect(hidden.frame?.lod).toBe('far');
    expect(hidden.index.farEdgesHidden).toBe(true);
    expect(hidden.frame?.instancesByPipeline.edge ?? 0).toBe(0);
    expect(hidden.frame?.drawCallsByPipeline.edge).toBe(1);
    const shown = run(1_000_000);
    expect(shown.index.farEdgesHidden).toBe(false);
    expect(shown.frame?.instancesByPipeline.edge ?? 0).toBeGreaterThan(10);
  });

  it('상한을 넘을 때는 보이는 관계선 질의를 하지 않는다(개수 세기만)', () => {
    const data = createRenderData(benchSchemaWithPositions(1_000));
    const index = createSpatialIndex(data, { farEdgeCap: 10 });
    let queries = 0;
    const original = index.edges.lines.query;
    index.edges.lines.query = (...args) => {
      queries++;
      return original(...args);
    };
    const b = data.bounds();
    if (!b) throw new Error('no bounds');
    const view = viewRectOf({ x: b.x, y: b.y, zoom: 0.05 }, 1280, 800);
    expect(index.updateFarEdges(view, 10)).toBe(true);
    expect(queries).toBe(0);
  });
});

/**
 * 관계선 relationshipCount개짜리 격자 스키마. 한 줄에 테이블 101개를 400 간격으로 놓고 옆 테이블끼리 잇는다(한 줄 관계선 100개).
 * 테이블은 모두 컬럼 하나라 높이가 같고, 멀리 단계 중심 잇는 선은 수평이다. 줄 간격 400은 배율 0.02의 허용 거리(200)보다 넓다
 */
function gridSchema(relationshipCount: number): Schema {
  const perRow = 100;
  const rows = Math.ceil(relationshipCount / perRow);
  const tables: Schema['tables'][number][] = [];
  const relationships: Schema['relationships'][number][] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c <= perRow; c++) {
      const id = `t${r}_${c}`;
      tables.push({
        id,
        physicalName: id,
        columns: [
          {
            id: `${id}.id`,
            physicalName: 'id',
            dataType: 'INT',
            nullable: false,
            primaryKey: true,
          },
        ],
        position: { x: c * 400, y: r * 400 },
      });
      if (c > 0 && relationships.length < relationshipCount) {
        const parent = `t${r}_${c - 1}`;
        relationships.push({
          id: `r${r}_${c}`,
          parentTableId: parent,
          parentColumnIds: [`${parent}.id`],
          childTableId: id,
          childColumnIds: [`${id}.id`],
          identifying: false,
          parentCardinality: 'one',
          childCardinality: 'zeroOrMany',
        });
      }
    }
  }
  return { version: 1, tables, relationships, groups: [], subjectAreas: [] };
}

describe('기본 상한 5,000 (T-084)', () => {
  // 배율 0.02(멀리 단계), 1280×800 화면이 격자 전체(가로 40,000, 세로 줄 수 × 400)를 덮는다
  const ZOOM = 0.02;
  const viewport = { x: -1_000, y: -1_000, zoom: ZOOM };
  const view = viewRectOf(viewport, 1280, 800);
  /** 첫 줄 첫 두 테이블 사이 빈 곳, 관계선 r0_1 위의 점 */
  const gapPoint = (data: ReturnType<typeof createRenderData>) => {
    const a = data.tables.rect(data.tables.indexOf('t0_0'));
    const b = data.tables.rect(data.tables.indexOf('t0_1'));
    return { x: (a.x + a.w + b.x) / 2, y: a.y + a.h / 2 };
  };
  const frameOf = (schema: Schema) => {
    const recorder = createGLRecorder();
    const gl = instrumentGL(createFakeGL(), recorder);
    const data = createRenderData(schema);
    const index = createSpatialIndex(data);
    const renderer = createRenderer(gl, {
      data,
      glyphs: createTestGlyphs(recorder),
      recorder,
      index,
    });
    const frame = renderer.frame({ viewport, cssWidth: 1280, cssHeight: 800, pixelRatio: 1 });
    return { frame, index, data };
  };

  it('보이는 선분이 2,000~5,000개인 프레임(3,000개)은 관계선을 그리고 잡는다', () => {
    const { frame, index, data } = frameOf(gridSchema(3_000));
    expect(frame?.lod).toBe('far');
    expect(index.farEdgesHidden).toBe(false);
    expect(frame?.instancesByPipeline.edge ?? 0).toBe(3_000);
    const p = gapPoint(data);
    expect(hitTest(index, p.x, p.y, ZOOM)).toEqual({
      kind: 'relationship',
      relationshipId: 'r0_1',
    });
  });

  it('보이는 선분이 정확히 5,000개이면 그리고 잡는다', () => {
    const data = createRenderData(gridSchema(5_000));
    const index = createSpatialIndex(data);
    expect(index.updateFarEdges(view, 1)).toBe(false);
    const p = gapPoint(data);
    expect(hitTest(index, p.x, p.y, ZOOM)).toEqual({
      kind: 'relationship',
      relationshipId: 'r0_1',
    });
  });

  it('보이는 선분이 5,000개를 넘으면(5,001개) 그리지도 잡지도 않는다', () => {
    const { frame, index, data } = frameOf(gridSchema(5_001));
    expect(frame?.lod).toBe('far');
    expect(index.farEdgesHidden).toBe(true);
    expect(frame?.instancesByPipeline.edge ?? 0).toBe(0);
    expect(frame?.drawCallsByPipeline.edge).toBe(1);
    const p = gapPoint(data);
    expect(hitTest(index, p.x, p.y, ZOOM)).toBeNull();
  });
});

describe('createErd 내부 옵션 farEdgeCap (M8 T-067 기준 기기 상한 측정)', () => {
  // 기준 기기 측정 키트(bench/engine-device)의 진단 묶음이 상한 후보(1,000·2,000·3,000·5,000)마다 그리기 비용을 재려고 썼다(M8 측정 자료).
  // 공개 API가 아니다(개발·시험 빌드 전용 InternalCreateErdOptions). 주지 않으면 FAR_EDGE_CAP 그대로다.
  const mountWith = (farEdgeCap?: number): EditorInternals => {
    const host = createFakeDomHost();
    let internals: EditorInternals | undefined;
    createErd(host.container, {
      schema: pair,
      fonts: { webFonts: [] },
      glyphBudgetMs: Number.POSITIVE_INFINITY,
      ...(farEdgeCap === undefined ? {} : { farEdgeCap }),
      onInternals: (value) => {
        internals = value;
      },
    } as InternalCreateErdOptions);
    host.flush();
    if (!internals) throw new Error('onInternals was not called');
    return internals;
  };
  const view = viewRectOf({ x: -200, y: -200, zoom: FAR }, 1280, 800);

  it('주면 공간 인덱스의 멀리 단계 상한이 그 값이다', () => {
    expect(mountWith(0).index.updateFarEdges(view, 1)).toBe(true);
  });

  it('주지 않으면 기본 상한(FAR_EDGE_CAP)이라 관계선 하나는 숨기지 않는다', () => {
    expect(mountWith().index.updateFarEdges(view, 1)).toBe(false);
  });
});
