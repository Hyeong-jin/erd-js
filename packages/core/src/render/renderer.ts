// 본 렌더러 (SPEC-ENGINE-001 T-014·T-018·T-023·T-025·T-088·T-089, design.md §3.1~§3.4·§3.7, REQ-ENG-001·002·004·005·008).
// 프레임 순서:
//  0. 보이는 요소 계산 — LOD 단계를 한 번 정하고(lodPlan) 공간 인덱스로 보이는 테이블·관계를 고른다(화면 밖 생략).
//  1. 업로드 단계 — 글리프·기호를 다시 만들고, 아틀라스·순위 텍스처·그리기 목록의 바뀐 자리를 올린다(REQ-ENG-002).
//  2. 그리기 단계 — 선 층(그룹 상자·관계선·끝 기호 선, 깊이 끔) → 표 층(상자 LEQUAL·씀, 행·표 층 기호·글리프 LEQUAL·쓰지 않음,
//     그림자 단계 LESS·쓰지 않음) → 위 층(오버레이·미니맵, 깊이 끔). 테이블 사이 위아래는 깊이 버퍼와 쌓기 순위가 정한다(M9 D-24).
//     모든 파이프라인이 0단계에서 정한 같은 단계·같은 목록을 쓴다(단계가 섞인 프레임 없음).
// 렌더링 데이터(원본)는 CPU에만 두고, GPU에는 보이는 칸만 모은 그리기 목록(draw-list.ts)을 올린다.
import { lineRatios } from './context.js';
import { createDrawList } from './draw-list.js';
import { buildSymbolAtlas } from './edges/symbol-atlas.js';
import { layoutSymbols } from './edges/symbol-layout.js';
import type { ViewUniforms } from './gl-program.js';
import { createGlyphLayer, type GlyphSystem } from './glyph-atlas/instances.js';
import type { FrameRecord, GLRecorder } from './instrumentation.js';
import { lodBand, lodPlan } from './lod.js';
import { NOTATION, shadowExtent } from './notation.js';
import { createCanvasObjectPipeline } from './pipelines/canvas-object.js';
import { createCanvasScene, type CanvasScene } from './render-data/canvas-objects.js';
import { createEdgePipeline } from './pipelines/edge.js';
import { createGlyphPipeline } from './pipelines/glyph.js';
import { createMarkerPipeline } from './pipelines/marker.js';
import { createGroupBoxPipeline } from './pipelines/group-box.js';
import { createOverlayPipeline, type OverlayRect } from './pipelines/overlay.js';
import { createOverviewPipeline, deviceRectOf, type OverviewRegion } from './pipelines/overview.js';
import { createRowPipeline } from './pipelines/row.js';
import { createSymbolPipeline } from './pipelines/symbol.js';
import { createTableBoxPipeline } from './pipelines/table-box.js';
import {
  EDGE_STYLE_ACTIVE,
  EDGE_STYLE_OVER,
  NEAR_EDGE_FIELDS,
  SEGMENTS_PER_EDGE,
} from './render-data/edges.js';
import type { RenderData } from './render-data/index.js';
import { expandRect } from './spatial-index/culling.js';
import { createSpatialIndex, viewRectOf, type SpatialIndex } from './spatial-index/index.js';
import {
  MAX_DEPTH_BITS,
  MIN_DEPTH_BITS,
  depthStep,
  effectiveDepthBits,
  rankLimit,
} from './stacking.js';
import { tableTargetBox } from './line-targets.js';
import { createRankTexture } from './stacking-texture.js';
import type { ThemeName } from './theme.js';
import { createFieldBuffer, flushFieldBuffers, type FieldBuffer } from './upload.js';
import type { Viewport } from '../model/types.js';

