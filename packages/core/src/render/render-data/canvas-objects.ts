// 캔버스 물건 렌더링 데이터 (SPEC-CANVAS-001 design.md §5·§6·§7.3, REQ-CAN-007~010·012).
// 모델의 canvasObjects에서 지금 탭에 보이는 물건만 골라 두 층(뒤·앞)의 상자 인스턴스와 글 항목으로 옮긴다.
// 기본값은 모델에 두지 않고 여기서 채운다: 층(도형 뒤, 그 밖 앞), 글 크기 14, 메모 바탕 yellow, 도형 테두리 1, 메모 테두리 없음.
// 다시 만드는 때: 물건 배열·지금 탭·테마가 바뀐 때(물건 수가 적어 통째로 다시 만든다). 모듈 최상위에는 상수와 함수 정의만 둔다(REQ-ENG-024).
import {
  canvasAlignOf,
  canvasArrowOf,
  canvasLayerOf,
  CANVAS_COLOR_NONE,
  CANVAS_DEFAULT_FONT_SIZE,
  isLineObject,
} from '../../model/canvas-objects.js';
import type {
  CanvasBoxObject,
  CanvasLayer,
  CanvasLineEnd,
  CanvasLineObject,
  CanvasObject,
  Schema,
} from '../../model/types.js';
import {
  linePath,
  pathBounds,
  type LinePath,
  type Point,
  type Segment,
  type TargetBox,
} from '../canvas-geometry.js';
import { TITLE_DARK, TITLE_LIGHT, parseHexColor, type Rgb } from '../colors.js';
import { paletteNumber, paletteOf } from '../palette.js';
import { contrastRatio, type ThemeTokens } from '../theme.js';

/**
 * 상자 인스턴스 값 수: 사각형 x, y, w, h(월드) | 채움 r, g, b, a | 테두리 r, g, b, 굵기(CSS px, 0 = 없음) | 모양 번호, 상태 비트, 그림자, 깊이.
 * 모양 번호는 SHAPE_CODE, 상태 비트 1 = 점선(M3가 선택 2·포커스 4를 더한다). 깊이 = canvasDepths의 바탕 깊이 칸 수
 */
export const CANVAS_STRIDE = 16;
/** 모양 번호(셰이더 v_kind). 메모는 사각형 */
export const SHAPE_CODE = { rect: 0, rounded: 1, ellipse: 2, diamond: 3, cylinder: 4 } as const;
/** 메모 모양 번호: 오른쪽 아래 접힌 귀퉁이 + 부드러운 그림자(붙임 쪽지 모양, 2026-12-09 사용자 요청) */
export const NOTE_CODE = 5;
/**
 * 선 토막·화살촉 번호(M6). 토막: 사각형 칸 = 시작 x, y, 끝 x, y, 채움 칸 앞 둘 = 길 양 끝을 줄일 길이(CSS px, 화살촉 자리),
 * 채움 칸 뒤 둘 = 길 처음 → 토막 처음, 토막 끝 → 길 끝 길이(월드, K30. 직선은 0).
 * 화살촉: 사각형 칸 = 끝 x, y, 방향(꼬리 → 끝, 단위). 테두리 칸 = 선 색·굵기
 */
export const SEGMENT_CODE = 6;
export const ARROW_CODE = 7;
/** 화살촉 길이(CSS px) = 8 + 2 × 굵기. 셰이더와 같은 식. 토막은 화살촉 쪽 끝을 이 길이의 0.8만큼 줄인다 */
export const arrowLength = (width: number): number => 8 + 2 * width;
/** 선 기본 굵기(CSS px) */
export const LINE_DEFAULT_WIDTH = 1;
/** 메모 접힌 귀퉁이 크기(월드 px) = min(16, 0.15 × 짧은 변). 셰이더와 같은 식 */
export const noteFold = (w: number, h: number): number => Math.min(16, 0.15 * Math.min(w, h));
export const CANVAS_DASHED = 1;
/** 선 토막 상태 비트(K30): 처음·끝이 앞·뒤 토막과 이어진 꺾임(셰이더가 그 끝을 둥글게 이어 틈을 메운다) */
export const LINE_JOIN_START = 2;
export const LINE_JOIN_END = 4;
/** 메모·글자 글 안쪽 여백(월드 px, design.md §5.2) */
export const NOTE_PADDING = 8;
export const SHAPE_PADDING = 4;
export const TEXT_PADDING = 4;
/** 줄 높이 = 글 크기 × 1.3 */
export const CANVAS_LINE_HEIGHT = 1.3;
/** 원통 뚜껑 높이 = min(0.15 h, 16) */
export const cylinderLid = (h: number): number => Math.min(0.15 * h, 16);
/** 둥근 사각형 모서리 반지름 = min(8, 짧은 변의 절반). 셰이더와 같은 식 */
export const roundedRadius = (w: number, h: number): number => Math.min(8, 0.5 * Math.min(w, h));

