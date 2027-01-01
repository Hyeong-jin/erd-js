// 보이는 글자만 글리프 인스턴스로 다시 만들기 (SPEC-ENGINE-001 T-030, design.md §2·§3.3·§4, REQ-ENG-006).
// 다시 만드는 프레임:
//  - LOD 단계가 바뀐 프레임, 중간 단계에서 배율이 바뀐 프레임(헤더 글자를 화면 9px 이상으로 키우는 크기가 배율에 달림)
//  - 화면 이동·확대가 끝난 프레임: 화면 상태가 앞 프레임과 같아진 첫 프레임. 움직이는 동안은 월드 좌표인 기존
//    인스턴스를 그대로 그리고, 멈춘 것을 알 수 있게 다음 프레임을 한 번 더 건다(대기 true)
//  - 보기 설정·테마·글자 폭이 바뀐 프레임(stale), 웹 글꼴이 늦게 와서 아틀라스를 비운 프레임, 아직 못 만든 글자가 남은 프레임
// 데이터만 바뀐 프레임(M6b T-054, REQ-ENG-019)은 바뀐 테이블 구간만 다시 만든다(GlyphData.replaceTable). 아틀라스 보호(markVisible)는
// 그때도 화면의 모든 글자로 해서, 새 글자를 만들다 바뀌지 않은 테이블의 글자가 밀려나지 않게 한다.
// 보이는 글자: 화면과 겹치는 테이블의 헤더(헤더 띠가 화면과 겹칠 때)와, 가까이 단계에서 화면과 겹치는 행의 글자.
// 아직 아틀라스에 없는 글자는 자리만 비워 둔다(진행 폭은 추정). 다 만들 때까지 대기를 돌려준다(glyphPending).
// 모듈 최상위에는 상수와 함수 정의만 둔다(REQ-ENG-024).
import { TITLE_DARK, TITLE_LIGHT, type Rgb } from '../colors.js';
import { LABEL_SIZE, labelText, relationshipLabel, type LabelSearch } from '../edges/label.js';
import type { GLRecorder } from '../instrumentation.js';
import { headerTextSize, type LodBand, type LodPlan } from '../lod.js';
import { canvasSlot } from '../gl-program.js';
import type { CanvasLayer } from '../../model/types.js';
import type { CanvasScene } from '../render-data/canvas-objects.js';
import { ELLIPSIS, wrapText } from '../render-data/canvas-text.js';
import {
  GLYPH_STRIDE,
  labelRange,
  createGlyphBatch,
  createGlyphData,
  type GlyphData,
  type GlyphRole,
  type GlyphSink,
} from '../render-data/glyphs.js';
import {
  HEADER_HEIGHT,
  OUTSIDE_TEXT_SIZE,
  TEXT_CUTOFF_PX,
  ROW_HEIGHT,
  type RenderData,
} from '../render-data/index.js';
import type { ViewRect } from '../spatial-index/culling.js';
import { ROW_LAYOUT, TEXT_SIZE, cellLimits } from '../table-size.js';
import type { GroupTitleLayout } from '../group-title.js';
// 아틀라스에 없는 글자의 진행 폭 추정(글자 크기 배)은 글꼴 없는 글자 폭 규칙 하나를 쓴다
import { estimatedAdvance } from '../table-metrics.js';
import { paintedBackground, paletteNumber, paletteOf, styledColor } from '../palette.js';
import { rowText, rowTextColors, type ThemeTokens } from '../theme.js';
import { displayNames } from '../view-settings.js';
import { createGlyphAtlas, type GlyphAtlas, type GlyphAtlasOptions } from './atlas.js';
import { createGlyphGenerator, type GlyphGenerator, type GlyphRasterizer } from './budget.js';
import type { FontFlow } from './fonts.js';

/** 가까이 단계 글자 크기(월드 px, design-direction.md §4): 컬럼 이름 12, 타입·기본값·주석 11, UQ·NN 10 */
const COLUMN_TEXT = TEXT_SIZE.column;
const TYPE_TEXT = TEXT_SIZE.type;
const MARK_TEXT = TEXT_SIZE.mark;
/** 글자 끝 판정 여유(월드 px): 크기 계산과 배치가 진행 폭을 더하는 순서가 달라 생기는 부동소수 오차로 마지막 글자가 빠지지 않게 */
const FIT_EPSILON = 0.01;
/** 한 프레임 글리프 인스턴스 안전 상한. 넘는 글자는 그리지 않는다 */
const MAX_GLYPHS = 200_000;
/** 멀리 단계 테이블 이름의 화면 글자 크기(CSS px). 상자에 안 들어가면 줄이고, 화면 4px 밑이면 그리지 않는다 */
const FAR_NAME_PX = 11;
const FAR_NAME_MIN_PX = TEXT_CUTOFF_PX;
// 제목 글자색은 colors.ts에 둔다(render-data/canvas-objects.ts가 이 파일을 읽으면 render-data/index와 고리가 생긴다)
export { TITLE_DARK, TITLE_LIGHT };

/** 글리프 생성 묶음: 아틀라스, 예산 안 생성기, 글꼴 흐름. createErd가 마운트 때 하나 만든다 */
export interface GlyphSystem {
  readonly atlas: GlyphAtlas;
  readonly generator: GlyphGenerator;
  readonly fonts: FontFlow;
  readonly rasterizer: GlyphRasterizer;
}

export interface GlyphSystemOptions {
  readonly rasterizer: GlyphRasterizer;
  readonly fonts: FontFlow;
  /** ms 단위 시계(예산 판단) */
  readonly now: () => number;
  /** 프레임 예산(ms). 기본 4 */
  readonly budgetMs?: number;
  readonly recorder?: GLRecorder | undefined;
  readonly atlas?: GlyphAtlasOptions;
}

