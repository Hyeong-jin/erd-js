// 파이프라인 8: 미니맵 축소 그림 (design.md §3.1·§8.1 drawOverview, T-056, REQ-ENG-021).
// 호스트가 등록한 화면 사각형(캔버스 CSS px)의 scissor 영역에만, 보이는 테이블 전체를 그 영역에 맞춘 축소 그림을 그린다.
// 같은 WebGL 컨텍스트를 쓴다(미니맵 때문에 컨텍스트를 더 만들지 않음, SPEC-UI-001 REQ-UI-010).
// 그룹이 있으면 그룹 상자 파이프라인(group-box.ts)으로 그룹 바탕·테두리를 테이블 아래에 먼저 그린다(그리기 호출 1회 더).
// 그림은 테이블 상자 파이프라인(table-box.ts)을 미니맵 단계(u_band 3)로 쓴다: 머리 띠(머리색 = Table.color, 없으면 table.header)·
// 옅은 몸통·머리색 1 CSS px 테두리, 화면 3 CSS px보다 낮은 상자는 머리색 한 덩어리, 행이 화면 3 CSS px 이상이면 옅은 행 구분선.
// 선택 테두리·숨김 비트는 본 캔버스와 같다.
// 입력은 그리기 목록(보이는 칸만)이 아니라 렌더링 데이터의 원본 상자 필드 전체다 — 필드마다 버퍼 하나를 이 파이프라인이 따로 들고
// 더러운 구간만 올린다(드래그 중에는 움직인 테이블의 x·y만). 처음 등록할 때까지 버퍼·프로그램을 만들지 않아,
// 쓰지 않는 에디터의 업로드·그리기 호출·대리 지표는 그대로다. 그리기 호출은 프레임당 1회(그리기 호출 상한 12 안, REQ-ENG-001).
import type { ViewUniforms } from '../gl-program.js';
import type { RenderData } from '../render-data/index.js';
import type { ThemeTokens } from '../theme.js';
import { createFieldBuffer, flushFieldBuffers, type FieldBuffer } from '../upload.js';
import { createGroupBoxPipeline, type GroupBoxPipeline } from './group-box.js';
import { createTableBoxPipeline, type TableBoxPipeline } from './table-box.js';

/** 축소 그림 영역(캔버스 왼쪽 위 기준 CSS px). bounds = 맞출 월드 범위(SPEC-VIEW-001 REQ-VIEW-007, 없으면 내용 범위) */
export interface OverviewRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly bounds?: OverviewBounds | null;
}

/** 영역 안쪽 여백(CSS px): 가장자리 테이블이 영역 테두리에 붙지 않게 */
const OVERVIEW_PADDING = 4;

/** 드로잉 버퍼 픽셀 사각형(왼쪽 아래 원점, scissor·viewport 인자). 넓이가 없으면 null */
export interface DevicePixelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** CSS 영역 → 드로잉 버퍼 픽셀 사각형(캔버스 안으로 자름, 왼쪽 아래 원점) */
export function deviceRectOf(
  region: OverviewRegion,
  pixelRatio: number,
  bufferWidth: number,
  bufferHeight: number,
): DevicePixelRect | null {
  const values = [region.x, region.y, region.width, region.height];
  if (!values.every((v) => Number.isFinite(v))) return null;
  const left = Math.max(0, Math.round(region.x * pixelRatio));
  const top = Math.max(0, Math.round(region.y * pixelRatio));
  const right = Math.min(bufferWidth, Math.round((region.x + region.width) * pixelRatio));
  const bottom = Math.min(bufferHeight, Math.round((region.y + region.height) * pixelRatio));
  if (right <= left || bottom <= top) return null;
  return { x: left, y: bufferHeight - bottom, width: right - left, height: bottom - top };
}

