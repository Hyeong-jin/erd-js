// 캔버스 물건 상호작용의 순수 계산 (SPEC-CANVAS-001 design.md §4, REQ-CAN-013~017).
// 도구 이름, 물건 사각형(글자 물건 높이 포함), 누르기 판정(층별 배열 역순), 손잡이 자리, 크기 바꾸기, 화면 읽기 이름, 새 물건.
// 선(M6)은 대상 외곽 함수(boxOf)로 그린 토막을 구해 사각형·누르기·끝 손잡이를 정한다.
// 상태는 없다(도구 상태·끌기 세션은 controller.ts). 모듈 최상위에는 상수와 함수 정의만 둔다(REQ-ENG-024).
import {
  CANVAS_ARROWS,
  CANVAS_DEFAULT_FONT_SIZE,
  CANVAS_MIN_HEIGHT,
  CANVAS_MIN_WIDTH,
  CANVAS_ROUTES,
  canvasLayerOf,
  isLineObject,
} from '../model/canvas-objects.js';
import type {
  CanvasArrow,
  CanvasLineRoute,
  CanvasBoxKind,
  CanvasBoxObject,
  CanvasLayer,
  CanvasLineEnd,
  CanvasLineObject,
  CanvasObject,
  CanvasObjectKind,
  Schema,
  ShapeKind,
} from '../model/types.js';
import {
  distanceToPath,
  linePath,
  lineSegment,
  pathBounds,
  type LinePath,
  type Segment,
  type TargetBoxOf,
} from '../render/canvas-geometry.js';
import {
  CANVAS_LINE_HEIGHT,
  TEXT_PADDING,
  visibleInTab,
  type CanvasPreview,
} from '../render/render-data/canvas-objects.js';
import { wrapText } from '../render/render-data/canvas-text.js';
import type { Rect } from '../render/render-data/tables.js';

/** 편집 도구(design.md §4.1). 기본 select */
export type Tool =
  'select' | 'hand' | 'table' | 'relationship' | 'note' | 'shape' | 'text' | 'line';
export const TOOLS: readonly Tool[] = [
  'select',
  'hand',
  'table',
  'relationship',
  'note',
  'shape',
  'text',
  'line',
];
export const isTool = (value: unknown): value is Tool =>
  typeof value === 'string' && (TOOLS as readonly string[]).includes(value);

/** 놓으면 상자 물건을 만드는 도구와 그 물건 종류(선 도구는 따로) */
export const CREATE_KIND: Readonly<Partial<Record<Tool, CanvasBoxKind>>> = {
  note: 'note',
  shape: 'shape',
  text: 'text',
};

/** 누르고 끌지 않고 놓을 때의 기본 크기(design.md §4.1). 글자는 폭만 */
export const DEFAULT_SIZE: Readonly<Record<CanvasBoxKind, { w: number; h: number }>> = {
  note: { w: 200, h: 120 },
  shape: { w: 160, h: 100 },
  text: { w: 200, h: CANVAS_MIN_HEIGHT },
};
/** 선 도구로 끌지 않고 놓을 때의 기본 길이(월드 px, 오른쪽으로) */
export const DEFAULT_LINE_LENGTH = 120;
/** 선 누르기 너그러움(CSS px, 토막까지 거리) */
export const LINE_HIT_PX = 6;