export function createGlyphSystem(options: GlyphSystemOptions): GlyphSystem {
  const { rasterizer, fonts, now, recorder } = options;
  const atlas = createGlyphAtlas({ ...options.atlas, recorder });
  const generator = createGlyphGenerator({
    atlas,
    rasterizer,
    now,
    recorder,
    ...(options.budgetMs === undefined ? {} : { budgetMs: options.budgetMs }),
  });
  return { atlas, generator, fonts, rasterizer };
}

/** 한 프레임의 글리프 입력. 렌더러가 프레임 0단계(보이는 요소 계산)에서 정한 값을 그대로 넘긴다 */
export interface GlyphFrame {
  readonly plan: LodPlan;
  readonly zoom: number;
  /** 화면 상태 열쇠(위치·배율·크기). 앞 프레임과 같으면 화면이 멈춘 것 */
  readonly viewKey: string;
  readonly view: ViewRect;
  /** 보이는 테이블 칸 */
  readonly visible: readonly number[];
  /** 라벨 자리를 고를 때 쓰는 공간 인덱스(없으면 라벨을 그리지 않는다) */
  readonly index?: LabelSearch;
}

export interface GlyphLayer {
  /** 필요하면 글리프 인스턴스를 다시 만든다. 다음 프레임이 필요하면(아직 못 만든 글자, 화면 멈춤 확인) true */
  update(frame: GlyphFrame): boolean;
  /** 캔버스 뒤 층 물건 글(SPEC-CANVAS-001 design.md §6.2). 앞 층 글은 data.glyphs에 테이블 칸 −2로 들어간다 */
  readonly backGlyphs: GlyphData;
}

/** 캔버스 물건 글 줄 높이(글 크기 배, render-data/canvas-objects.ts CANVAS_LINE_HEIGHT와 같은 값) */
const CANVAS_LINE = 1.3;

/** 이 배율에서 그릴 캔버스 물건 글이 있는가(글 크기 × 배율 ≥ TEXT_CUTOFF_PX) */
const canvasTextPossible = (canvas: CanvasScene | undefined, zoom: number): boolean =>
  canvas !== undefined && canvas.texts.some((t) => t.size * zoom >= TEXT_CUTOFF_PX);

/**
 * 한 층의 캔버스 물건 글을 낸다(design.md §5): 글 칸 폭으로 줄을 나누고(넘치면 "…"), 맞춤·세로 자리대로 줄마다 pushText.
 * 화면에서 너무 작은 글(글 크기 × 배율 < TEXT_CUTOFF_PX)은 그리지 않는다
 */
function emitCanvasText(e: Emitter, canvas: CanvasScene, zoom: number, layer: CanvasLayer): void {
  // 물건 글은 그 물건 깊이 바로 위(칸 번호 canvasSlot(depth))에 낸다: 같은 층에서 뒤에 그린 칠한 물건의 바탕이
  // 깊이 시험으로 픽셀 단위로 가린다(render-data/canvas-objects.ts canvasDepths). 글마다 칸 번호가 달라 구간을 따로 연다
  for (const item of canvas.texts) {
    if (item.layer !== layer || item.size * zoom < TEXT_CUTOFF_PX) continue;
    e.out.startTable(canvasSlot(item.depth));
    const size = item.size;
    const lh = size * CANVAS_LINE;
    const maxLines = item.h === Infinity ? Infinity : Math.max(1, Math.floor(item.h / lh));
    const width = (s: string): number => advanceOf(e, s, size);
    const { lines } = wrapText(item.text, Math.max(item.w, size), maxLines, width);
    const top = item.middle ? item.y + (item.h - lines.length * lh) / 2 : item.y;
    lines.forEach((line, k) => {
      const w = width(line);
      const x =
        item.align === 'center'
          ? item.x + (item.w - w) / 2
          : item.align === 'right'
            ? item.x + item.w - w
            : item.x;
      const y = top + (k + 0.5) * lh;
      pushText(e, line, x, y, size, x + w, item.color, 'canvas', item.flags);
    });
  }
}

/** 행 c의 사각형이 화면과 겹치는가 */
const rowVisible = (y: number, c: number, view: ViewRect): boolean => {
  const top = y + HEADER_HEIGHT + c * ROW_HEIGHT;
  return top < view.maxY && top + ROW_HEIGHT > view.minY;
};

const headerVisible = (y: number, view: ViewRect): boolean =>
  y < view.maxY && y + HEADER_HEIGHT > view.minY;

/** UQ 표시: Column.unique가 참일 때(인덱스의 unique는 쓰지 않음, design.md §3.3.1) */
const UQ_TEXT = 'UQ';
const NN_TEXT = 'NN';
/** 빈 칸 자리표시(SPEC-UI-003 design.md §4.4): textType × 투명도 0.45. 글리프 색에 알파가 없어 그 행 바탕과 미리 섞는다 */
const PLACEHOLDER_TEXT = '·';
const PLACEHOLDER_ALPHA = 0.45;
/** 플러그인 장식 배지(SPEC-PLUGIN-002 design.md §6.2)와 배지 앞 글자와의 틈(결정 D-M3-1: 배지 줄은 글자 오른쪽 한계를 이만큼 줄인다) */
const BADGE_TEXT = '●';
const BADGE_GAP = 4;
const placeholderColor = (theme: ThemeTokens, bg: Rgb): Rgb =>
  bg.map((v, k) => v + ((theme.textType[k] as number) - v) * PLACEHOLDER_ALPHA) as unknown as Rgb;