/** 글 하나를 놓을 칸(월드). h가 Infinity면 글에 맞춤(text 종류) */
export interface CanvasTextItem {
  readonly id: string;
  readonly layer: CanvasLayer;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** 세로 자리: 위 맞춤이면 false, 가운데 맞춤이면 true */
  readonly middle: boolean;
  readonly align: 'left' | 'center' | 'right';
  readonly size: number;
  /** 굵게 1, 기울임 2(글리프 플래그와 같은 값) */
  readonly flags: number;
  readonly color: Rgb;
  /** 글 깊이 칸 수(canvasDepths의 text). layer는 그리는 층(올린 물건은 front) */
  readonly depth: number;
}

/** 깊이를 매길 물건 하나(층 = 모델 층, opaque = 바탕을 칠하는가) */
export interface CanvasOrderItem {
  readonly id: string;
  readonly layer: CanvasLayer;
  readonly opaque: boolean;
}

/** 물건 하나의 그리는 층과 깊이. 깊이 칸 수 m의 깊이는 m × 깊이 한 칸(gl-program.ts tableDepth, 칸 번호 −(2 + m)) */
export interface CanvasDepth {
  /** 그리는 층(올린 물건은 front) */
  readonly pass: CanvasLayer;
  /** 바탕·테두리 깊이 칸 수. 층 안 n개 가운데 k번째(0부터)면 2(n − k): 뒤에 그릴수록 가깝다 */
  readonly fill: number;
  /** 글 깊이 칸 수 = fill − 1(제 바탕 바로 위, 다음 물건 바탕보다 멀다) */
  readonly text: number;
  /** 바탕을 칠하는가. 칠하지 않은 안쪽은 깊이를 쓰지 않아 아무것도 가리지 않는다 */
  readonly opaque: boolean;
}

// @MX:NOTE: [AUTO] 캔버스 물건 깊이(2026-12-09 사용자 요청): 층마다 그리는 차례로 깊이를 매겨 뒤 물건 바탕이 앞 물건 글을 픽셀 단위로 가린다.
// 초점 물건(raisedId)은 모델 차례·층을 바꾸지 않고 그릴 때만 앞 층 맨 뒤로 올린다. 깊이 칸 수는 테이블 순위 깊이(1 − (r + 1) s)보다
// 훨씬 작아 앞 층은 모든 테이블 위다. 뒤 층은 렌더러가 그 층을 그린 뒤 깊이를 지워 테이블과 섞이지 않는다
/** 지금 탭 물건(배열 차례)의 그리는 층과 깊이 */
export function canvasDepths(
  items: readonly CanvasOrderItem[],
  raisedId: string | null,
): Map<string, CanvasDepth> {
  const raised = raisedId === null ? undefined : items.find((it) => it.id === raisedId);
  const passes: Record<CanvasLayer, CanvasOrderItem[]> = { back: [], front: [] };
  for (const it of items) if (it !== raised) passes[it.layer].push(it);
  if (raised) passes.front.push(raised);
  const out = new Map<string, CanvasDepth>();
  for (const pass of ['back', 'front'] as const) {
    const list = passes[pass];
    list.forEach((it, k) => {
      const fill = 2 * (list.length - k);
      out.set(it.id, { pass, fill, text: fill - 1, opaque: it.opaque });
    });
  }
  return out;
}

/** cover 물건의 바탕이 text 물건의 글을 가리는가(같은 층, 칠함, 더 가까움) */
export const occludes = (cover: CanvasDepth, text: CanvasDepth): boolean =>
  cover.pass === text.pass && cover.opaque && cover.fill < text.text;