/** 손잡이 이름(모서리 4, 변 가운데 4) */
export type HandleName = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
const BOX_HANDLES: readonly HandleName[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const TEXT_HANDLES: readonly HandleName[] = ['w', 'e'];
/** 손잡이 한 변(CSS px, design.md §4.3) */
export const OBJECT_HANDLE_PX = 8;

type TextWidth = (text: string, size: number) => number;
/** 대상이 없을 때의 외곽 함수(붙은 끝을 그릴 수 없다) */
const NO_BOXES: TargetBoxOf = () => null;

/** 글자 물건 높이 = 줄 수(최소 1) × 줄 높이 + 2 × 4 (design.md §4.3). 그리기와 같은 줄 나눔 규칙 */
export function textObjectHeight(o: CanvasBoxObject, textWidth: TextWidth): number {
  const size = o.fontSize ?? CANVAS_DEFAULT_FONT_SIZE;
  const inner = o.w - 2 * TEXT_PADDING;
  const { lines } = wrapText(o.text ?? '', Math.max(inner, size), Infinity, (s) =>
    textWidth(s, size),
  );
  return Math.max(1, lines.length) * size * CANVAS_LINE_HEIGHT + 2 * TEXT_PADDING;
}

const previewedLine = (o: CanvasLineObject, preview?: CanvasPreview): CanvasLineObject =>
  preview && (preview.from || preview.to)
    ? { ...o, from: preview.from ?? o.from, to: preview.to ?? o.to }
    : o;

/** 선의 그린 두 끝점(미리보기 끝을 먼저 쓴다). 대상이 안 보이면 null */
export function lineOf(
  o: CanvasLineObject,
  boxOf: TargetBoxOf = NO_BOXES,
  preview?: CanvasPreview,
): Segment | null {
  return lineSegment(previewedLine(o, preview), boxOf);
}

/** 선의 그린 길(K30, 미리보기 끝을 먼저 쓴다). 대상이 안 보이면 null */
export function linePathOf(
  o: CanvasLineObject,
  boxOf: TargetBoxOf = NO_BOXES,
  preview?: CanvasPreview,
): LinePath | null {
  return linePath(previewedLine(o, preview), boxOf);
}

/** 물건의 월드 사각형(미리보기 값을 먼저 쓴다). 선은 길의 경계 상자(그리지 못하면 자유 끝의 점, 없으면 0 크기) */
export function objectRect(
  o: CanvasObject,
  textWidth: TextWidth,
  preview?: CanvasPreview,
  boxOf?: TargetBoxOf,
): Rect {
  if (isLineObject(o)) {
    const path = linePathOf(o, boxOf, preview);
    if (path) return pathBounds(path);
    const free = [o.from, o.to].find((e): e is { x: number; y: number } => 'x' in e);
    return { x: free?.x ?? 0, y: free?.y ?? 0, w: 0, h: 0 };
  }
  const x = preview?.x ?? o.x;
  const y = preview?.y ?? o.y;
  const w = preview?.w ?? o.w;
  if (o.kind === 'text') return { x, y, w, h: textObjectHeight({ ...o, w }, textWidth) };
  // 높이 없는 상자는 최소 높이(CLI는 같은 규칙 canvasBoxHeight를 /layout에서 쓴다. 루트 크기 때문에 여기는 식을 그대로 둔다)
  return { x, y, w, h: preview?.h ?? o.h ?? CANVAS_MIN_HEIGHT };
}

/** 지금 탭에 보이는 물건(배열 차례) */
export function visibleObjects(schema: Schema, areaId: string | null): CanvasObject[] {
  return (schema.canvasObjects ?? []).filter((o) => visibleInTab(o, areaId));
}

const inside = (r: Rect, x: number, y: number): boolean =>
  x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** 선 누르기 판정에 쓰는 값: 대상 외곽과 배율 */
export interface LineHitContext {
  readonly boxOf: TargetBoxOf;
  readonly zoom: number;
}

/** 점이 물건 안인가(타원·마름모는 모양 안만, 나머지는 사각형, 선은 길에서 6 CSS px 안) */
function hits(
  o: CanvasObject,
  x: number,
  y: number,
  textWidth: TextWidth,
  line: LineHitContext | undefined,
): boolean {
  if (isLineObject(o)) {
    if (!line) return false;
    // 실제 길(꺾은선·곡선 토막)에서 6 CSS px 안(K30)
    const path = linePathOf(o, line.boxOf);
    return path !== null && distanceToPath(path, x, y) <= LINE_HIT_PX / line.zoom;
  }
  const r = objectRect(o, textWidth);
  if (!inside(r, x, y)) return false;
  const dx = (x - (r.x + r.w / 2)) / (r.w / 2);
  const dy = (y - (r.y + r.h / 2)) / (r.h / 2);
  if (o.kind === 'shape' && o.shape === 'ellipse' && dx * dx + dy * dy > 1) return false;
  if (o.kind === 'shape' && o.shape === 'diamond' && Math.abs(dx) + Math.abs(dy) > 1) return false;
  return true;
}

/**
 * 점 아래 그 층의 물건(배열 역순 = 위에 그린 것 먼저, design.md §4.2). 타원·마름모는 모양 안만, 나머지는 사각형.
 * raisedId(그릴 때 맨 위로 올린 초점 물건)는 층과 상관없이 앞 층 맨 위로 본다: 앞 층에서 가장 먼저 보고, 뒤 층에서는 빼다.
 * line을 주면 선도 본다(토막 가까이). 없으면 null
 */
export function objectAt(
  schema: Schema,
  areaId: string | null,
  layer: CanvasLayer,
  x: number,
  y: number,
  textWidth: TextWidth,
  raisedId: string | null = null,
  line?: LineHitContext,
): CanvasObject | null {
  const list = visibleObjects(schema, areaId);
  if (layer === 'front' && raisedId !== null) {
    const raised = list.find((o) => o.id === raisedId);
    if (raised && hits(raised, x, y, textWidth, line)) return raised;
  }
  for (let i = list.length - 1; i >= 0; i--) {
    const o = list[i] as CanvasObject;
    if (o.id === raisedId || canvasLayerOf(o) !== layer) continue;
    if (hits(o, x, y, textWidth, line)) return o;
  }
  return null;
}

/** 점 아래 선 끝 대상(이 탭에 보이는 메모·도형 먼저, 앞 층 → 뒤 층). 테이블은 부르는 쪽이 본다 */
export function lineTargetObjectAt(
  schema: Schema,
  areaId: string | null,
  x: number,
  y: number,
  textWidth: TextWidth,
): CanvasBoxObject | null {
  for (const layer of ['front', 'back'] as const) {
    const hit = objectAt(schema, areaId, layer, x, y, textWidth);
    if (hit && (hit.kind === 'note' || hit.kind === 'shape')) return hit as CanvasBoxObject;
  }
  return null;
}

/** 손잡이 가운데 점(월드) */
function handleCenter(r: Rect, h: HandleName): { x: number; y: number } {
  const x = h.includes('w') ? r.x : h.includes('e') ? r.x + r.w : r.x + r.w / 2;
  const y = h.startsWith('n') ? r.y : h.startsWith('s') ? r.y + r.h : r.y + r.h / 2;
  return { x, y };
}

/** 그릴·누를 손잡이(월드 사각형). 잠긴 물건·선은 없다(선은 끝 손잡이, lineEndHandles). 글자는 왼쪽·오른쪽 둘 */
export function objectHandles(
  o: CanvasObject,
  r: Rect,
  zoom: number,
): { readonly handle: HandleName; readonly rect: Rect }[] {
  if (o.locked || isLineObject(o)) return [];
  const s = OBJECT_HANDLE_PX / zoom;
  return (o.kind === 'text' ? TEXT_HANDLES : BOX_HANDLES).map((handle) => {
    const c = handleCenter(r, handle);
    return { handle, rect: { x: c.x - s / 2, y: c.y - s / 2, w: s, h: s } };
  });
}

/** 선 끝 손잡이 두 개(월드 사각형, 8 CSS px). 잠긴 선은 없다 */
export function lineEndHandles(
  o: CanvasLineObject,
  s: Segment,
  zoom: number,
): { readonly end: 'from' | 'to'; readonly rect: Rect }[] {
  if (o.locked) return [];
  const k = OBJECT_HANDLE_PX / zoom;
  return [
    { end: 'from' as const, rect: { x: s.x0 - k / 2, y: s.y0 - k / 2, w: k, h: k } },
    { end: 'to' as const, rect: { x: s.x1 - k / 2, y: s.y1 - k / 2, w: k, h: k } },
  ];
}

/** 점 아래 선 끝 손잡이(2 CSS px 넉넉히). 없으면 null */
export function lineEndAt(
  o: CanvasLineObject,
  s: Segment,
  zoom: number,
  x: number,
  y: number,
): 'from' | 'to' | null {
  const pad = 2 / zoom;
  for (const { end, rect } of lineEndHandles(o, s, zoom)) {
    if (
      x >= rect.x - pad &&
      x <= rect.x + rect.w + pad &&
      y >= rect.y - pad &&
      y <= rect.y + rect.h + pad
    )
      return end;
  }
  return null;
}

/** 점 아래 손잡이(조금 넉넉히 2 CSS px). 없으면 null */
export function handleAt(
  o: CanvasObject,
  r: Rect,
  zoom: number,
  x: number,
  y: number,
): HandleName | null {
  const pad = 2 / zoom;
  for (const { handle, rect } of objectHandles(o, r, zoom)) {
    if (
      x >= rect.x - pad &&
      x <= rect.x + rect.w + pad &&
      y >= rect.y - pad &&
      y <= rect.y + rect.h + pad
    )
      return handle;
  }
  return null;
}

/** 손잡이 커서(CSS) */
export function handleCursor(h: HandleName): string {
  return h === 'n' || h === 's'
    ? 'ns-resize'
    : h === 'e' || h === 'w'
      ? 'ew-resize'
      : h === 'nw' || h === 'se'
        ? 'nwse-resize'
        : 'nesw-resize';
}

/** 손잡이 끌기 뒤의 사각형(월드 이동량 dx, dy). 반대쪽 변은 고정, 최소 40 × 24(글자는 폭만 바뀐다) */
export function resizedRect(start: Rect, h: HandleName, dx: number, dy: number): Rect {
  let { x, y, w, h: hh } = start;
  if (h.includes('w')) {
    const nw = Math.max(CANVAS_MIN_WIDTH, start.w - dx);
    x = start.x + start.w - nw;
    w = nw;
  } else if (h.includes('e')) w = Math.max(CANVAS_MIN_WIDTH, start.w + dx);
  if (h.startsWith('n')) {
    const nh = Math.max(CANVAS_MIN_HEIGHT, start.h - dy);
    y = start.y + start.h - nh;
    hh = nh;
  } else if (h.startsWith('s')) hh = Math.max(CANVAS_MIN_HEIGHT, start.h + dy);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(hh) };
}