/** 이 프레임에 보여야 할 글자 집합(공백 포함, 등장 순서) */
function collectChars(
  data: RenderData,
  near: boolean,
  view: ViewRect,
  visible: readonly number[],
  zoom: number,
  far = false,
  /** 멀리 단계면 그리는 이름·그룹 제목의 서명(farSignature와 같은 값)을 여기에 쓴다: 다시 만든 뒤 한 번 더 훑지 않게 */
  signature?: { value: number },
  index?: LabelSearch,
): string[] {
  const seen = new Set<string>();
  const add = (text: string): void => {
    for (const ch of text) seen.add(ch);
  };
  const groups = titledGroups(data, view, zoom);
  if (groups.length > 0) add('…');
  for (const g of groups) add(g.name);
  let sig = 0;
  const { names, fields } = data.view;
  const boxW = data.tables.w.array;
  const boxH = data.tables.h.array;
  for (const i of visible) {
    if (far) {
      // 그리지 않을 만큼 작은 이름은 만들지도 않는다(아주 멀리서 글꼴 대기 프레임이 걸리지 않게). 상자 높이는 필드에서 바로 읽는다
      const h = boxH[i] as number;
      if (farBoxTooSmall(h, zoom)) continue;
      const table = data.tableAt(i);
      if (!table) continue;
      const name = displayNames(table, names).primary;
      if (farNameSize(name, boxW[i] as number, h, zoom) > 0) {
        add(name);
        sig = signTable(sig, i);
      }
      continue;
    }
    const table = data.tableAt(i);
    if (!table) continue;
    const { y } = data.tables.rect(i);
    if (headerVisible(y, view)) {
      const h = displayNames(table, names);
      add(h.primary);
      if (h.secondary !== null) add(h.secondary);
      const marker = data.outsideMarker(table.id);
      if (marker) add(marker.text);
      if (near && data.decorationOf(table.id)?.badge) add(BADGE_TEXT);
    }
    if (!near) continue;
    if (data.hasPlaceholders(i)) add(PLACEHOLDER_TEXT);
    data.rowColumns(i).forEach((column, c) => {
      if (!rowVisible(y, c, view)) return;
      if (column.unique === true && fields.pk) add(UQ_TEXT);
      if (!column.nullable && fields.nn) add(NN_TEXT);
      const n = displayNames(column, names);
      add(n.primary);
      if (n.secondary !== null) add(n.secondary);
      // 타입 칸은 표시 글자(SPEC-DB-001 design.md §6.2): 그리기·칸 너비와 같은 값
      if (fields.type) add(data.typeText(column));
      if (fields.default && column.defaultValue !== undefined) add(column.defaultValue);
      if (fields.comment && column.comment !== undefined) add(column.comment);
      if (data.decorationOf(column.id)?.badge) add(BADGE_TEXT);
    });
  }
  // 관계 라벨(SPEC-REL-001 REQ-REL-021): 켜져 있으면 가까이 단계에서 라벨 글자도 만든다
  if (near) {
    for (const s of labelledSlots(data, view, index))
      add(labelText(data.relationshipAt(s)) as string);
  }
  if (far && signature) {
    for (const g of groups) sig = signGroup(sig, g.g);
    signature.value = sig;
  }
  return [...seen];
}

/** 그릴 캔버스 물건 글의 글자와 "…"를 chars에 더한다(이미 있는 글자는 빼고) */
function addCanvasChars(chars: string[], canvas: CanvasScene | undefined, zoom: number): string[] {
  if (!canvasTextPossible(canvas, zoom)) return chars;
  const seen = new Set(chars);
  const add = (text: string): void => {
    for (const ch of text) {
      if (seen.has(ch) || ch === '\n') continue;
      seen.add(ch);
      chars.push(ch);
    }
  };
  add(ELLIPSIS);
  for (const t of (canvas as CanvasScene).texts) if (t.size * zoom >= TEXT_CUTOFF_PX) add(t.text);
  return chars;
}

const scratch = new Float32Array(GLYPH_STRIDE);

interface Emitter {
  readonly out: GlyphSink;
  readonly atlas: GlyphAtlas;
  readonly fontPx: number;
  readonly radius: number;
}

/** 꾸밈 선(SPEC-STYLE-001 design.md §6.2): [선 비트, 글자 줄 세로 가운데에서 내린 거리(글자 크기 배)] — 밑줄, 취소선 */
const LINES = [
  [1, 0.42],
  [2, 0.05],
] as const;
/** 꾸밈 선 두께(글자 크기 배). 셰이더가 화면 1px 밑으로 줄이지 않는다(pipelines/glyph.ts) */
const LINE_WIDTH = 0.07;
/** 글리프 인스턴스 쪽 칸에 싣는 선 플래그 값(4 × 선 비트 4, 쪽 0) */
const LINE_PAGE = 16;

/**
 * 글자를 왼쪽 x부터 maxX 앞까지 놓는다. 아틀라스에 없는 글자는 자리만 비운다. 다음 글자 자리(x)를 돌려준다.
 * flags: 굵게 1·기울임 2(쪽 칸에 4배로 싣는다), lines: 밑줄 1·취소선 2(놓은 글자 줄의 시작~펜 끝에 선 인스턴스, SPEC-STYLE-001 §6.2)
 */
function pushText(
  e: Emitter,
  text: string,
  x: number,
  centerY: number,
  size: number,
  maxX: number,
  color: Rgb,
  role: GlyphRole,
  flags = 0,
  lines = 0,
): number {
  const scale = size / e.fontPx;
  let pen = x;
  for (const ch of text) {
    if (e.out.count >= MAX_GLYPHS) break;
    const entry = e.atlas.get(ch);
    const advance = entry ? entry.advance * scale : size * estimatedAdvance(ch);
    if (pen + advance > maxX + FIT_EPSILON) break;
    if (entry && !entry.empty) {
      scratch[0] = pen - e.radius * scale;
      scratch[1] = centerY - (entry.height / 2) * scale;
      scratch[2] = entry.width * scale;
      scratch[3] = entry.height * scale;
      scratch[4] = entry.u0;
      scratch[5] = entry.v0;
      scratch[6] = entry.u1;
      scratch[7] = entry.v1;
      scratch[8] = color[0];
      scratch[9] = color[1];
      scratch[10] = color[2];
      scratch[11] = entry.page + 4 * flags;
      e.out.push(scratch, role, size, ch);
    }
    pen += advance;
  }
  for (const [bit, down] of LINES) {
    if ((lines & bit) === 0 || pen <= x || e.out.count >= MAX_GLYPHS) continue;
    const width = size * LINE_WIDTH;
    scratch.fill(0);
    scratch[0] = x;
    scratch[1] = centerY + down * size - width / 2;
    scratch[2] = pen - x;
    scratch[3] = width;
    scratch[8] = color[0];
    scratch[9] = color[1];
    scratch[10] = color[2];
    scratch[11] = LINE_PAGE;
    e.out.push(scratch, 'decoration', size, '');
  }
  return pen;
}