/** 지금 탭에 그리는 물건 하나(M3 누르기 판정·선택 표시가 쓸 자리) */
export interface CanvasItem {
  readonly object: CanvasObject;
  readonly layer: CanvasLayer;
  /** text 종류는 h가 없다(글에 맞춤 — 높이는 글리프 배치 뒤에 정해진다) */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number | undefined;
  /** 선(M6)의 그린 두 끝점(대상이 안 보여 그리지 못하면 null). 상자 물건은 없다. x·y·w·h는 길의 경계 상자 */
  readonly segment?: Segment | null;
  /** 선의 그린 길(K30: 꺾은선·곡선은 점 여럿). 그리지 못하면 null */
  readonly path?: LinePath | null;
}

/** 선 끝 대상 테이블의 그린 외곽(엔진이 렌더 데이터로 준다). key가 바뀌면 테이블에 붙은 선을 다시 만든다 */
export interface LineTableBoxes {
  readonly key: unknown;
  boxOf(id: string): TargetBox | null;
}

export interface CanvasScene {
  /** 다시 만들 때마다 는다 */
  readonly version: number;
  /** 지금 탭에 그리는 물건(배열 차례 = 층 안 그리는 차례) */
  readonly items: readonly CanvasItem[];
  /** 뒤 층 상자 인스턴스(CANVAS_STRIDE개씩) */
  readonly back: Float32Array;
  readonly backCount: number;
  readonly front: Float32Array;
  readonly frontCount: number;
  readonly texts: readonly CanvasTextItem[];
  /** 모델·탭·테마(테이블에 붙은 선이 있으면 테이블 외곽 key도)가 바뀌었으면 다시 만들고 true */
  update(
    schema: Schema,
    areaId: string | null,
    theme: ThemeTokens,
    tables?: LineTableBoxes,
  ): boolean;
  /** 선택 표시로 굵고 강조 색으로 그릴 선 ID(M6). 바뀌면 다음 update에서 다시 만든다 */
  setSelectedLines(ids: ReadonlySet<string>): void;
  /** 지금 장면 기준 대상 외곽(물건은 미리보기 반영, 테이블은 마지막 update의 값) */
  targetBox(id: string): TargetBox | null;
  /** 모델 밖에서 그릴 선 하나(선 도구 끌기 미리보기, M6). null이면 지운다 */
  setGhost(line: CanvasLineObject | null): void;
  /**
   * 모델을 바꾸지 않고 그릴 때만 덮어쓸 값(끌기·크기 바꾸기 미리보기, 글 편집 중 글 숨김, SPEC-CANVAS-001 M3).
   * null이면 지운다. 다음 update에서 다시 만든다
   */
  setPreview(preview: ReadonlyMap<string, CanvasPreview> | null): void;
  /**
   * 그릴 때만 맨 위로 올릴 물건(초점 물건, 2026-12-09 사용자 요청). 모델 차례·층은 그대로다.
   * null이면 올리지 않는다. 바뀌면 다음 update에서 다시 만든다
   */
  setRaised(objectId: string | null): void;
  /** 지금 올린 물건 ID */
  readonly raised: string | null;
}

/** 그릴 때만 덮어쓰는 물건 값 */
export interface CanvasPreview {
  readonly x?: number;
  readonly y?: number;
  readonly w?: number;
  readonly h?: number;
  /** 글을 그리지 않는다(글 편집 칸이 덮을 때) */
  readonly hideText?: boolean;
  /** 선 끝(M6, 끝 손잡이 끌기·선 끌기 미리보기) */
  readonly from?: CanvasLineEnd;
  readonly to?: CanvasLineEnd;
}

/** 미리보기 값을 입힌 물건(바뀐 것이 없으면 같은 객체) */
function previewed(o: CanvasObject, p: CanvasPreview | undefined): CanvasObject {
  if (!p) return o;
  if (isLineObject(o)) {
    if (p.from === undefined && p.to === undefined) return o;
    return { ...o, from: p.from ?? o.from, to: p.to ?? o.to };
  }
  const next: CanvasBoxObject = { ...o };
  if (p.x !== undefined) next.x = p.x;
  if (p.y !== undefined) next.y = p.y;
  if (p.w !== undefined) next.w = p.w;
  if (p.h !== undefined && o.kind !== 'text') next.h = p.h;
  if (p.hideText) delete next.text;
  return next;
}

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [1, 1, 1];