// @MX:NOTE: [AUTO] 그리기 호출 상한 16 (REQ-ENG-001 → SPEC-CANVAS-001 REQ-CAN-011, design.md §6.3, D8). 물건 없는 최악 12:
// 선 층 3회(그룹 상자·관계선·끝 기호 선) + 표 층 5회(그림자 포함) + 위 층 2회(강조선·보조선) + 미니맵 2회. 캔버스 물건이 더하는 것:
// 뒤 층 물건 1 + 뒤 층 글 1 + 앞 층 물건 1(앞 층 글은 표 층 글리프 호출에 합침) + 미니맵 물건 상자 1(M5) = 16. 여유 0.
// 강조선(SPEC-REL-001 REQ-REL-014)은 가까이·중간 단계에서 보이는 선택·호버 관계가 있을 때만 부른다(선택이 없는 장면의 호출 수는 그대로).
// 물건 호출은 그 층에 그릴 것이 있을 때만 부른다(물건 없는 문서의 호출 수는 그대로).
// 층 나누기와 깊이는 호출 수를 바꾸지 않는다(테이블 사이를 깊이 버퍼로 가름, D-24. 앞 층은 깊이 0).
// 글리프 페이지 상한을 4보다 키우려면 텍스처 배열로 묶어 글리프 호출을 1회로 만든다.
export const MAX_DRAW_CALLS = 16;

/** 테이블 위에 덧그리는 강조선(선택·호버한 관계, 고른 테이블에 연결된 관계)의 불투명도 */
const EMPHASIS_OVER_ALPHA = 0.6;

/**
 * 그리기 순서(design.md §3.1의 1~8). 계측 기록의 파이프라인 이름이기도 하다.
 * 7 overlay(보조선·영역 선택 사각형, 유니폼 배열)는 M2 T-037·T-038(선택 테두리는 상자 파이프라인의 선택 비트),
 * 8 overview(미니맵 축소 그림)는 M6 T-056이 채운다.
 */
export const PIPELINE_ORDER = [
  'canvas-object',
  'group-box',
  'edge',
  'marker',
  'table-box',
  'row',
  'symbol',
  'glyph',
  'overlay',
  'overview',
] as const;

export type PipelineName = (typeof PIPELINE_ORDER)[number];

/**
 * 계보 조명 그리기 순서(design.md §3.4 "계보 조명과 줄기"): 강조 관계 칸을 흐린 관계 칸 뒤로 옮겨(안정 정렬) 나중에 그린다.
 * 그래서 함께 쓰는 줄기 부분은 강조색으로 보인다. 강조 관계가 없으면 순서를 바꾸지 않는다. slots를 고쳐 돌려준다
 */
export function orderForLineage(data: RenderData, slots: number[]): number[] {
  const style = data.edges.farStyle.array;
  let active = 0;
  for (const s of slots) if (((style[s] as number) & EDGE_STYLE_ACTIVE) !== 0) active++;
  if (active === 0 || active === slots.length) return slots;
  const dim: number[] = [];
  const lit: number[] = [];
  for (const s of slots) (((style[s] as number) & EDGE_STYLE_ACTIVE) !== 0 ? lit : dim).push(s);
  slots.length = 0;
  slots.push(...dim, ...lit);
  return slots;
}

export interface FrameInput {
  readonly viewport: Viewport;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly pixelRatio: number;
}

export interface RendererOptions {
  readonly data: RenderData;
  /** 글리프 생성 묶음(SDF 아틀라스, 예산 안 생성기, 글꼴 흐름, M4) */
  readonly glyphs: GlyphSystem;
  /** 개발·시험 빌드에서만 넘긴다 */
  readonly recorder?: GLRecorder | undefined;
  /** 화면 밖 생략·마우스 아래 요소 찾기·영역 선택이 함께 쓰는 공간 인덱스. 없으면 렌더러가 만든다 */
  readonly index?: SpatialIndex | undefined;
  /** 파이프라인 7(선택·보조선·영역 선택 사각형)에 그릴 사각형(월드). 프레임마다 그 배율로 부른다(M2 T-037·T-038) */
  readonly overlay?: ((zoom: number) => readonly OverlayRect[]) | undefined;
  /** 파이프라인 8(미니맵 축소 그림)의 영역(캔버스 CSS px). null이면 그리지 않는다(M6b T-056 drawOverview) */
  readonly overview?: (() => OverviewRegion | null) | undefined;
  /**
   * 개발·시험 빌드 전용 시험 변경(M8a T-066, AC-ENG-023): 켜면 프레임마다 모든 필드 버퍼를 전체 올린다.
   * CI 대리 지표 회귀 감시가 "매 프레임 전체 업로드" 회귀를 잡는지 확인하는 데만 쓴다. createErd는 개발 빌드에서만 넘긴다
   */
  readonly fullUpload?: boolean | undefined;
  /** 저사양 옵션(REQ-ENG-009): 끝 기호 선의 가장자리 안티에일리어싱을 끈다(design.md §3.1) */
  readonly lowEnd?: boolean | undefined;
  /** 지금 테마 이름(그림자 불투명도를 밝은·어두운 테마별로 고른다, design.md §3.5). 없으면 밝은 테마 */
  readonly themeName?: (() => ThemeName) | undefined;
  /** 캔버스 물건 장면(SPEC-CANVAS-001). 상호작용이 같은 장면으로 누르기를 판정하도록 밖에서 넘긴다. 없으면 새로 만든다 */
  readonly canvas?: CanvasScene | undefined;
}