/** 글자열 진행 폭(아틀라스에 없는 글자는 추정) — pushText가 펜을 옮기는 값과 같다 */
function advanceOf(e: Emitter, text: string, size: number): number {
  const scale = size / e.fontPx;
  let w = 0;
  for (const ch of text) {
    const entry = e.atlas.get(ch);
    w += entry ? entry.advance * scale : size * estimatedAdvance(ch);
  }
  return w;
}

/** 칸 가운데 cx에 가로 가운데를 맞춰 놓는다(UQ·NN). 칸 너비(20) 안에 드는 짧은 글자만 쓴다 */
function pushCentered(
  e: Emitter,
  text: string,
  cx: number,
  centerY: number,
  size: number,
  color: Rgb,
  role: GlyphRole,
  flags = 0,
  lines = 0,
): void {
  const w = advanceOf(e, text, size);
  pushText(e, text, cx - w / 2, centerY, size, cx + w / 2, color, role, flags, lines);
}

/**
 * 멀리 단계: 통째로 칠한 상자 가운데에 테이블 이름(주 이름) 하나를 화면 FAR_NAME_PX 크기로 놓는다.
 * 상자 너비·높이에 안 들어가면 글자를 줄이고, 화면 FAR_NAME_MIN_PX 밑으로 작아지면 그리지 않는다
 */
/**
 * 상자 높이만으로 이름이 화면 FAR_NAME_MIN_PX에 못 미치는지(글자 크기 상한 = 상자 높이 × 0.7). 이름 글자를 훑기 전에 거른다:
 * 전체 보기의 테이블 1만 개처럼 이름을 하나도 그리지 않는 화면에서 다시 만들기 비용을 줄인다
 */
const farBoxTooSmall = (h: number, zoom: number): boolean =>
  Math.min(FAR_NAME_PX, h * 0.7 * zoom) < FAR_NAME_MIN_PX;

function farNameSize(name: string, w: number, h: number, zoom: number): number {
  const room = w * 0.88;
  let size = Math.min(FAR_NAME_PX / zoom, h * 0.7);
  // 폭은 늘 추정값으로 잰다: 글자 지도의 실제 진행 폭을 쓰면 글자 모으기(만들기 전)와 그리기(만든 뒤)의 판정이 갈려
  // 글자를 만들지 않은 이름이 일부 글자만 그려진다(지나온 화면·컨텍스트 복원에 따라 결과가 달라짐)
  let width = 0;
  for (const ch of name) width += size * estimatedAdvance(ch);
  if (width > room) size *= room / width;
  return size * zoom < FAR_NAME_MIN_PX ? 0 : size;
}

function emitFarName(e: Emitter, data: RenderData, zoom: number, i: number): void {
  // 그리지 않는 테이블은 구간도 만들지 않는다(구간 없는 테이블의 부분 갱신은 끝에 새 구간을 붙인다, render-data/glyphs.ts).
  // 상자 높이는 필드에서 바로 읽어 거른다(전체 보기의 테이블 1만 개에서 사각형 객체를 만들지 않게)
  if (farBoxTooSmall(data.tables.h.array[i] as number, zoom)) return;
  const table = data.tableAt(i);
  if (!table) return;
  const { x, y, w, h } = data.tables.rect(i);
  const name = displayNames(table, data.view.names).primary;
  const size = farNameSize(name, w, h, zoom);
  if (size === 0) return;
  e.out.startTable(i);
  const left = x + (w - advanceOf(e, name, size)) / 2;
  pushText(e, name, left, y + h / 2, size, x + w, data.theme.tableHeaderText, 'header');
}

/**
 * 멀리 단계에서 실제로 그리는 것의 서명(순서 있는 32비트 해시): 이름을 그리는 테이블 칸과 제목을 그리는 그룹 칸.
 * 그리지 않는 작은 상자는 넣지 않는다: 전체 보기에서 화면 가장자리 테이블이 드나들어도 그리는 이름이 같으면 서명이 같다
 */
const signTable = (h: number, i: number): number => (Math.imul(h, 31) + i + 1) | 0;
const signGroup = (h: number, g: number): number => (Math.imul(h, 31) + g + 0x10000) | 0;

function farSignature(
  data: RenderData,
  view: ViewRect,
  visible: readonly number[],
  zoom: number,
): number {
  let h = 0;
  const boxW = data.tables.w.array;
  const boxH = data.tables.h.array;
  for (const i of visible) {
    const bh = boxH[i] as number;
    if (farBoxTooSmall(bh, zoom)) continue;
    const table = data.tableAt(i);
    if (!table) continue;
    const name = displayNames(table, data.view.names).primary;
    if (farNameSize(name, boxW[i] as number, bh, zoom) > 0) h = signTable(h, i);
  }
  for (const g of titledGroups(data, view, zoom)) h = signGroup(h, g.g);
  return h;
}

/** 멀리 단계에서 보이는 테이블 이름이나 그룹 제목이 하나라도 화면 FAR_NAME_MIN_PX에 닿을 수 있는지(상자 높이만 훑는다) */
function farTextPossible(data: RenderData, visible: readonly number[], zoom: number): boolean {
  if (data.groups.live > 0) return true;
  const h = data.tables.h.array;
  for (const i of visible) if (!farBoxTooSmall(h[i] as number, zoom)) return true;
  return false;
}

