import { describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/index.js';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { lodBand } from '../../src/render/lod.js';
import { isHidden } from '../../src/render/render-data/field.js';
import { HEADER_HEIGHT, ROW_HEIGHT, createRenderData } from '../../src/render/render-data/index.js';
import type { RenderData } from '../../src/render/render-data/index.js';
import { createRenderer } from '../../src/render/renderer.js';
import {
  EDGE_HIT_TOLERANCE_PX,
  hitTest,
  type HitResult,
} from '../../src/render/spatial-index/hit-test.js';
import {
  createSpatialIndex,
  viewRectOf,
  type ViewRect,
} from '../../src/render/spatial-index/index.js';
import { marqueeTables } from '../../src/render/spatial-index/marquee.js';
import { distanceToSegment } from '../../src/render/spatial-index/edge-index.js';
import { benchSchemaWithPositions } from '../support/bench-schema.js';
import { createFakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';
import { LAYER, LAYER_CROSSING_REL, layeringSchema } from '../support/layering-schema.js';

// AC-ENG-004 화면 밖 생략과 마우스 아래 요소 찾기 (REQ-ENG-004, T-020).
// Given 벤치마크 데이터(mixed, 고정 시드, 위치 포함)와 무작위로 고른 화면 위치 20곳
// When 각 위치에서 그려진 테이블 인스턴스 목록, 무작위 지점 1,000곳의 마우스 아래 요소(테이블, 컬럼 행, 관계선),
//      무작위 사각형 100개의 영역 선택 결과를 전수 검사 결과와 비교하면
// Then 세 가지 모두 전수 검사 결과와 같다. 컬럼은 공간 인덱스 항목에 들어 있지 않다(인덱스 항목 수 = 테이블 수).
// 전수 검사는 이 파일 안에서 인덱스 없이 모든 테이블·선분을 훑는 독립 구현이다.
// M9 층 판정(T-091): 전수 검사의 기준은 "그 점을 담는 테이블 가운데 쌓기 순위가 가장 높은 테이블(중간·가까이 단계면 그 안의 컬럼 행),
// 그 점을 담는 테이블이 없을 때만 허용 거리 안에서 가장 가까운 관계선"이다. 층 판정 장면(L·U, M을 가로지르는 관계)도 판정한다.

const CSS_WIDTH = 1280;
const CSS_HEIGHT = 800;
const SEED = 20261108;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- 전수 검사(인덱스를 쓰지 않음) ----

function bruteVisible(data: RenderData, v: ViewRect): string[] {
  const out: string[] = [];
  for (let i = 0; i < data.tables.count; i++) {
    if (isHidden(data.tables.flags.array[i] as number)) continue;
    const r = data.tables.rect(i);
    if (r.x < v.maxX && r.x + r.w > v.minX && r.y < v.maxY && r.y + r.h > v.minY) {
      out.push(data.tables.idAt(i) as string);
    }
  }
  return out;
}

function bruteHit(
  data: RenderData,
  x: number,
  y: number,
  zoom: number,
  farEdgesHidden: boolean,
): HitResult {
  const tolerance = EDGE_HIT_TOLERANCE_PX / zoom;
  const far = lodBand(zoom) === 'far';
  let best = -1;
  let bestD = Infinity;
  for (let s = 0; s < data.edges.slots; s++) {
    if (data.edges.idAt(s) === undefined) continue;
    const segs = far
      ? [
          [
            s,
            data.edges.farX0,
            data.edges.farY0,
            data.edges.farX1,
            data.edges.farY1,
            data.edges.farStyle,
          ] as const,
        ]
      : Array.from(
          { length: 5 },
          (_, k) =>
            [
              s * 5 + k,
              data.edges.x0,
              data.edges.y0,
              data.edges.x1,
              data.edges.y1,
              data.edges.style,
            ] as const,
        );
    for (const [k, X0, Y0, X1, Y1, style] of segs) {
      if (isHidden(style.array[k] as number)) continue;
      const d = distanceToSegment(
        x,
        y,
        X0.array[k] as number,
        Y0.array[k] as number,
        X1.array[k] as number,
        Y1.array[k] as number,
      );
      if (d <= tolerance && (d < bestD || (d === bestD && s > best))) {
        best = s;
        bestD = d;
      }
    }
  }
  // 멀리 단계에서 보이는 선 수가 상한을 넘은 프레임은 관계선을 잡지 않는다(M6a)
  if (far && farEdgesHidden) best = -1;
  const edgeHit: HitResult =
    best >= 0 ? { kind: 'relationship', relationshipId: data.edges.idAt(best) as string } : null;
  // M9 층 판정(design.md §5, D-24): 모든 단계에서 그 점을 담는 테이블 가운데 쌓기 순위가 가장 높은 테이블이 먼저,
  // 그 점을 담는 테이블이 없을 때만 관계선(관계선은 모든 테이블 아래에 그려진다)
  let top = -1;
  for (let i = 0; i < data.tables.count; i++) {
    if (isHidden(data.tables.flags.array[i] as number)) continue;
    const r = data.tables.rect(i);
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) {
      if (top < 0 || data.stacking.rankOf(i) > data.stacking.rankOf(top)) top = i;
    }
  }
  if (top < 0) return edgeHit;
  const table = data.tableAt(top);
  const tableId = data.tables.idAt(top) as string;
  const bodyTop = data.tables.rect(top).y + HEADER_HEIGHT;
  // 멀리 단계는 행을 그리지 않아 테이블 안 어디든 테이블이다
  if (!table || far || y < bodyTop) return { kind: 'table', tableId };
  const column = table.columns[Math.floor((y - bodyTop) / ROW_HEIGHT)];
  return column ? { kind: 'column', tableId, columnId: column.id } : { kind: 'table', tableId };
}

function bruteMarquee(data: RenderData, q: ViewRect, mode: 'intersect' | 'contain'): string[] {
  const out: string[] = [];
  for (let i = 0; i < data.tables.count; i++) {
    if (isHidden(data.tables.flags.array[i] as number)) continue;
    const r = data.tables.rect(i);
    const ok =
      mode === 'intersect'
        ? r.x < q.maxX && r.x + r.w > q.minX && r.y < q.maxY && r.y + r.h > q.minY
        : r.x >= q.minX && r.x + r.w <= q.maxX && r.y >= q.minY && r.y + r.h <= q.maxY;
    if (ok) out.push(data.tables.idAt(i) as string);
  }
  return out;
}

// ---- 시험 ----

const schema = benchSchemaWithPositions(10_000);
const data = createRenderData(noShadow(schema));
const index = createSpatialIndex(data);
const bounds = data.bounds();
if (!bounds) throw new Error('no bounds');
const random = rng(SEED);
/** 배율: 멀리·중간·가까이 단계를 고루(0.02~1.5) */
const randomZoom = (): number => 0.02 * Math.pow(75, random());
const randomWorldPoint = (): [number, number] => [
  bounds.x + random() * bounds.w,
  bounds.y + random() * bounds.h,
];

describe('AC-ENG-004: 공간 인덱스 결과 = 전수 검사', () => {
  it('인덱스 항목 수 = 테이블 수 (컬럼은 인덱스에 없다)', () => {
    index.tables.refresh();
    expect(index.tables.indexedCount).toBe(schema.tables.length);
    let columns = 0;
    for (const t of schema.tables) columns += t.columns.length;
    expect(columns).toBeGreaterThan(schema.tables.length);
  });

  it('화면 위치 20곳: 그려진 테이블 인스턴스 목록이 전수 검사와 같다', () => {
    const recorder = createGLRecorder();
    const gl = instrumentGL(createFakeGL(), recorder);
    const glyphs = createTestGlyphs(recorder);
    const renderer = createRenderer(gl, { data, glyphs, recorder, index });
    const summary: string[] = [];
    for (let p = 0; p < 20; p++) {
      const zoom = randomZoom();
      // 화면 가운데는 무작위 테이블 근처(빈 바다만 보는 위치가 되지 않게)
      const t = data.tables.rect(Math.floor(random() * data.tables.count));
      const cx = t.x + t.w / 2 + (random() - 0.5) * 600;
      const cy = t.y + t.h / 2 + (random() - 0.5) * 600;
      const viewport = { x: cx - CSS_WIDTH / 2 / zoom, y: cy - CSS_HEIGHT / 2 / zoom, zoom };
      const frame = renderer.frame({
        viewport,
        cssWidth: CSS_WIDTH,
        cssHeight: CSS_HEIGHT,
        pixelRatio: 1,
      });
      const expected = bruteVisible(data, viewRectOf(viewport, CSS_WIDTH, CSS_HEIGHT));
      expect(frame?.drawnTableIds).toEqual(expected);
      expect(frame?.instancesByPipeline['table-box'] ?? 0).toBe(expected.length);
      summary.push(`${zoom.toFixed(3)}:${expected.length}`);
    }
    process.stdout.write(`[AC-ENG-004] views=20 zoom:drawn ${summary.join(' ')}\n`);
  });

  it('무작위 지점 1,000곳: 마우스 아래 요소(테이블, 컬럼 행, 관계선)가 전수 검사와 같다', () => {
    // 쌓기 순위가 칸 번호와 달라지게 테이블 200개를 무작위로 올린다(M9 층 판정: 순위로 고름)
    const raised: string[] = [];
    for (let k = 0; k < 200; k++)
      raised.push(data.tables.idAt(Math.floor(random() * data.tables.count)) as string);
    data.raiseTables(raised);
    const kinds = { relationship: 0, table: 0, column: 0, none: 0 };
    for (let p = 0; p < 1_000; p++) {
      // 절반은 테이블 위를 노려 컬럼·관계선 경우가 고루 나오게 한다
      let x: number;
      let y: number;
      if (p % 2 === 0) [x, y] = randomWorldPoint();
      else {
        const i = Math.floor(random() * data.tables.count);
        const r = data.tables.rect(i);
        x = r.x - 10 + random() * (r.w + 20);
        y = r.y - 10 + random() * (r.h + 20);
      }
      const zoom = randomZoom();
      const got = hitTest(index, x, y, zoom);
      expect(got).toEqual(bruteHit(data, x, y, zoom, index.farEdgesHidden));
      kinds[got === null ? 'none' : got.kind]++;
    }
    process.stdout.write(`[AC-ENG-004] points=1000 ${JSON.stringify(kinds)}\n`);
    expect(kinds.column).toBeGreaterThan(0);
    expect(kinds.table).toBeGreaterThan(0);
    expect(kinds.relationship).toBeGreaterThan(0);
    expect(kinds.none).toBeGreaterThan(0);
  });

  it('무작위 사각형 100개: 영역 선택(겹침·포함 두 방식) 결과가 전수 검사와 같다', () => {
    const sizes: number[] = [];
    for (let p = 0; p < 100; p++) {
      const [x, y] = randomWorldPoint();
      const w = random() * bounds.w * 0.2;
      const h = random() * bounds.h * 0.2;
      const q = { minX: x, minY: y, maxX: x + w, maxY: y + h };
      for (const mode of ['intersect', 'contain'] as const) {
        const got = marqueeTables(index, q, mode);
        expect(got).toEqual(bruteMarquee(data, q, mode));
        if (mode === 'intersect') sizes.push(got.length);
      }
    }
    process.stdout.write(
      `[AC-ENG-004] rects=100 selected(min/max)=${Math.min(...sizes)}/${Math.max(...sizes)}\n`,
    );
  });
});

describe('영역 선택 질의', () => {
  it('끝점 순서와 상관없이(거꾸로 끈 사각형도) 같은 결과', () => {
    const r = data.tables.rect(0);
    const a = marqueeTables(index, {
      minX: r.x - 5,
      minY: r.y - 5,
      maxX: r.x + 50,
      maxY: r.y + 50,
    });
    const b = marqueeTables(index, {
      minX: r.x + 50,
      minY: r.y + 50,
      maxX: r.x - 5,
      maxY: r.y - 5,
    });
    expect(b).toEqual(a);
    expect(a).toContain(data.tables.idAt(0));
  });

  it('포함 방식은 테이블 사각형 전체가 들어와야 고른다', () => {
    const r = data.tables.rect(0);
    const tight = { minX: r.x, minY: r.y, maxX: r.x + r.w, maxY: r.y + r.h };
    expect(marqueeTables(index, tight, 'contain')).toContain(data.tables.idAt(0));
    const short = { ...tight, maxX: r.x + r.w - 1 };
    expect(marqueeTables(index, short, 'contain')).not.toContain(data.tables.idAt(0));
  });
});

describe('AC-ENG-004 층 판정 (M9): L·U와 M을 가로지르는 관계', () => {
  const layered = () => {
    const d = createRenderData(noShadow(layeringSchema()));
    return { d, ix: createSpatialIndex(d) };
  };
  const ZOOMS = { far: 4 / 12, middle: 5.5 / 12, near: 1 } as const;
  const tableOf = (hit: HitResult): string | null =>
    hit && (hit.kind === 'table' || hit.kind === 'column') ? hit.tableId : null;

  for (const [band, zoom] of Object.entries(ZOOMS)) {
    it(`(1) ${band}: L ∩ U의 점은 U이고, L을 올린 뒤에는 L이다`, () => {
      const { d, ix } = layered();
      const l = d.tables.rect(d.tables.indexOf(LAYER.L));
      const u = d.tables.rect(d.tables.indexOf(LAYER.U));
      const x = (Math.max(l.x, u.x) + Math.min(l.x + l.w, u.x + u.w)) / 2;
      const y = (Math.max(l.y, u.y) + Math.min(l.y + l.h, u.y + u.h)) / 2;
      expect(tableOf(hitTest(ix, x, y, zoom))).toBe(LAYER.U);
      d.raiseTables([LAYER.L]);
      expect(tableOf(hitTest(ix, x, y, zoom))).toBe(LAYER.L);
    });

    it(`(2) ${band}: M 안이면서 관계선에서 화면 1px 이내인 점은 M, M 밖은 그 관계`, () => {
      const { d, ix } = layered();
      const m = d.tables.rect(d.tables.indexOf(LAYER.M));
      const s = d.edges.slotOf(LAYER_CROSSING_REL);
      let lineY = NaN;
      for (let k = s * 5; k < s * 5 + 5; k++) {
        const x0 = d.edges.x0.array[k] as number;
        const x1 = d.edges.x1.array[k] as number;
        if (
          d.edges.y0.array[k] === d.edges.y1.array[k] &&
          Math.min(x0, x1) < m.x &&
          Math.max(x0, x1) > m.x + m.w
        )
          lineY = d.edges.y0.array[k] as number;
      }
      expect(Number.isFinite(lineY)).toBe(true);
      const off = 1 / zoom;
      expect(tableOf(hitTest(ix, m.x + m.w / 2, lineY + off * 0.9, zoom))).toBe(LAYER.M);
      // 멀리 단계는 중심 잇는 선분으로 잡으므로 M 밖의 점은 그 선분 위에서 고른다
      const far = band === 'far';
      const px = m.x - 6 / zoom;
      const py = far
        ? (() => {
            const fx0 = d.edges.farX0.array[s] as number;
            const fy0 = d.edges.farY0.array[s] as number;
            const fx1 = d.edges.farX1.array[s] as number;
            const fy1 = d.edges.farY1.array[s] as number;
            return fy0 + ((px - fx0) / (fx1 - fx0)) * (fy1 - fy0);
          })()
        : lineY;
      expect(hitTest(ix, px, py + off * 0.9, zoom)).toEqual({
        kind: 'relationship',
        relationshipId: LAYER_CROSSING_REL,
      });
    });
  }
});

/** 그림자 없이 그리기(이 시험은 그림자 단계를 세지 않는다. 그림자는 기본으로 켜져 있다) */
function noShadow(schema: Schema): Schema {
  return { ...schema, view: Object.assign({}, schema.view, { tableShadow: false }) };
}