export interface Renderer {
  /** 한 프레임을 그린다. 계측 중이면 그 프레임 기록을 돌려준다 */
  frame(input: FrameInput): FrameRecord | undefined;
  /** 마지막 프레임 끝의 글리프 대기: 아직 못 만든 글자가 있거나 화면 멈춤 확인이 필요하면 true(glyphPending) */
  readonly glyphPending: boolean;
}

// @MX:ANCHOR: [AUTO] 본 렌더러 프레임 함수 — 모든 그리기가 지난다(createErd 그리기 일정, 단위 시험, 브라우저 시험, 측정 키트)
// @MX:REASON: 업로드 단계 → 그리기 단계 순서를 지켜야 REQ-ENG-002가 성립하고, 파이프라인 구성이 그리기 호출 상한(REQ-ENG-001)을 정한다
/** 관계선·끝 기호 획 굵기 상한(CSS px) */
export const EDGE_WIDTH_MAX = 3;

/** 배율에서 관계선·끝 기호 획 굵기(CSS px): 표기 토큰 × 배율, 표기 토큰 ~ EDGE_WIDTH_MAX */
export function edgeWidthAt(zoom: number): number {
  return Math.min(Math.max(NOTATION.lineWidth * zoom, NOTATION.lineWidth), EDGE_WIDTH_MAX);
}