/** 두 점이 만드는 사각형(방향 상관없이 정규화, 최소 40 × 24, design.md §4.1) */
export function dragRect(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
  return {
    x: Math.round(Math.min(a.x, b.x)),
    y: Math.round(Math.min(a.y, b.y)),
    w: Math.round(Math.max(CANVAS_MIN_WIDTH, Math.abs(b.x - a.x))),
    h: Math.round(Math.max(CANVAS_MIN_HEIGHT, Math.abs(b.y - a.y))),
  };
}

/** 새 상자 물건(모델에 기본값 키를 두지 않는다: 층·글 크기·채움은 종류 기본값) */
export function newCanvasObject(
  kind: CanvasBoxKind,
  id: string,
  r: Rect,
  area: string | null,
  shape: ShapeKind = 'rect',
): CanvasBoxObject {
  const base: CanvasBoxObject = { id, kind, x: r.x, y: r.y, w: r.w };
  if (kind !== 'text') base.h = r.h;
  if (kind === 'shape') base.shape = shape;
  if (area !== null) base.area = area;
  return base;
}

/** 선 도구가 만들 선의 값(K30 선 종류: 모양·화살촉·점선). 없는 키는 기본값(직선, 끝 화살촉, 실선) */
export interface LineStyle {
  readonly route?: CanvasLineRoute | undefined;
  readonly arrow?: CanvasArrow | undefined;
  readonly dashed?: boolean | undefined;
}