/** 화면과 겹치고 제목을 그리는 그룹 상자의 칸 번호·제목 글·자리 */
function titledGroups(
  data: RenderData,
  view: ViewRect,
  zoom: number,
): { g: number; name: string; at: GroupTitleLayout }[] {
  const out: { g: number; name: string; at: GroupTitleLayout }[] = [];
  const { groups } = data;
  for (let g = 0; g < groups.count; g++) {
    const at = data.groupAt(g) && data.titleLayout(g, zoom);
    if (!at) continue;
    const r = groups.rect(g);
    if (
      r.x + at.plate.x > view.maxX ||
      r.x + at.plate.x + at.plate.w < view.minX ||
      r.y + at.plate.y > view.maxY ||
      r.y + at.plate.y + at.plate.h < view.minY
    )
      continue;
    // 접힌 그룹은 "이름 · N"(SPEC-EDIT-001 design.md §2.1)
    out.push({ g, name: data.groupTitle(g), at });
  }
  return out;
}

/** 폭 max에 맞춘 글. 넘치면 끝을 "…"로 줄인다 */
function fitText(e: Emitter, text: string, size: number, max: number): string {
  if (advanceOf(e, text, size) <= max) return text;
  const chars = [...text];
  while (chars.length > 0 && advanceOf(e, `${chars.join('')}…`, size) > max) chars.pop();
  return chars.length > 0 ? `${chars.join('')}…` : '';
}

/**
 * 그룹 제목(테이블 칸 -1: 모든 테이블 아래 깊이). 글자색은 바탕 밝기로 고른다(밝으면 어두운 글자). 크기가 화면에 고정이라 배율이 바뀌면
 * 이 구간만 다시 낸다(createGlyphLayer). 그래서 칸 -1의 마지막 구간이어야 한다: 관계 라벨은 이보다 먼저 낸다.
 * 제목 자리·이름·바탕이 바뀌면 렌더링 데이터가 글리프 전체를 다시 만들게 한다(render-data/index.ts refreshGroup)
 */
function emitGroupTitles(e: Emitter, data: RenderData, zoom: number, view: ViewRect): void {
  e.out.startTable(-1);
  const { groups } = data;
  const titled = titledGroups(data, view, zoom);
  titled.forEach(({ g, name, at }, k) => {
    const { x, y } = groups.rect(g);
    // 나중에 그린 접힌 상자가 위를 덮으면 그 앞까지만 쓴다(글자는 모든 상자 위에 그려져 비친다)
    let room = at.room;
    for (const over of titled.slice(k + 1)) {
      if (!data.isFolded(over.g)) continue;
      const r = groups.rect(over.g);
      const { plate } = over.at;
      const left = r.x + plate.x - x - at.left;
      const apart = Math.abs(r.y + over.at.centerY - y - at.centerY);
      if (apart < (plate.h + at.size) / 2 && left < room && left + plate.w > 0) room = left;
    }
    const fill = groups.fill?.array[g] ?? 0;
    const light = 0.299 * ((fill >> 16) & 255) + 0.587 * ((fill >> 8) & 255) + 0.114 * (fill & 255);
    pushText(
      e,
      fitText(e, name, at.size, room),
      x + at.left,
      y + at.centerY,
      at.size,
      x + at.left + room,
      light > 140 ? TITLE_DARK : TITLE_LIGHT,
      'header',
    );
  });
}

/**
 * 테이블 칸 하나의 글리프를 낸다(design.md §3.3).
 * 중간 단계는 헤더 이름만(화면 9px 이상), 가까이 단계는 헤더 이름 + 화면 안 행마다(표시 순서) 이름, [물리명], 타입, UQ, NN, 기본값, 주석
 * — 보기 설정(이름 표시·항목별 보이기)을 따르고 내용 맞춤 칸 위치(table-size.ts, 시안 A2)에 놓는다(T-049·T-050·T-069).
 */