// @MX:NOTE: [AUTO] 예약 색 값(SPEC-CANVAS-001 K27): 'none' = 칠하지 않음. 메모 채움이면 투명 메모(그림자·접힌 모서리 없음),
// 테두리 색이면 테두리 없음, 글 색이면 자동과 같다. 도형 채움은 값이 없어도 칠하지 않으므로 UI는 도형에 undefined를 쓴다
export { CANVAS_COLOR_NONE };

/** 색 값(팔레트 이름 또는 #RRGGBB) → [색, 팔레트 번호(0 = hex)]. 읽을 수 없거나 'none'이면 null */
function resolveColor(
  value: string | undefined,
  theme: ThemeTokens,
  role: 'fill' | 'text',
): { rgb: Rgb; palette: number } | null {
  if (value === undefined || value === CANVAS_COLOR_NONE) return null;
  const n = paletteNumber(value);
  if (n > 0) return { rgb: paletteOf(theme)[role][n - 1] as Rgb, palette: n };
  const rgb = parseHexColor(value);
  return rgb ? { rgb, palette: 0 } : null;
}

/** 상자 바탕 색과 팔레트 번호. 메모는 값이 없거나 읽을 수 없으면 yellow, 'none'이면 없음 */
function fillColor(o: CanvasBoxObject, theme: ThemeTokens): { rgb: Rgb; palette: number } | null {
  const own = resolveColor(o.fill, theme, 'fill');
  if (own || o.kind !== 'note' || o.fill === CANVAS_COLOR_NONE) return own;
  return resolveColor('yellow', theme, 'fill');
}

/** hex 바탕 위 글 기본 색(design.md §7.3): 제목 글자색 둘 가운데 대비가 큰 것, 4.5:1 미만이면 검정·흰색 가운데 큰 것 */
export function autoTextColor(bg: Rgb): Rgb {
  const title =
    contrastRatio(TITLE_DARK, bg) >= contrastRatio(TITLE_LIGHT, bg) ? TITLE_DARK : TITLE_LIGHT;
  if (contrastRatio(title, bg) >= 4.5) return title;
  return contrastRatio(BLACK, bg) >= contrastRatio(WHITE, bg) ? BLACK : WHITE;
}

/**
 * 물건 글 색(design.md §7.3). 지정한 글 색이 먼저이고, 없으면 팔레트 바탕은 같은 이름의 글 값, hex 바탕은 자동 대비,
 * 바탕이 없으면(글자·채우지 않은 도형) 캔버스 글 색. 글 편집 칸(ui/canvas-text-editor.ts)도 같은 색을 쓴다
 */
export function canvasTextColor(o: CanvasBoxObject, theme: ThemeTokens): Rgb {
  const own = resolveColor(o.textColor, theme, 'text');
  if (own) return own.rgb;
  if (o.kind === 'text') return theme.textLogical;
  const fill = fillColor(o, theme);
  if (fill === null) return theme.textLogical;
  return fill.palette > 0
    ? (paletteOf(theme).text[fill.palette - 1] as Rgb)
    : autoTextColor(fill.rgb);
}

/** 캔버스 바탕이 어두운가(메모 그림자 진하기) */
const darkCanvas = (theme: ThemeTokens): boolean =>
  0.2126 * theme.canvasBg[0] + 0.7152 * theme.canvasBg[1] + 0.0722 * theme.canvasBg[2] < 0.5;

/** 물건이 그 탭에 보이는가(area 없음 = "전체" 탭, REQ-CAN-012) */
export const visibleInTab = (object: CanvasObject, areaId: string | null): boolean =>
  (object.area ?? null) === areaId;