/** 모르는 값을 뺀 선 종류 값(막대 통로로 들어온 값) */
export function cleanLineStyle(style: LineStyle): LineStyle {
  const out: { route?: CanvasLineRoute; arrow?: CanvasArrow; dashed?: boolean } = {};
  if (style.route !== undefined && CANVAS_ROUTES.includes(style.route)) out.route = style.route;
  if (style.arrow !== undefined && CANVAS_ARROWS.includes(style.arrow)) out.arrow = style.arrow;
  if (style.dashed === true) out.dashed = true;
  return out;
}

/** 새 선(기본값 키 없음: 화살촉 end, 굵기 1, 앞 층, 직선). style은 선 종류(K30)의 값으로, 기본값과 같으면 키를 두지 않는다 */
export function newCanvasLine(
  id: string,
  from: CanvasLineEnd,
  to: CanvasLineEnd,
  area: string | null,
  style: LineStyle = {},
): CanvasLineObject {
  const line: CanvasLineObject = { id, kind: 'line', from, to };
  if (area !== null) line.area = area;
  if (style.dashed === true) line.dashed = true;
  if (style.arrow !== undefined && style.arrow !== 'end') line.arrow = style.arrow;
  if (style.route !== undefined && style.route !== 'straight') line.route = style.route;
  return line;
}

/** 종류 이름(화면 읽기·알림, design.md §7.2) */
export const KIND_WORD: Readonly<Record<CanvasObjectKind, string>> = {
  note: '메모',
  shape: '도형',
  text: '글자',
  line: '선',
};
const SHAPE_WORD: Readonly<Record<ShapeKind, string>> = {
  rect: '사각형',
  rounded: '둥근 사각형',
  ellipse: '타원',
  diamond: '마름모',
  cylinder: '원통',
};

/** 받침에 맞는 목적격 조사(메모를, 도형을, 글자를) */
export const objectParticle = (word: string): string => {
  const last = word.charCodeAt(word.length - 1);
  if (last < 0xac00 || last > 0xd7a3) return '를';
  return (last - 0xac00) % 28 === 0 ? '를' : '을';
};

/**
 * 화면 읽기 이름(design.md §7.2): "메모: 첫 줄 앞 40자", "도형 타원: …", "글자: …", 잠기면 ", 잠김".
 * 선은 "선: <시작> → <끝>"(붙은 끝은 nameOf가 준 대상 이름, 자유 끝은 "점")
 */
export function describeCanvasObject(o: CanvasObject, nameOf?: (ref: string) => string): string {
  if (isLineObject(o)) {
    const end = (e: CanvasLineEnd): string => ('ref' in e ? (nameOf?.(e.ref) ?? e.ref) : '점');
    return `선: ${end(o.from)} → ${end(o.to)}${o.locked ? ', 잠김' : ''}`;
  }
  const first = (o.text ?? '').split('\n')[0] ?? '';
  const body = first === '' ? '(빈 글)' : [...first].slice(0, 40).join('');
  const head = o.kind === 'shape' ? `도형 ${SHAPE_WORD[o.shape ?? 'rect']}` : KIND_WORD[o.kind];
  return `${head}: ${body}${o.locked ? ', 잠김' : ''}`;
}