function emitTable(
  e: Emitter,
  data: RenderData,
  near: boolean,
  headerSize: number,
  view: ViewRect,
  i: number,
): void {
  const { out } = e;
  const { names } = data.view;
  const theme = data.theme;
  const table = data.tableAt(i);
  const layout = data.layoutAt(i);
  if (!table || !layout) return;
  const { x, y, w } = data.tables.rect(i);
  const right = x + w - ROW_LAYOUT.rightPadding / 2;
  out.startTable(i);
  // @MX:NOTE: [AUTO] 배지(결정 D-M3-1): 글리프 역할은 새로 두지 않고 'label'(상자 밖·위 표시 글자)을 쓴다. 줄 오른쪽 끝에 `●`를 놓고 그 줄 글자의 오른쪽 한계만 배지 앞 BADGE_GAP까지 줄인다.
  // 칸·표 크기(getCellRect·getElementRect, AC-TED-006)는 그대로이고, 배지 없는 줄은 한계가 Infinity라 그리기 자료가 같다(REQ-PLG2-012)
  /** 장식 배지를 그리고 그 줄 글자의 오른쪽 한계를 돌려준다. 배지가 없으면 Infinity */
  const badge = (n: number | undefined, cy: number, size: number): number => {
    if (!n) return Infinity;
    const left = right - advanceOf(e, BADGE_TEXT, size);
    pushText(e, BADGE_TEXT, left, cy, size, Infinity, paletteOf(theme).text[n - 1] as Rgb, 'label');
    return left - BADGE_GAP;
  };
  if (headerVisible(y, view)) {
    const h = displayNames(table, names);
    const cy = y + HEADER_HEIGHT / 2;
    const headerMax = near
      ? Math.min(right, badge(data.decorationOf(table.id)?.badge, cy, headerSize))
      : right;
    const end = pushText(
      e,
      h.primary,
      x + ROW_LAYOUT.headerLeft,
      cy,
      headerSize,
      headerMax,
      theme.tableHeaderText,
      'header',
    );
    if (h.secondary !== null) {
      const gap = ROW_LAYOUT.headerGap * (headerSize / TEXT_SIZE.header);
      pushText(
        e,
        h.secondary,
        end + gap,
        cy,
        headerSize,
        headerMax,
        theme.tableHeaderText,
        'header',
      );
    }
    // 영역 탭의 "바깥 관계 N"(SPEC-AREA-001 design.md §5.1): 상자 바깥 캔버스 위 글자라 관계 라벨과 같은 색·역할을 쓴다.
    // 이 테이블 구간 안이라 테이블을 옮기면 함께 옮겨지고, 그리기 호출은 늘지 않는다
    const marker = data.outsideMarker(table.id);
    if (marker) {
      const { text, rect } = marker;
      pushText(e, text, rect.x, cy, OUTSIDE_TEXT_SIZE, Infinity, theme.textPhysical, 'label');
    }
  }
  if (!near) return;
  // 칸(시안 A2, table-size.ts): 행 배치가 칸 순서 목록(표기 설정 columnOrder, T-075)대로 놓은 칸을 차례로 그린다.
  // 글자의 오른쪽 한계는 다음 칸 경계까지(cellLimits)
  const limit = cellLimits(layout);
  const placeholders = data.hasPlaceholders(i);
  layout.columns.forEach((column, c) => {
    if (!rowVisible(y, c, view)) return;
    const cy = y + HEADER_HEIGHT + c * ROW_HEIGHT + ROW_HEIGHT / 2;
    const n = displayNames(column, names);
    // 강조 줄의 글자색(SPEC-UI-003 design.md §4.6). 놓기 표시가 앞서는 행은 rowPaint가 null이라 기본색이다.
    // 꾸밈 바탕 줄(고른·커서 줄이 아님)은 같은 규칙에 바탕만 꾸밈 바탕을 넣는다(SPEC-STYLE-001 DS19, design.md §6.4)
    const paint = data.rowPaint(table.id, column.id);
    const style = column.style;
    // 플러그인 장식(design.md §6.2): 강조는 꾸밈 바탕이 없을 때만 그 팔레트 바탕, 배지는 줄 오른쪽 끝(행 종류 rowKinds와 같은 규칙)
    const decor = data.decorationOf(column.id);
    const fill = paletteNumber(style?.fill) || (decor?.highlight ?? 0);
    const clip = badge(decor?.badge, cy, COLUMN_TEXT);
    const lim = (v: number): number => Math.min(x + v, clip);
    const bg = paintedBackground(theme, paint, fill, column.primaryKey);
    const text = paint ? rowTextColors(theme)[paint] : fill > 0 ? rowText(theme, bg) : null;
    const faint = placeholders ? placeholderColor(theme, bg) : theme.textType;
    // 꾸밈 글자색: 줄의 모든 글자 줄과 표시. 칠한 바탕과 대비가 모자라면 그 칸의 기본색(REQ-STY-007). 자리표시는 꾸밈을 쓰지 않는다
    const ink = paletteNumber(style?.color);
    const own = ink > 0 ? (paletteOf(theme).text[ink - 1] as Rgb) : null;
    const tint = (base: Rgb, mark = false): Rgb => (own ? styledColor(own, bg, base, mark) : base);
    const flags = (style?.bold ? 1 : 0) | (style?.italic ? 2 : 0);
    const lines = (style?.underline ? 1 : 0) | (style?.strike ? 2 : 0);
    for (const cell of layout.cells) {
      const cx = x + cell.start;
      switch (cell.kind) {
        case 'name':
          pushText(
            e,
            n.primary,
            cx,
            cy,
            COLUMN_TEXT,
            lim(limit.primary),
            tint(theme.textLogical),
            'name',
            flags,
            lines,
          );
          break;
        case 'physical':
          if (n.secondary !== null) {
            pushText(
              e,
              n.secondary,
              cx,
              cy,
              COLUMN_TEXT,
              lim(limit.names),
              tint(theme.textPhysical),
              'physical',
              flags,
              lines,
            );
          }
          break;
        case 'type':
          pushText(
            e,
            data.typeText(column),
            cx,
            cy,
            TYPE_TEXT,
            lim(limit.type),
            tint(text?.type ?? theme.textType),
            'type',
            flags,
            lines,
          );
          break;
        // UQ·NN은 칸 가운데에 맞춰 놓아 세로로 줄을 맞춘다(AC-ENG-017 (4))
        case 'uq':
          if (column.unique === true) {
            pushCentered(
              e,
              UQ_TEXT,
              cx + ROW_LAYOUT.markHalf,
              cy,
              MARK_TEXT,
              tint(text?.uq ?? theme.markUq, true),
              'uq',
              flags,
              lines,
            );
          }
          break;
        case 'nn':
          if (!column.nullable) {
            pushCentered(
              e,
              NN_TEXT,
              cx + ROW_LAYOUT.markHalf,
              cy,
              MARK_TEXT,
              tint(text?.nn ?? theme.markNn, true),
              'nn',
              flags,
              lines,
            );
          } else if (placeholders) {
            pushCentered(e, PLACEHOLDER_TEXT, cx + ROW_LAYOUT.markHalf, cy, TYPE_TEXT, faint, 'nn');
          }
          break;
        case 'default':
          if (column.defaultValue !== undefined) {
            pushText(
              e,
              column.defaultValue,
              cx,
              cy,
              TYPE_TEXT,
              lim(limit.default),
              tint(theme.textPhysical),
              'default',
              flags,
              lines,
            );
          } else if (placeholders) {
            pushText(e, PLACEHOLDER_TEXT, cx, cy, TYPE_TEXT, lim(limit.default), faint, 'default');
          }
          break;
        case 'comment':
          if (column.comment !== undefined) {
            pushText(
              e,
              column.comment,
              cx,
              cy,
              TYPE_TEXT,
              lim(limit.comment),
              tint(theme.textPhysical),
              'comment',
              flags,
              lines,
            );
          } else if (placeholders) {
            pushText(e, PLACEHOLDER_TEXT, cx, cy, TYPE_TEXT, lim(limit.comment), faint, 'comment');
          }
          break;
        default:
          // 아이콘은 기호 아틀라스가 그린다(edges/symbol-layout.ts)
          break;
      }
    }
  });
}