/** 상자 종류(note·shape)의 글 칸과 세로 자리(design.md §5.2). 글 편집 칸(ui/canvas-text-editor.ts)도 같은 칸에 글을 놓는다 */
export function textBox(
  o: CanvasBoxObject,
  h: number,
): { x: number; y: number; w: number; h: number; middle: boolean } {
  if (o.kind === 'note') {
    const p = NOTE_PADDING;
    return { x: o.x + p, y: o.y + p, w: o.w - 2 * p, h: h - 2 * p, middle: false };
  }
  switch (o.shape) {
    case 'ellipse':
      return { x: o.x + 0.145 * o.w, y: o.y + 0.145 * h, w: 0.71 * o.w, h: 0.71 * h, middle: true };
    case 'diamond':
      return { x: o.x + 0.25 * o.w, y: o.y + 0.25 * h, w: 0.5 * o.w, h: 0.5 * h, middle: true };
    case 'cylinder': {
      const lid = cylinderLid(h);
      const p = SHAPE_PADDING;
      return { x: o.x + p, y: o.y + lid + p, w: o.w - 2 * p, h: h - lid - 2 * p, middle: true };
    }
    default: {
      const p = SHAPE_PADDING;
      return { x: o.x + p, y: o.y + p, w: o.w - 2 * p, h: h - 2 * p, middle: true };
    }
  }
}

function writeBox(
  out: Float32Array,
  k: number,
  o: CanvasBoxObject,
  h: number,
  fill: Rgb | null,
  line: Rgb,
  lineWidth: number,
  shadow: number,
  depth: number,
): void {
  const at = k * CANVAS_STRIDE;
  out[at] = o.x;
  out[at + 1] = o.y;
  out[at + 2] = o.w;
  out[at + 3] = h;
  out[at + 4] = fill?.[0] ?? 0;
  out[at + 5] = fill?.[1] ?? 0;
  out[at + 6] = fill?.[2] ?? 0;
  out[at + 7] = fill ? 1 : 0;
  out[at + 8] = line[0];
  out[at + 9] = line[1];
  out[at + 10] = line[2];
  out[at + 11] = lineWidth;
  // 투명 메모(K27)는 접힌 모서리가 없는 사각형
  out[at + 12] =
    o.kind === 'shape' ? SHAPE_CODE[o.shape ?? 'rect'] : clearNote(o) ? SHAPE_CODE.rect : NOTE_CODE;
  out[at + 13] = o.dashed ? CANVAS_DASHED : 0;
  // 메모 그림자 불투명도(0 = 그림자 없음)
  out[at + 14] = shadow;
  out[at + 15] = depth;
}

/** 바탕 채움(design.md §7.3): 메모는 없으면 yellow, 도형은 없으면 칠하지 않음. 'none'은 둘 다 칠하지 않음(K27) */
export const canvasFillOf = (o: CanvasBoxObject, theme: ThemeTokens): Rgb | null =>
  fillColor(o, theme)?.rgb ?? null;
const fillOf = canvasFillOf;

/** 투명 메모(fill: none, K27): 그림자·접힌 모서리 없이 사각형 테두리(정했을 때만)와 글만 */
const clearNote = (o: CanvasBoxObject): boolean =>
  o.kind === 'note' && o.fill === CANVAS_COLOR_NONE;