/** 맞출 월드 범위(내용 범위 data.bounds()와 같은 모양) */
export interface OverviewBounds {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** 축소 그림의 화면 맞춤: 영역 왼쪽 위의 월드 좌표와 배율 */
export interface OverviewFit {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

// @MX:NOTE: [AUTO] 축소 그림 맞춤 규칙 한 곳 — 그리기(draw)와 공개 API drawOverview의 반환값(SPEC-UI-001 결정 D1)이 같은 함수를 쓴다.
// 다이어그램 범위 가운데를 영역 가운데에 두고, 영역에서 여백 4px을 뺀 크기에 들어가는 가장 큰 배율(MIN_ZOOM으로 자르지 않음)
/** 다이어그램 범위를 영역(CSS 크기)에 맞춘다. 범위가 없으면(테이블 없음) null */
export function overviewFit(
  bounds: OverviewBounds | null,
  cssWidth: number,
  cssHeight: number,
): OverviewFit | null {
  if (!bounds) return null;
  // 배율 범위(MIN_ZOOM)로 자르지 않는다: 1만 개 배치도 작은 영역에 다 들어가야 한다
  const zoom = Math.min(
    Math.max(1, cssWidth - 2 * OVERVIEW_PADDING) / Math.max(1e-9, bounds.w),
    Math.max(1, cssHeight - 2 * OVERVIEW_PADDING) / Math.max(1e-9, bounds.h),
  );
  return {
    x: bounds.x + bounds.w / 2 - cssWidth / 2 / zoom,
    y: bounds.y + bounds.h / 2 - cssHeight / 2 / zoom,
    zoom,
  };
}

export interface OverviewPipeline {
  /** 업로드 단계: 상자 필드의 바뀐 부분을 이 파이프라인 버퍼에 올린다(첫 그리기 호출 전) */
  upload(): void;
  /**
   * 그리기 단계: 영역을 지우고 축소 그림을 그린다. 끝나면 scissor를 끄고 viewport는 호출한 쪽이 다음 프레임에 다시 정한다.
   * device는 deviceRectOf 결과. 그릴 테이블이 없으면 바탕만 지운다.
   * bounds(SPEC-VIEW-001 §2.7)가 있으면 내용 범위 대신 그 범위를 영역에 맞춘다
   */
  draw(
    device: DevicePixelRect,
    pixelRatio: number,
    theme: ThemeTokens,
    bounds?: OverviewBounds | null,
    objects?: ((view: ViewUniforms) => void) | null,
  ): void;
}

// @MX:NOTE: [AUTO] 처음 등록할 때까지 버퍼·프로그램을 만들지 않는다 — drawOverview를 쓰지 않는 에디터의 업로드·그리기 호출·CI 대리 지표(AC-ENG-023)가 그대로다
/**
 * groupBuffers: 본 캔버스가 매 프레임 먼저 올리는 그룹 상자 필드 버퍼. 미니맵은 이 버퍼를 같이 쓴다 — 필드의 바뀐 구간 기록은 하나뿐이라
 * 버퍼를 따로 두면 먼저 올리는 쪽이 기록을 지워 다른 쪽에 바뀐 바탕색·위치가 올라가지 않는다(2026-11-21 미니맵 그룹이 회색으로 보이던 원인)
 */
export function createOverviewPipeline(
  gl: WebGL2RenderingContext,
  data: RenderData,
  groupBuffers: readonly FieldBuffer[],
): OverviewPipeline {
  let buffers: FieldBuffer[] | null = null;
  let boxes: TableBoxPipeline | null = null;
  const ensure = (): { buffers: FieldBuffer[]; boxes: TableBoxPipeline } => {
    if (!buffers || !boxes) {
      buffers = data.tables.fields.map((f) => createFieldBuffer(gl, f));
      boxes = createTableBoxPipeline(gl, buffers);
    }
    return { buffers, boxes };
  };
  // 그룹 상자(바탕 + 테두리, 2026-11-21): 그룹이 처음 생길 때까지 프로그램을 만들지 않는다(그룹 없는 미니맵은 그대로 1회).
  // 버퍼는 본 캔버스 것을 그대로 쓰므로 여기서 올리지 않는다
  let groupBoxes: GroupBoxPipeline | null = null;
  const ensureGroups = (): GroupBoxPipeline => {
    groupBoxes ??= createGroupBoxPipeline(gl, groupBuffers);
    return groupBoxes;
  };
  return {
    upload() {
      flushFieldBuffers(ensure().buffers);
    },
    draw(device, pixelRatio, theme, bounds, objects) {
      const { boxes: pipeline } = ensure();
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(device.x, device.y, device.width, device.height);
      gl.viewport(device.x, device.y, device.width, device.height);
      gl.clearColor(theme.canvasBg[0], theme.canvasBg[1], theme.canvasBg[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const cssWidth = device.width / pixelRatio;
      const cssHeight = device.height / pixelRatio;
      const fit = overviewFit(bounds ?? data.bounds(), cssWidth, cssHeight);
      // 캔버스 물건만 있는 문서도 그린다(내용 범위가 물건을 담는다, SPEC-CANVAS-001)
      if (fit && (data.tables.count > 0 || objects)) {
        const view: ViewUniforms = { ...fit, cssWidth, cssHeight };
        // 상자의 둥근 자리는 덮개를 불투명도로 낸다. 상자는 장치 픽셀 격자에 맞춘다(rx·ry, line-rule.ts DEVICE_BOX_GLSL)
        const boxView: ViewUniforms = { ...view, rx: pixelRatio, ry: pixelRatio };
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        // 그룹 상자를 테이블 아래에 먼저 그린다(본 캔버스와 같은 순서)
        if (data.groups.live > 0) ensureGroups().draw(boxView, 'near', data.groups.count, theme, 0);
        // 캔버스 물건 상자·선(SPEC-CANVAS-001 REQ-CAN-021): 글 없이 한 번(그리기 호출 +1). 두 층 모두 테이블 아래에 먼저 그려
        // 테이블 상자가 늘 다 보인다(2026-12-09 사용자 결정). 굵기는 미니맵 배율을 따르고 점선·그림자는 없다(canvas-object.ts u_overview)
        if (objects) objects(view);
        if (data.tables.count > 0) pipeline.draw(boxView, 'overview', data.tables.count, theme);
        gl.disable(gl.BLEND);
      }
      gl.disable(gl.SCISSOR_TEST);
    },
  };
}