/** 보이는 테이블의 글리프 인스턴스를 테이블 구간별로 통째로 다시 만든다 */
function emitGlyphs(
  e: Emitter,
  data: RenderData,
  near: boolean,
  zoom: number,
  key: string,
  view: ViewRect,
  visible: readonly number[],
  index?: LabelSearch,
  canvas?: CanvasScene,
  back?: Emitter & { readonly out: GlyphData },
): void {
  const out = data.glyphs;
  out.begin(Math.min(MAX_GLYPHS, visible.length * (near ? 64 : 12)));
  const headerSize = headerTextSize(zoom);
  const far = headerSize === 0;
  if (near) for (const s of labelledSlots(data, view, index)) emitLabel(e, data, view, s, index);
  emitGroupTitles(e, data, zoom, view);
  for (const i of visible) {
    if (far) emitFarName(e, data, zoom, i);
    else emitTable(e, data, near, headerSize, view, i);
  }
  // 캔버스 앞 층 물건 글: 모든 테이블 위 깊이(물건마다 칸 canvasSlot(depth))로 같은 글리프 호출에 들어간다(design.md §6.2)
  if (canvas && canvas.texts.length > 0) emitCanvasText(e, canvas, zoom, 'front');
  out.finish(key);
  // 뒤 층 물건 글은 따로 모아 선 층 첫머리에 그린다(뒤 층 물건 깊이로 시험, 렌더러가 그 뒤 깊이를 지운다)
  if (back && (back.out.count > 0 || canvas?.texts.some((t) => t.layer === 'back'))) {
    back.out.begin(0);
    if (canvas) emitCanvasText(back, canvas, zoom, 'back');
    back.out.finish(key);
  }
}

/** 화면과 그 둘레 화면 하나 안을 지나는 라벨 있는 관계 칸. 먼 라벨은 글자도 만들지 않는다 */
function labelledSlots(data: RenderData, view: ViewRect, index?: LabelSearch): number[] {
  if (!data.view.relationshipLabels || !index) return [];
  const margin = view.maxX - view.minX;
  return index.visibleEdges(view, false, margin).filter((s) => labelText(data.relationshipAt(s)));
}

/** 관계 칸 하나의 라벨 글리프(테이블 칸 -1: 모든 테이블 아래 깊이). 화면과 겹치지 않으면 내지 않는다 */
function emitLabel(
  e: Emitter,
  data: RenderData,
  view: ViewRect,
  slot: number,
  index?: LabelSearch,
): void {
  const b = index && relationshipLabel(data, slot, (text, size) => advanceOf(e, text, size), index);
  if (!b || b.x > view.maxX || b.x + b.w < view.minX || b.y > view.maxY || b.y + b.h < view.minY)
    return;
  e.out.startTable(labelRange(slot), -1);
  pushText(e, b.text, b.x, b.y + b.h / 2, LABEL_SIZE, b.x + b.w, data.theme.textPhysical, 'label');
}