// @MX:ANCHOR: [AUTO] 캔버스 물건 장면 — 렌더러(상자 인스턴스 업로드·그리기 호출)와 글리프 층(글 배치·글자 모으기)이 같은 장면을 읽는다
// @MX:REASON: 두 쪽이 다른 기준(탭·기본값)으로 물건을 고르면 상자와 글이 갈린다. 기본값 채우기·탭 거르기는 여기 한 곳에서만 한다
export function createCanvasScene(): CanvasScene {
  let version = 0;
  let lastObjects: readonly CanvasObject[] | undefined;
  let lastArea: string | null = null;
  let lastTheme: ThemeTokens | null = null;
  let items: CanvasItem[] = [];
  let back = new Float32Array(0);
  let front = new Float32Array(0);
  let backCount = 0;
  let frontCount = 0;
  let texts: CanvasTextItem[] = [];
  let preview: ReadonlyMap<string, CanvasPreview> | null = null;
  /** 그릴 때만 맨 위로 올린 물건(초점 물건) */
  let raised: string | null = null;
  /** 미리보기·올린 물건이 바뀌어 다음 update에서 다시 만들어야 한다 */
  let stale = false;
  /** 선(M6): 선택 표시할 선, 대상 외곽, 테이블 외곽 공급자와 그 key, 테이블에 붙은 선이 있는가 */
  let selectedLines: ReadonlySet<string> = new Set();
  let targets = new Map<string, TargetBox>();
  let tableBoxes: LineTableBoxes | undefined;
  let lastTableKey: unknown;
  let tableLines = false;
  /** 모델에 없는 그리는 중인 선(선 도구 끌기 미리보기) */
  let ghost: CanvasLineObject | null = null;

  const rebuild = (
    model: readonly CanvasObject[],
    areaId: string | null,
    theme: ThemeTokens,
  ): void => {
    items = [];
    texts = [];
    const objects = ghost ? [...model, ghost] : model;
    const boxes = objects
      .filter((o) => visibleInTab(o, areaId))
      .map((o) => previewed(o, preview?.get(o.id)));
    // 선 끝 대상(M6): 이 탭 메모·도형은 미리보기를 입힌 상자, 테이블은 엔진이 준 그린 외곽
    targets = new Map();
    for (const o of boxes) {
      if (o.kind !== 'note' && o.kind !== 'shape') continue;
      const shape = o.kind === 'shape' ? (o.shape ?? 'rect') : 'rect';
      targets.set(o.id, { x: o.x, y: o.y, w: o.w, h: o.h ?? 0, shape });
    }
    const boxOf = (id: string): TargetBox | null =>
      targets.get(id) ?? tableBoxes?.boxOf(id) ?? null;
    const paths = new Map<string, LinePath | null>();
    tableLines = false;
    for (const o of boxes) {
      if (!isLineObject(o)) continue;
      for (const end of [o.from, o.to])
        if ('ref' in end && !targets.has(end.ref)) tableLines = true;
      paths.set(o.id, linePath(o, boxOf));
    }
    /** 물건 하나의 인스턴스 수: 글자 0, 상자 1, 선 = 길 토막 수 + 화살촉 수(그리지 못하면 0) */
    const instances = (o: CanvasObject): number => {
      if (o.kind === 'text') return 0;
      if (!isLineObject(o)) return 1;
      const path = paths.get(o.id);
      if (!path) return 0;
      const arrow = canvasArrowOf(o);
      return path.points.length - 1 + (arrow === 'both' ? 2 : arrow === 'none' ? 0 : 1);
    };
    const depths = canvasDepths(
      boxes.map((o) => ({
        id: o.id,
        layer: canvasLayerOf(o),
        opaque: o.kind !== 'text' && !isLineObject(o) && fillOf(o, theme) !== null,
      })),
      raised,
    );
    let nb = 0;
    let nf = 0;
    for (const o of boxes) {
      if ((depths.get(o.id) as CanvasDepth).pass === 'back') nb += instances(o);
      else nf += instances(o);
    }
    if (back.length < nb * CANVAS_STRIDE) back = new Float32Array(nb * CANVAS_STRIDE);
    if (front.length < nf * CANVAS_STRIDE) front = new Float32Array(nf * CANVAS_STRIDE);
    backCount = 0;
    frontCount = 0;
    // 올린 물건은 앞 층 배열 맨 끝에 쓴다(그 층에서 마지막에 그린다). 나머지는 배열 차례
    const raisedBox = boxes.find((o) => o.id === raised && o.kind !== 'text');
    const drawOrder = raisedBox ? [...boxes.filter((o) => o !== raisedBox), raisedBox] : boxes;
    for (const o of drawOrder) {
      const layer = canvasLayerOf(o);
      const depth = depths.get(o.id) as CanvasDepth;
      if (isLineObject(o)) {
        const path = paths.get(o.id) ?? null;
        const b = path ? pathBounds(path) : { x: 0, y: 0, w: 0, h: 0 };
        const p0 = path?.points[0];
        const p1 = path?.points[path.points.length - 1];
        const seg = p0 && p1 ? { x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y } : null;
        items.push({ object: o, layer, x: b.x, y: b.y, w: b.w, h: b.h, segment: seg, path });
        if (!path) continue;
        const out = depth.pass === 'back' ? back : front;
        const k = depth.pass === 'back' ? backCount : frontCount;
        const n = writeLine(out, k, o, path, theme, selectedLines.has(o.id), depth.fill);
        if (depth.pass === 'back') backCount += n;
        else frontCount += n;
        continue;
      }
      items.push({ object: o, layer, x: o.x, y: o.y, w: o.w, h: o.h });
      const size = o.fontSize ?? CANVAS_DEFAULT_FONT_SIZE;
      const flags = (o.bold ? 1 : 0) | (o.italic ? 2 : 0);
      const align = canvasAlignOf(o);
      const own = resolveColor(o.textColor, theme, 'text');
      if (o.kind === 'text') {
        if (o.text !== undefined) {
          texts.push({
            id: o.id,
            layer: depth.pass,
            depth: depth.text,
            text: o.text,
            x: o.x + TEXT_PADDING,
            y: o.y + TEXT_PADDING,
            w: o.w - 2 * TEXT_PADDING,
            h: Infinity,
            middle: false,
            align,
            size,
            flags,
            color: own?.rgb ?? theme.textLogical,
          });
        }
        continue;
      }
      const h = o.h ?? 0;
      const fill = fillOf(o, theme);
      // 테두리: 도형 기본 1px, 메모는 정하지 않으면 없음. 색은 팔레트 이름이면 그 이름의 진한 값(글 값)
      // 테두리 색 'none'(K27)은 테두리를 긋지 않는다
      const lineWidth =
        o.color === CANVAS_COLOR_NONE ? 0 : (o.borderWidth ?? (o.kind === 'shape' ? 1 : 0));
      const line = resolveColor(o.color, theme, 'text')?.rgb ?? theme.tableBorder;
      // 메모 그림자: 어두운 바탕에서는 더 진하게 해야 보인다. 투명 메모(K27)는 그림자 없음
      const shadow = o.kind === 'note' && !clearNote(o) ? (darkCanvas(theme) ? 0.5 : 0.2) : 0;
      if (depth.pass === 'back')
        writeBox(back, backCount++, o, h, fill, line, lineWidth, shadow, depth.fill);
      else writeBox(front, frontCount++, o, h, fill, line, lineWidth, shadow, depth.fill);
      if (o.text === undefined) continue;
      const textColor = canvasTextColor(o, theme);
      const box = textBox(o, h);
      texts.push({
        id: o.id,
        layer: depth.pass,
        depth: depth.text,
        text: o.text,
        ...box,
        align,
        size,
        flags,
        color: textColor,
      });
    }
    version++;
  };

  return {
    get version() {
      return version;
    },
    get items() {
      return items;
    },
    get back() {
      return back;
    },
    get backCount() {
      return backCount;
    },
    get front() {
      return front;
    },
    get frontCount() {
      return frontCount;
    },
    get texts() {
      return texts;
    },
    update(schema, areaId, theme, tables) {
      const objects = schema.canvasObjects;
      tableBoxes = tables;
      // 테이블에 붙은 선이 있을 때만 테이블 외곽 key(렌더 데이터 판)를 본다: 테이블 끌기는 모델을 바꾸지 않고 판만 올린다
      const tableMoved = tableLines && tables !== undefined && tables.key !== lastTableKey;
      lastTableKey = tables?.key;
      if (
        !stale &&
        !tableMoved &&
        objects === lastObjects &&
        areaId === lastArea &&
        theme === lastTheme
      )
        return false;
      stale = false;
      // 물건이 없던 문서가 계속 없으면 다시 만들 것이 없다(판 그대로)
      const empty = objects === undefined || objects.length === 0;
      const wasEmpty = lastObjects === undefined || lastObjects.length === 0;
      lastObjects = objects;
      lastArea = areaId;
      lastTheme = theme;
      if (empty && wasEmpty && items.length === 0 && ghost === null) return false;
      rebuild(objects ?? [], areaId, theme);
      return true;
    },
    setPreview(next) {
      if (next === null && preview === null) return;
      preview = next;
      stale = true;
    },
    get raised() {
      return raised;
    },
    setRaised(next) {
      if (next === raised) return;
      raised = next;
      stale = true;
    },
    setSelectedLines(ids) {
      if (ids.size === selectedLines.size && [...ids].every((id) => selectedLines.has(id))) return;
      selectedLines = new Set(ids);
      stale = true;
    },
    targetBox(id) {
      return targets.get(id) ?? tableBoxes?.boxOf(id) ?? null;
    },
    setGhost(next) {
      if (next === null && ghost === null) return;
      ghost = next;
      stale = true;
    },
  };
}