export function createRenderer(gl: WebGL2RenderingContext, options: RendererOptions): Renderer {
  const { data, glyphs: glyphSystem, recorder } = options;
  const { atlas } = glyphSystem;
  const index = options.index ?? createSpatialIndex(data);
  const symbolAtlas = buildSymbolAtlas();
  const bufferOf = createFieldBuffer.bind(null, gl);
  // 보이는 칸만 모은 그리기 목록(draw-list.ts). GPU 버퍼는 원본 렌더링 데이터가 아니라 이 목록을 올린다
  const tableList = createDrawList(data.tables.fields);
  const rowList = createDrawList(data.rows.fields);
  const edgeList = createDrawList(data.edges.fields.slice(0, NEAR_EDGE_FIELDS));
  const farEdgeList = createDrawList(data.edges.fields.slice(NEAR_EDGE_FIELDS));
  // 선택된 관계의 선분만 모은 목록(굵게 한 번 더 그림). 선택이 없으면 비어 있어 올릴 것이 없다
  const selectedEdgeList = createDrawList(data.edges.fields.slice(0, NEAR_EDGE_FIELDS));
  const groupBuffers = data.groups.fields.map(bufferOf);
  const tableBuffers = tableList.fields.map(bufferOf);
  const rowBuffers = rowList.fields.map(bufferOf);
  const edgeBuffers = edgeList.fields.map(bufferOf);
  const farEdgeBuffers = farEdgeList.fields.map(bufferOf);
  const selectedEdgeBuffers = selectedEdgeList.fields.map(bufferOf);
  const symbolBuffer = bufferOf(data.symbols.field);
  const markerBuffer = bufferOf(data.markers.field);
  const glyphBuffer = bufferOf(data.glyphs.field);
  // 캔버스 물건(SPEC-CANVAS-001): 지금 탭의 물건 장면과, 뒤 층 물건 글을 담는 글리프 층의 따로 버퍼
  const canvas = options.canvas ?? createCanvasScene();
  // 선 끝 대상 테이블의 그린 외곽(M6): 렌더 데이터 판이 key다(테이블을 끌면 판이 오르고 붙은 선이 따라간다)
  const lineTables = {
    get key() {
      return data.version;
    },
    boxOf: (id: string) => tableTargetBox(data, id),
  };
  const glyphLayer = createGlyphLayer(data, glyphSystem, recorder, canvas);
  const backGlyphBuffer = bufferOf(glyphLayer.backGlyphs.field);
  const uploads: readonly (readonly [string, readonly FieldBuffer[]])[] = [
    ['group-box', groupBuffers],
    ['table-box', tableBuffers],
    ['row', rowBuffers],
    ['edge', [...edgeBuffers, ...farEdgeBuffers, ...selectedEdgeBuffers]],
    ['marker', [markerBuffer]],
    ['symbol', [symbolBuffer]],
    ['glyph', [glyphBuffer, backGlyphBuffer]],
  ];

  const groupBoxes = createGroupBoxPipeline(gl, groupBuffers);
  const tableBoxes = createTableBoxPipeline(gl, tableBuffers);
  const rows = createRowPipeline(gl, rowBuffers);
  const edges = createEdgePipeline(gl, edgeBuffers, farEdgeBuffers, selectedEdgeBuffers);
  const markers = createMarkerPipeline(gl, markerBuffer, options.lowEnd);
  const symbols = createSymbolPipeline(gl, symbolAtlas, symbolBuffer);
  const glyphs = createGlyphPipeline(
    gl,
    atlas.pageSize,
    glyphSystem.rasterizer.radius,
    glyphBuffer,
    backGlyphBuffer,
  );
  // 물건 파이프라인은 물건이 처음 보일 때 만든다(물건 없는 문서는 셰이더를 만들지 않는다)
  let canvasObjects: ReturnType<typeof createCanvasObjectPipeline> | null = null;
  const overlay = createOverlayPipeline(gl);
  const overview = createOverviewPipeline(gl, data, groupBuffers);
  // 깊이 버퍼 비트 수는 초기화 때 한 번 읽는다(동기 조회, design.md §3.1·§3.7). 읽은 값과 쓴 B_eff를 계측 기록에 남긴다.
  // 16 미만이면 createErd가 미지원 안내 경로로 보내 렌더러를 만들지 않는다. 숫자가 아니면(가짜 컨텍스트) 24로 본다
  const readBits = gl.getParameter(gl.DEPTH_BITS) as unknown;
  const depthBitsRead = typeof readBits === 'number' ? readBits : MAX_DEPTH_BITS;
  const depthBits = effectiveDepthBits(depthBitsRead) ?? MIN_DEPTH_BITS;
  recorder?.recordDepthBits(depthBitsRead, depthBits);
  data.stacking.setLimit(rankLimit(depthBits));
  // 순위 텍스처는 렌더러와 함께 만든다(컨텍스트 복원 때 CPU 순위에서 전체를 다시 올림, AC-ENG-011)
  const rankTexture = createRankTexture(gl, { recorder });
  data.stacking.markAll();
  const step = depthStep(depthBits);
  let glyphPending = false;

  let visible: number[] = [];
  const scratchIndices: number[] = [];
  let edgeSlots: number[] = [];
  /** 앞 프레임의 "모두 화면 안" 열쇠(데이터 버전, 관계선은 멀리 단계 비트 포함). 모두 화면 안이 아니면 -1 */
  let lastTablesKey = -1;
  let lastEdgesKey = -1;

  return {
    get glyphPending() {
      return glyphPending;
    },
    frame(input) {
      recorder?.beginFrame();
      const { viewport, cssWidth, cssHeight, pixelRatio } = input;
      // 0. 단계는 프레임마다 한 번만 정한다. 아래 모든 파이프라인이 이 plan을 쓴다(단계가 섞인 프레임 없음, AC-ENG-005)
      const plan = lodPlan(lodBand(viewport.zoom));
      const { band } = plan;
      recorder?.recordLod(band);
      const far = plan.edges === 'centers';
      // 선 굵기: 표기 토큰 1px(design.md §3.4 "선 모양", AC-ENG-008 (5))을 월드 굵기로 보고 확대하면 함께 굵어진다.
      // 화면 1px 아래로는 내려가지 않고 EDGE_WIDTH_MAX에서 멈춘다(2026-11-21 사용자 결정: 확대하면 선이 너무 가늘어 보임)
      const edgeWidth = edgeWidthAt(viewport.zoom);

      // 0. 보이는 요소 계산: 공간 인덱스 질의(design.md §5).
      // 화면이 모든 항목을 담고(경계에 닿지 않음) 데이터가 앞 계산 때와 같으면 보이는 목록은 "살아 있는 항목 전부"로 그대로다.
      // 그때는 질의와 그리기 목록 맞추기를 건너뛴다(전체 보기 패닝, progress.md M4 성능 조사)
      // @MX:WARN: [AUTO] 건너뛰기는 "테이블·관계선 원본 필드를 바꾸는 모든 경로가 data.version을 올린다"는 전제에 기댄다
      // @MX:REASON: 버전을 올리지 않고 필드를 바꾸는 경로가 생기면 그리기 목록이 옛 값으로 남는다(AC-ENG-004·007). 행은 압축이 버전 없이 일어날 수 있어 건너뛰지 않는다
      const view = viewRectOf(viewport, cssWidth, cssHeight);
      // 그림자(T-081, design.md §3.3.3): 보기 설정이 켜져 있으면 중간·가까이 단계에서 상자 파이프라인을 그림자 단계로 한 번 더 그린다.
      // 화면 가장자리 바로 밖 테이블의 그림자도 그리도록 테이블 질의 사각형을 그림자 크기만큼 넓힌다(멀리 단계는 그리지 않음)
      const shadow = data.view.tableShadow && band !== 'far';
      const tableView = shadow ? expandRect(view, shadowExtent()) : view;
      const tablesKey = index.tables.within(
        tableView.minX,
        tableView.minY,
        tableView.maxX,
        tableView.maxY,
      )
        ? data.version
        : -1;
      if (tablesKey < 0 || tablesKey !== lastTablesKey) {
        visible.length = 0;
        visible = index.visibleTables(tableView, visible);
        tableList.sync(visible, visible.length);
      }
      lastTablesKey = tablesKey;
      let rowCounts: number[] | undefined;
      if (plan.rows !== 'none') {
        scratchIndices.length = 0;
        rowCounts = recorder ? [] : undefined;
        for (const i of visible) {
          const r = data.rows.rangeOf(i);
          const n = r?.length ?? 0;
          rowCounts?.push(n);
          for (let k = 0; k < n; k++) scratchIndices.push((r?.start ?? 0) + k);
        }
        rowList.sync(scratchIndices, scratchIndices.length);
      }
      const edgeIndex = far ? index.edges.lines : index.edges.segments;
      // 멀리 단계에서 보이는 선 수가 상한을 넘으면 이 프레임에는 관계선을 그리지 않는다(design.md §3.3, 사용자 결정 2026-11-09).
      // 판정은 개수 세기만 하고(상한을 넘는 순간 멈춤) 보이는 관계선 질의는 하지 않는다. 그리기 호출은 인스턴스 0으로 그대로 낸다(AC-ENG-001)
      const edgeMargin = edgeWidth / 2 / viewport.zoom;
      const edgesHidden = far ? index.updateFarEdges(view, edgeMargin) : false;
      if (!far) index.clearFarEdges();
      const edgesKey =
        !edgesHidden && edgeIndex.within(view.minX, view.minY, view.maxX, view.maxY)
          ? data.version * 2 + (far ? 1 : 0)
          : -1;
      if (edgesHidden) {
        edgeSlots.length = 0;
        farEdgeList.sync(edgeSlots, 0);
      } else if (edgesKey < 0 || edgesKey !== lastEdgesKey) {
        edgeSlots.length = 0;
        edgeSlots = orderForLineage(data, index.visibleEdges(view, far, edgeMargin, edgeSlots));
        if (far) {
          farEdgeList.sync(edgeSlots, edgeSlots.length);
        } else {
          scratchIndices.length = 0;
          for (const s of edgeSlots) {
            for (let k = 0; k < SEGMENTS_PER_EDGE; k++)
              scratchIndices.push(s * SEGMENTS_PER_EDGE + k);
          }
          edgeList.sync(scratchIndices, scratchIndices.length);
        }
        // 강조선 목록: 보이는 관계 가운데 선택·호버·계보 강조·고른 테이블에 붙음 비트가 있는 칸(가까이·중간 단계만)
        scratchIndices.length = 0;
        if (!far) {
          const style = data.edges.farStyle.array;
          for (const s of edgeSlots) {
            if (((style[s] as number) & EDGE_STYLE_OVER) === 0) continue;
            for (let k = 0; k < SEGMENTS_PER_EDGE; k++)
              scratchIndices.push(s * SEGMENTS_PER_EDGE + k);
          }
        }
        selectedEdgeList.sync(scratchIndices, scratchIndices.length);
      }
      lastEdgesKey = edgesKey;
      if (recorder) {
        recorder.recordDrawn(
          visible.map((i) => data.tables.idAt(i) as string),
          rowCounts ?? visible.map(() => 0),
        );
      }

      // 1. 업로드 단계: 이 프레임의 모든 업로드를 첫 그리기 호출 전에 끝낸다 (REQ-ENG-002)
      // 멀리 단계도 테이블 이름을 그리므로(2026-11-20) 화면 상태 전체를 열쇠로 쓴다: 옮기거나 배율을 바꾸면 멈춘 프레임에 다시 만든다
      const viewKey = `${viewport.x},${viewport.y},${viewport.zoom},${cssWidth},${cssHeight}`;
      // 선 규칙 축별 비율(SPEC-VIEW-001 design.md §5.1): 셰이더 유니폼과 끝 기호 배치가 같은 값을 쓴다
      const { rx, ry } = lineRatios(cssWidth, cssHeight, pixelRatio);
      // 캔버스 물건 장면: 물건 배열·지금 탭·테마가 바뀌었으면 다시 만든다(글리프 층이 같은 장면으로 글을 놓는다)
      canvas.update(data.schema, data.view.subjectAreaId, data.theme, lineTables);
      glyphPending = glyphLayer.update({ plan, zoom: viewport.zoom, viewKey, view, visible });
      recorder?.recordGlyphPending(glyphPending);
      if (!far) {
        const notation = data.view.notation;
        layoutSymbols(
          data,
          symbolAtlas,
          plan,
          notation,
          edgeSlots,
          visible,
          `${band}|${viewKey},${pixelRatio}|${data.version}|${notation}`,
          { x: viewport.x, y: viewport.y, zoom: viewport.zoom, rx, ry, edge: edgeWidth },
        );
      }
      recorder?.setPipeline('glyph');
      glyphs.uploadAtlas(atlas);
      if (!far) {
        recorder?.setPipeline('symbol');
        symbols.uploadAtlas();
      }
      rankTexture.upload(data.stacking, data.tables.count);
      for (const [name, buffers] of uploads) {
        recorder?.setPipeline(name);
        if (options.fullUpload) for (const b of buffers) b.field.markReallocated();
        flushFieldBuffers(buffers);
      }
      const bufferWidth = Math.max(1, Math.round(cssWidth * pixelRatio));
      const bufferHeight = Math.max(1, Math.round(cssHeight * pixelRatio));
      const region = options.overview?.() ?? null;
      const overviewRect =
        region === null ? null : deviceRectOf(region, pixelRatio, bufferWidth, bufferHeight);
      if (canvas.backCount + canvas.frontCount > 0 || canvasObjects) {
        recorder?.setPipeline('canvas-object');
        canvasObjects ??= createCanvasObjectPipeline(gl);
        canvasObjects.upload(canvas, overviewRect !== null);
      }
      if (overviewRect) {
        recorder?.setPipeline('overview');
        overview.upload();
      }

      // 2. 그리기 단계 (design.md §3.1 순서: 선 층 → 표 층 → 위 층)
      const viewUniforms: ViewUniforms = {
        x: viewport.x,
        y: viewport.y,
        zoom: viewport.zoom,
        cssWidth,
        cssHeight,
        depthStep: step,
        rx,
        ry,
      };
      gl.viewport(0, 0, bufferWidth, bufferHeight);
      // 색은 지금 테마(design.md §3.5). 테마를 바꾸면 유니폼 값만 달라진다(아틀라스는 그대로)
      const theme = data.theme;
      gl.clearColor(theme.canvasBg[0], theme.canvasBg[1], theme.canvasBg[2], 1);
      // 깊이 쓰기를 켠 채 색과 깊이를 함께 지운다(깊이 1.0)
      gl.depthMask(true);
      gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      // 선 층: 깊이 시험·쓰기 끔, 표 층보다 먼저(어느 테이블이든 선 층 위를 덮는다)
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      // 선 층 첫머리: 캔버스 뒤 층 물건 → 그 글(SPEC-CANVAS-001 design.md §6.2). 그룹 상자·관계선·테이블이 그 위를 덮는다.
      // 물건은 그리는 차례대로 깊이를 쓰고(ALWAYS), 글은 제 물건 바로 위 깊이로 시험한다(LEQUAL, 쓰지 않음): 뒤에 그린 칠한 물건이
      // 앞 물건 글을 픽셀 단위로 가린다. 다 그린 뒤 깊이를 지워 표 층(테이블 순위 깊이)과 섞이지 않게 한다. 물건이 없으면 상태를 건드리지 않는다
      const backGlyphs = glyphLayer.backGlyphs.count;
      const backText = backGlyphs > 0 && plan.text !== 'none';
      if ((canvasObjects && canvas.backCount > 0) || backText) {
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        if (canvasObjects && canvas.backCount > 0) {
          gl.depthFunc(gl.ALWAYS);
          recorder?.setPipeline('canvas-object');
          canvasObjects.draw(viewUniforms, false, canvas.backCount);
        }
        if (backText) {
          gl.depthFunc(gl.LEQUAL);
          gl.depthMask(false);
          recorder?.setPipeline('glyph');
          glyphs.drawBack(viewUniforms, backGlyphs);
          gl.depthMask(true);
        }
        gl.disable(gl.BLEND);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.disable(gl.DEPTH_TEST);
      }
      // 접힌 그룹 상자는 축소하면 제목 크기에서 멈춰 선 끝을 덮는다: 상자를 한 번에 그리되 접힌 상자만 더 가까운 깊이를 써서 뒤이어
      // 그리는 관계선을 가린다(그리기 호출 수는 그대로). 선을 다 그린 뒤 깊이를 지운다.
      // 접힌 그룹이 없으면 선 층은 깊이를 쓰지 않는다
      let folded = false;
      for (let g = 0; g < data.groups.count; g++) folded ||= data.isFolded(g);
      if (data.groups.live > 0) {
        if (folded) {
          gl.enable(gl.DEPTH_TEST);
          gl.depthFunc(gl.LEQUAL);
        }
        recorder?.setPipeline('group-box');
        groupBoxes.draw(viewUniforms, band, data.groups.count, theme, data.titleScale);
        if (folded) gl.depthMask(false);
      }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      recorder?.setPipeline('edge');
      recorder?.recordStrokeWidth('edge', edgeWidth);
      if (far) {
        edges.drawFar(viewUniforms, farEdgeList.count, { width: edgeWidth, alpha: 0.35 }, theme);
      } else {
        edges.drawNear(viewUniforms, edgeList.count, { width: edgeWidth, alpha: 1 }, theme);
        // 끝 기호 선: 관계선 바로 다음(선 층, 깊이 끔). 획 굵기는 관계선과 같은 값(D-25)
        recorder?.setPipeline('marker');
        recorder?.recordStrokeWidth('marker', edgeWidth);
        markers.draw(viewUniforms, data.markers.count, edgeWidth, theme);
      }
      if (folded) {
        gl.depthMask(true);
        gl.clear(gl.DEPTH_BUFFER_BIT);
      }
      // 표 층: 정점 셰이더가 순위 텍스처에서 테이블 깊이를 읽는다. 상자만 깊이를 쓴다(LEQUAL)
      rankTexture.bind();
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      // 표 층 첫머리: 캔버스 앞 층 물건(초점 물건은 맨 끝)을 물건마다 깊이 m × s(모든 테이블보다 가까움, 뒤에 그릴수록 가까움)로 쓴다.
      // 테이블 상자·행·기호·글리프(LEQUAL)와 그림자(LESS)가 그 아래에서 진다. 앞 층 물건 글은 제 물건 바로 위 깊이로 글리프 호출에
      // 들어가, 뒤에 그린 칠한 물건 아래에서는 픽셀 단위로 가려진다(design.md §6.2, canvasDepths)
      if (canvasObjects && canvas.frontCount > 0) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        recorder?.setPipeline('canvas-object');
        canvasObjects.draw(viewUniforms, true, canvas.frontCount);
        gl.disable(gl.BLEND);
      }
      recorder?.setPipeline('table-box');
      tableBoxes.draw(viewUniforms, band, tableList.count, theme);
      gl.depthMask(false);
      if (plan.rows !== 'none' && band !== 'far') {
        recorder?.setPipeline('row');
        rows.draw(viewUniforms, band, rowList.count, theme);
      }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      if (!far) {
        recorder?.setPipeline('symbol');
        symbols.draw(viewUniforms, data.symbols.count);
      }
      if (plan.text !== 'none' && data.glyphs.count > 0) {
        recorder?.setPipeline('glyph');
        glyphs.draw(viewUniforms, data.glyphs.count);
      }
      if (shadow) {
        // 그림자 단계: 표 층 맨 끝, 그 테이블의 깊이로 LESS(자기 상자·위 테이블 위에는 그려지지 않음), 쓰지 않음, 반투명 혼합
        // (design.md §3.3.3 "층과 그림자"). 아래 테이블의 글자·아이콘 뒤에 그려 그 위에도 얹힌다
        const opacity = NOTATION.shadow.opacity[options.themeName?.() ?? 'light'];
        gl.depthFunc(gl.LESS);
        recorder?.setPipeline('table-box');
        tableBoxes.drawShadow(viewUniforms, band, tableList.count, theme, opacity);
      }
      // 위 층: 깊이 시험 끔
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(true);
      // 강조선: 선택·호버한 관계와 고른 테이블에 연결된 관계를 표 위에 한 번 더(SPEC-REL-001 design.md §10.1, 2026-12-22 사용자 결정으로 선 층에서 옮김).
      // 테이블 밑에 깔린 구간도 따라갈 수 있게 하되 글자가 비치도록 반투명으로 그린다. 테이블 밖에서는 선 층의 같은 색 선 위라 모양이 같다.
      // 선택된 관계의 굵기 두 배는 셰이더가 정수 장치 굵기에 건다(선택 비트 8 → 2 × base, SPEC-VIEW-001 design.md §5.3)
      if (!far && selectedEdgeList.count > 0) {
        recorder?.setPipeline('edge');
        recorder?.recordStrokeWidth('edge-selected', edgeWidth * 2);
        edges.drawSelected(
          viewUniforms,
          selectedEdgeList.count,
          { width: edgeWidth, alpha: EMPHASIS_OVER_ALPHA },
          theme,
        );
      }
      const overlayRects = options.overlay?.(viewport.zoom) ?? [];
      if (overlayRects.length > 0) {
        recorder?.setPipeline('overlay');
        overlay.draw(viewUniforms, overlayRects);
      }
      if (overviewRect) {
        recorder?.setPipeline('overview');
        // 미니맵 물건 상자(SPEC-CANVAS-001 REQ-CAN-021): 물건이 있을 때만 그리기 호출 하나 더
        const objects = canvasObjects;
        const drawObjects =
          objects && canvas.backCount + canvas.frontCount > 0
            ? (view: ViewUniforms): void => objects.drawOverview(view)
            : null;
        overview.draw(overviewRect, pixelRatio, theme, region?.bounds, drawObjects);
      }
      recorder?.setPipeline(null);
      return recorder?.endFrame();
    },
  };
}