// @MX:ANCHOR: [AUTO] 글리프 인스턴스 재구성 — 렌더러 프레임 함수가 매 프레임 부르고, 단위 시험·브라우저 시험(AC-ENG-005·006)이 이 결과를 읽는다
// @MX:REASON: 다시 만드는 프레임 규칙(design.md §2)과 글꼴 대기·예산(REQ-ENG-006)이 여기서 만난다. 규칙을 바꾸면 업로드 양(AC-ENG-002·007)과 대기 프레임 수가 함께 바뀐다
export function createGlyphLayer(
  data: RenderData,
  system: GlyphSystem,
  recorder?: GLRecorder,
  /** 캔버스 물건 장면(SPEC-CANVAS-001). 렌더러가 프레임 0단계에서 갱신한 뒤 update를 부른다 */
  canvas?: CanvasScene,
): GlyphLayer {
  const { atlas, generator, fonts, rasterizer } = system;
  const emitter: Emitter = {
    out: data.glyphs,
    atlas,
    fontPx: rasterizer.fontPx,
    radius: rasterizer.radius,
  };
  const batch = createGlyphBatch();
  const batchEmitter: Emitter = { ...emitter, out: batch };
  let lastBand: LodBand | null = null;
  let lastZoom = Number.NaN;
  /** 그룹 제목을 마지막으로 낸 배율(÷ 제목 배수) */
  let titleZoom = Number.NaN;
  let prevViewKey = '';
  /** 마지막으로 다시 만들 때 아직 못 만든 글자 수(글꼴 대기 중이면 보이는 글자 전부) */
  let left = 0;
  let generation = fonts.generation;
  /** 마지막으로 다시 만든 멀리 단계 화면의 보이는 테이블·그룹 서명(멀리 단계가 아니면 NaN) */
  let lastFarSignature = Number.NaN;
  // 캔버스 뒤 층 물건 글(같은 아틀라스, 따로 그리는 버퍼)
  const backGlyphs = createGlyphData();
  const backEmitter = { ...emitter, out: backGlyphs };
  /** 마지막으로 글을 만든 캔버스 장면 판(바뀌면 통째로 다시 만든다) */
  let canvasVersion = canvas?.version ?? 0;
  /** 지난 프레임에 라벨이 붙은 선이 움직였는가 */
  let labelsMoved = false;

  return {
    backGlyphs,
    update(frame) {
      const { plan, zoom, viewKey, view, visible, index } = frame;
      const glyphs = data.glyphs;
      const settled = viewKey === prevViewKey;
      prevViewKey = viewKey;
      const canvasChanged = canvas !== undefined && canvas.version !== canvasVersion;
      // 멀리 단계에서 그릴 이름·그룹 제목이 하나도 없으면(전체 보기의 아주 작은 상자) 글자 없는 단계처럼 비우고 테이블을 훑지 않는다
      if (
        plan.text === 'none' ||
        (plan.band === 'far' &&
          !farTextPossible(data, visible, zoom) &&
          !canvasTextPossible(canvas, zoom))
      ) {
        glyphs.takeStaleTables();
        if (glyphs.count > 0 || glyphs.stale || lastBand !== plan.band) {
          glyphs.begin(0);
          glyphs.finish(viewKey);
        }
        if (backGlyphs.count > 0) {
          backGlyphs.begin(0);
          backGlyphs.finish(viewKey);
        }
        canvasVersion = canvas?.version ?? 0;
        lastBand = plan.band;
        left = 0;
        return false;
      }
      // 중간 단계는 배율마다 헤더 글자 크기가 바뀌어 바로 다시 만든다. 멀리 단계 이름(화면 11px)은 화면 이동처럼 배율이 멈춘
      // 프레임에만 다시 만든다(확대·축소 중에는 이름이 월드와 함께 커지고 작아진다): 테이블이 많으면 매 프레임 다시 만들기가 비싸다
      let forced =
        canvasChanged ||
        glyphs.stale ||
        plan.band !== lastBand ||
        (plan.band === 'middle' && zoom !== lastZoom) ||
        (viewKey !== glyphs.key && settled);
      if (fonts.generation !== generation) {
        // 웹 글꼴이 대체 글꼴 뒤에 도착: 아틀라스를 비우고 보이는 글자를 웹 글꼴로 다시 만든다(design.md §4 흐름 3)
        generation = fonts.generation;
        atlas.clear();
        recorder?.recordAtlasClear();
        forced = true;
      }
      const font = fonts.font();
      const retry = left > 0 && font !== null;
      // 멀리 단계 이름·그룹 제목은 월드에 붙어 있고 크기는 배율만 따른다: 배율과 보이는 테이블·그룹이 같은 화면 이동이면
      // 다시 만들지 않고 열쇠만 바꾼다(전체 보기에서 옮길 때 테이블 1만 개를 다시 훑지 않게)
      if (
        plan.band === 'far' &&
        lastBand === 'far' &&
        zoom === lastZoom &&
        forced &&
        !canvasChanged &&
        !glyphs.stale &&
        !retry &&
        left === 0 &&
        fonts.generation === generation &&
        farSignature(data, view, visible, zoom) === lastFarSignature
      ) {
        glyphs.rekey(viewKey);
        forced = false;
      }
      // 그룹 제목은 화면 크기가 늘 같다: 확대·축소하는 동안에는 제목 구간만 바로 다시 낸다(글자는 다음 전체 다시 만들기가 채운다)
      if (!forced && !retry && zoom / data.titleScale !== titleZoom && data.groups.live > 0) {
        batch.begin();
        emitGroupTitles(batchEmitter, data, zoom, view);
        glyphs.replaceTable(-1, batch);
        titleZoom = zoom / data.titleScale;
      }
      // 선만 바뀐 관계: 움직이는 동안에는 그 라벨 구간만, 멈춘 다음 프레임에는 보이는 라벨 모두의 자리를 다시 정한다(다른 선을 피하는 자리라서).
      // 글자는 지난 전체 다시 만들기가 만들어 두었다
      let moving = false;
      if (!forced && !retry && plan.text === 'all') {
        const moved = glyphs.takeStaleLabels();
        moving = moved.length > 0;
        for (const slot of moving ? moved : labelsMoved ? labelledSlots(data, view, index) : []) {
          batch.begin();
          emitLabel(batchEmitter, data, view, slot, index);
          glyphs.replaceTable(labelRange(slot), batch);
        }
      }
      labelsMoved = moving;
      if (!forced && !retry && glyphs.hasStaleTables && font !== null) {
        // @MX:WARN: [AUTO] 부분 갱신에서도 markVisible은 화면의 모든 글자로 불러야 한다
        // @MX:REASON: 바뀐 테이블 글자만 보호하면 새 글자를 만들다 LRU가 바뀌지 않은 테이블이 쓰는 페이지를 비울 수 있고, 그 테이블 인스턴스는 다시 쓰지 않으므로 엉뚱한 글자가 그려진다
        // 데이터만 바뀐 프레임: 바뀐 테이블 구간만 다시 만든다(REQ-ENG-019). 보호·생성 대상은 화면의 모든 글자다
        const near = plan.text === 'all';
        const chars = addCanvasChars(
          collectChars(data, near, view, visible, zoom, plan.band === 'far', undefined, index),
          canvas,
          zoom,
        );
        atlas.markVisible(chars);
        left = generator.generate(chars, font).pending;
        const shown = new Set(visible);
        const headerSize = headerTextSize(zoom);
        for (const t of glyphs.takeStaleTables()) {
          if (!shown.has(t)) {
            glyphs.replaceTable(t, null);
            continue;
          }
          batch.begin();
          if (plan.band === 'far') emitFarName(batchEmitter, data, zoom, t);
          else emitTable(batchEmitter, data, near, headerSize, view, t);
          glyphs.replaceTable(t, batch);
        }
        return moving || left > 0 || viewKey !== glyphs.key;
      }
      if (!forced && !retry) {
        // 글꼴을 기다리는 중이면 대기 유지, 화면이 움직이는 중이면 멈춤 확인용 프레임 하나
        return moving || left > 0 || viewKey !== glyphs.key;
      }
      const near = plan.text === 'all';
      const signature = { value: Number.NaN };
      const chars = addCanvasChars(
        collectChars(data, near, view, visible, zoom, plan.band === 'far', signature, index),
        canvas,
        zoom,
      );
      atlas.markVisible(chars);
      left = font === null ? chars.length : generator.generate(chars, font).pending;
      emitGlyphs(emitter, data, near, zoom, viewKey, view, visible, index, canvas, backEmitter);
      canvasVersion = canvas?.version ?? 0;
      lastBand = plan.band;
      lastZoom = zoom;
      titleZoom = zoom / data.titleScale;
      lastFarSignature = plan.band === 'far' ? signature.value : NaN;
      return left > 0;
    },
  };
}