// @MX:NOTE: [AUTO] 선 인스턴스(K30) — 길의 토막마다 선 토막 인스턴스 하나(직선 1, 꺾은선 2~5, 곡선 24) + 화살촉. 토막의 a_fill.zw =
// 길 처음에서 토막 처음까지·토막 끝에서 길 끝까지 길이(월드): 셰이더가 화살촉 자리 줄임을 길 전체에 나누고 점선 주기를 길 전체에 맞춘다.
// 상태 비트 2·4 = 처음·끝이 다른 토막과 이어진 꺾임(둥근 이음). 직선은 zw 0·이음 없음이라 예전 인스턴스와 같다
/**
 * 선 하나를 인스턴스로 쓴다(길 토막마다 하나 + 화살촉). 쓴 인스턴스 수를 돌려준다.
 * 선택한 선은 강조 색(관계선 선택 색)으로 굵기 두 배(최소 2)로 그린다. 화살촉 방향은 길의 첫·끝 토막 방향이다
 */
function writeLine(
  out: Float32Array,
  k: number,
  o: CanvasLineObject,
  path: LinePath,
  theme: ThemeTokens,
  selected: boolean,
  depth: number,
): number {
  const base = o.borderWidth ?? LINE_DEFAULT_WIDTH;
  const width = selected ? Math.max(2, 2 * base) : base;
  const color = selected
    ? theme.relActive
    : (resolveColor(o.color, theme, 'text')?.rgb ?? theme.tableBorder);
  const arrow = canvasArrowOf(o);
  const trim = 0.8 * arrowLength(width);
  const atStart = arrow === 'start' || arrow === 'both';
  const atEnd = arrow === 'end' || arrow === 'both';
  const put = (
    at: number,
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    code: number,
    before = 0,
    after = 0,
    flags = 0,
  ): void => {
    out[at] = a;
    out[at + 1] = b;
    out[at + 2] = c;
    out[at + 3] = d;
    out[at + 4] = e;
    out[at + 5] = f;
    out[at + 6] = before;
    out[at + 7] = after;
    out[at + 8] = color[0];
    out[at + 9] = color[1];
    out[at + 10] = color[2];
    out[at + 11] = width;
    out[at + 12] = code;
    out[at + 13] = flags;
    out[at + 14] = 0;
    out[at + 15] = depth;
  };
  const pts = path.points;
  const last = pts.length - 1;
  const lengths: number[] = [];
  let total = 0;
  for (let i = 0; i < last; i++) {
    const a = pts[i] as Point;
    const b = pts[i + 1] as Point;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    lengths.push(l);
    total += l;
  }
  let n = 0;
  let before = 0;
  for (let i = 0; i < last; i++) {
    const a = pts[i] as Point;
    const b = pts[i + 1] as Point;
    const l = lengths[i] as number;
    const flags =
      (o.dashed ? CANVAS_DASHED : 0) |
      (i > 0 ? LINE_JOIN_START : 0) |
      (i < last - 1 ? LINE_JOIN_END : 0);
    const after = last === 1 ? 0 : Math.max(0, total - before - l);
    put(
      (k + n++) * CANVAS_STRIDE,
      a.x,
      a.y,
      b.x,
      b.y,
      atStart ? trim : 0,
      atEnd ? trim : 0,
      SEGMENT_CODE,
      before,
      after,
      flags,
    );
    before += l;
  }
  const p0 = pts[0] as Point;
  const p1 = pts[last] as Point;
  if (atStart)
    put(
      (k + n++) * CANVAS_STRIDE,
      p0.x,
      p0.y,
      -path.startDir.x,
      -path.startDir.y,
      0,
      0,
      ARROW_CODE,
    );
  if (atEnd)
    put((k + n++) * CANVAS_STRIDE, p1.x, p1.y, path.endDir.x, path.endDir.y, 0, 0, ARROW_CODE);
  return n;
}
