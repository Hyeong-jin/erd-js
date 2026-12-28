// 공간 인덱스 묶음 (SPEC-ENGINE-001 T-017~T-020, design.md §5, REQ-ENG-004).
// 테이블 인덱스 하나를 화면 밖 생략·마우스 아래 요소 찾기·영역 선택이 함께 쓴다. 관계선은 보조 인덱스를 따로 둔다.
import { FAR_EDGE_CAP } from '../lod.js';
import type { RenderData } from '../render-data/index.js';
import { tableIndexSource, visibleTables, type ViewRect } from './culling.js';
import { createDynamicIndex, type DynamicIndex } from './dynamic-index.js';
import { createEdgeIndexes, visibleEdges, type EdgeIndexes } from './edge-index.js';

export { REBUILD_PENDING_THRESHOLD } from './dynamic-index.js';
export { viewRectOf, type ViewRect } from './culling.js';

export interface SpatialIndex {
  readonly data: RenderData;
  /** 테이블 사각형 인덱스(항목 = 테이블 칸) */
  readonly tables: DynamicIndex;
  readonly edges: EdgeIndexes;
  /** 보이는 테이블 칸(오름차순) */
  visibleTables(view: ViewRect, out?: number[]): number[];
  /** 화면에 걸치는 관계 칸(오름차순). far면 멀리 단계 선분, margin은 선 굵기 절반(월드) */
  visibleEdges(view: ViewRect, far: boolean, margin: number, out?: number[]): number[];
  /** 드래그 시작·끝. 붙잡은 동안 인덱스를 다시 만들지 않는다(design.md §5) */
  hold(on: boolean): void;
  /** 마지막 멀리 단계 프레임에서 관계선을 숨겼는가(보이는 선 수 > 상한). 마우스 아래 요소 찾기가 그 프레임과 맞춘다 */
  readonly farEdgesHidden: boolean;
  /**
   * 멀리 단계 프레임의 숨김 판정: 화면(선 굵기 절반 margin만큼 넓힘)과 겹치는 멀리 선분 수가 상한을 넘으면 true.
   * 결과 배열 없이 개수만 센다(상한을 넘는 순간 멈춤). 판정을 farEdgesHidden에 남긴다
   */
  updateFarEdges(view: ViewRect, margin: number): boolean;
  /** 멀리 단계가 아닌 프레임: 숨김 판정을 지운다 */
  clearFarEdges(): void;
}

export interface SpatialIndexOptions {
  /** 멀리 단계 관계선 수 상한. 기본 FAR_EDGE_CAP(5,000). 시험이 작은 값으로 바꾼다 */
  readonly farEdgeCap?: number;
}

// @MX:ANCHOR: [AUTO] 공간 인덱스 묶음 — 렌더러(화면 밖 생략), 마우스 아래 요소 찾기, 영역 선택, createErd, 시험이 같은 객체를 쓴다
// @MX:REASON: REQ-ENG-004 "하나의 테이블 인덱스"를 지키려면 이 묶음을 하나만 만들어 나눠 써야 한다
export function createSpatialIndex(
  data: RenderData,
  options: SpatialIndexOptions = {},
): SpatialIndex {
  const cap = options.farEdgeCap ?? FAR_EDGE_CAP;
  let farHidden = false;
  const tables = createDynamicIndex(tableIndexSource(data.tables));
  const edges = createEdgeIndexes(data.edges);
  /** 질의 후보 작업 배열(프레임마다 새로 만들지 않는다) */
  const tableScratch: number[] = [];
  const edgeScratch: number[] = [];
  return {
    data,
    tables,
    edges,
    visibleTables: (view, out) => visibleTables(tables, data.tables, view, out, tableScratch),
    visibleEdges: (view, far, margin, out) =>
      visibleEdges(edges, data.edges, view, far, margin, out, edgeScratch),
    hold(on) {
      tables.hold(on);
      edges.segments.hold(on);
      edges.lines.hold(on);
    },
    get farEdgesHidden() {
      return farHidden;
    },
    updateFarEdges(view, margin) {
      // 질의(visibleEdges)와 같은 넓힌 사각형, 같은 겹침(경계 포함) 기준으로 센다
      farHidden =
        edges.lines.count(
          view.minX - margin,
          view.minY - margin,
          view.maxX + margin,
          view.maxY + margin,
          cap,
        ) > cap;
      return farHidden;
    },
    clearFarEdges() {
      farHidden = false;
    },
  };
}
