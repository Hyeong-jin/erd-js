// 기호 배치 (SPEC-ENGINE-001 T-025·T-070·T-071·T-072·T-093, design.md §3.3·§3.4·§3.6, design-direction.md §3·§6, REQ-ENG-008).
// 보이는 관계마다 양 끝의 카디널리티 기호와 줄기 갈림점을 끝 기호 선 부품(render-data/markers.ts, M9 T-093)으로, 도킹 노치(가까이) 또는
// 행 막대 끝 표시(중간)를 표 층 기호로, 보이는 테이블마다 PK 열쇠·FK 사슬(가까이, T-070)을 표 층 기호로 만든다.
// 끝 기호 선 칸은 관계마다 고정 12칸(부모 끝 3, 자식 끝 7, 갈림점 2)이고 쓰지 않는 칸은 빈 칸이다(드래그 중 부품 수가 바뀌어도 뒤 칸이
// 밀리지 않음). 끝 기호는 경로가 어디서 꺾이든 옆면에서 곧게 그리고, 왼쪽 옆면 끝의 IDEF1X 글자는 뒤집지 않고 옮기기만 한다(D-21).
import type { Notation } from '../../model/types.js';
import type { Rgb } from '../colors.js';
import { LINEAGE_ACTIVE_WIDTH, LINEAGE_DIM_ALPHA } from '../lineage.js';
import {
  EDGE_SNAP,
  deviceSpan,
  deviceWidth,
  discDiameter,
  scaledWidth,
  snapWorld,
  type LineGrid,
} from '../line-rule.js';
import type { LodPlan } from '../lod.js';
import { NOTATION } from '../notation.js';
import { paintedBackground, paletteNumber, paletteOf, styledColor } from '../palette.js';
import {
  EDGE_STYLE_ACTIVE,
  EDGE_STYLE_DIM,
  EDGE_STYLE_HOVER,
  EDGE_STYLE_SELECTED,
} from '../render-data/edges.js';
import type { RenderData } from '../render-data/index.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../render-data/index.js';
import { ROW_KIND_FK, ROW_KIND_PK } from '../render-data/rows.js';
import type { EdgeEnd, Junction } from '../render-data/index.js';
import type { SymbolInstance } from '../render-data/symbols.js';
import { endMarkerKind, markerParts, placeParts } from './marker-shapes.js';
import type { SymbolAtlas, SymbolKind } from './symbol-atlas.js';

/** 관계마다 고정해 둔 갈림점 자리 수(관계가 지나는 통로 위 점은 부모·자식 도킹 높이 둘, render-data junctionsOf) */
export const JUNCTION_SLOTS_PER_EDGE = 2;
/** 관계 끝마다 고정해 둔 끝 기호 선 칸(부모 끝 IE 막대·원 최대 3, 자식 끝 IDEF1X 점 + 글자 P 6 = 7) */
const END_SLOTS = { parent: 3, child: 7 } as const;
/** 관계 하나의 끝 기호 선 칸 수(부모 끝 3 + 자식 끝 7 + 갈림점 2, design.md §3.4 "끝 기호 그리기") */
export const MARKER_SLOTS_PER_EDGE = END_SLOTS.parent + END_SLOTS.child + JUNCTION_SLOTS_PER_EDGE;

/** 행 막대(중간 단계) 오른쪽 끝 위치 = 테이블 너비 × 0.7, 왼쪽 시작 = 8 (pipelines/row.ts와 같은 값) */
const BAR_END = 0.7;
const BAR_START = 8;
/**
 * 아이콘 칸 안에서 행 세로 가운데에 맞추는 y(design.md §3.6): 열쇠는 자기 경계 상자의 가운데, 사슬은 8.
 * 열쇠(docs/pk-icon.svg를 2/3로 줄임) 경계 상자 = 고리 위 끝(7.25 − 4.4 − 1.15)부터 몸통 아래 끝(20.5 + 1.15)까지 × 2/3
 */
const KEY_TOP = ((7.25 - 4.4 - 1.15) * 2) / 3;
const KEY_BOTTOM = ((20.5 + 1.15) * 2) / 3;
const ICON_ANCHOR_Y = { key: (KEY_TOP + KEY_BOTTOM) / 2, chain: 8 } as const;

function pushSprite(
  data: RenderData,
  atlas: SymbolAtlas,
  kind: SymbolKind,
  owner: string,
  role: SymbolInstance['role'],
  x: number,
  centerY: number,
  color: Rgb,
  slot: number,
  anchorY?: number,
): void {
  const s = atlas.sprite(kind);
  const y = centerY - (anchorY ?? s.height / 2);
  data.symbols.push(
    { kind, owner, role, x, y, w: s.width, h: s.height, color },
    s.u0,
    s.v0,
    s.u1,
    s.v1,
    slot,
  );
}

// @MX:NOTE: [AUTO] 노치 장치 px 사각형(SPEC-VIEW-001 design.md §5.2, AC-VIEW-018 (가)): 테이블 테두리의 가장 바깥 장치 픽셀에서 안쪽으로
// 시작해(테두리 바깥으로 번지지 않음) 폭 deviceWidth(3 × 배율, rx), 높이는 도킹 행 세로 중심의 장치 px 구간. DPR 1·정수 화면에서는 예전 월드
// 사각형(옆면 안쪽 3 × 6)과 같다(symbol-atlas.test, AC-VIEW-019). 아틀라스는 반 텍셀 안쪽을 읽어 이웃 기호가 번지지 않게 한다.
// 테두리 픽셀 판정은 table-box.ts와 같은 snapCss 격자(경계에서 1/128 장치 px 바깥까지 테두리)
/**
 * 옆면 테두리의 바깥 경계(장치 px 정수, 화면 왼쪽 위 기준): 테이블 상자 셰이더가 칠하는 테두리 가장 바깥 픽셀
 * (오른쪽 옆면 floor(e − 0.5), 왼쪽 옆면 ceil(e − 0.5), snapCss 격자 1/128)의 바깥 쪽 가장자리
 */
function borderEdge(end: EdgeEnd, g: LineGrid): number {
  const e = (end.x - g.x) * g.zoom * g.rx;
  return end.side === 1
    ? Math.floor(e - 0.5 + 0.5 / EDGE_SNAP) + 1
    : Math.ceil(e - 0.5 - 0.5 / EDGE_SNAP);
}

/** 화면 격자에 맞춘 노치 기호 하나를 더한다 */
function pushNotch(
  data: RenderData,
  atlas: SymbolAtlas,
  owner: string,
  role: 'parent' | 'child',
  end: EdgeEnd,
  color: Rgb,
  slot: number,
  g: LineGrid,
): void {
  const s = atlas.sprite('notch');
  const kx = g.zoom * g.rx;
  const ky = g.zoom * g.ry;
  const w = deviceWidth(3 * g.zoom, g.rx);
  // 테두리 바깥 경계에서 안쪽으로 w 장치 px
  const edge = borderEdge(end, g);
  const x0 = end.side === 1 ? edge - w : edge;
  const span = deviceSpan((end.y - g.y) * g.zoom, deviceWidth(s.height * g.zoom, g.ry), g.ry);
  const t = 0.5 / atlas.size;
  data.symbols.push(
    {
      kind: 'notch',
      owner,
      role,
      x: g.x + x0 / kx,
      y: g.y + span.start / ky,
      w: w / kx,
      h: (span.end - span.start) / ky,
      color,
    },
    s.u0 + t,
    s.v0 + t,
    s.u1 - t,
    s.v1 - t,
    slot,
  );
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/**
 * 갈림점 색(design.md §3.4 "계보 조명과 줄기"): 그 점을 지나는 관계에 강조 관계가 있으면 강조색, 모두 흐린 관계면 rel.junction을
 * 40% 불투명도로(캔버스 색과 섞어 불투명하게 칠함 — 기호 인스턴스에는 불투명도 성분이 없다), 아니면 rel.junction
 */
function junctionColor(data: RenderData, junction: Junction): Rgb {
  let dim = 0;
  for (const id of junction.relationships) {
    const bits = data.edges.farStyle.array[data.edges.slotOf(id)] as number;
    if ((bits & EDGE_STYLE_ACTIVE) !== 0) return data.theme.relActive;
    if ((bits & EDGE_STYLE_DIM) !== 0) dim++;
  }
  const { relJunction, canvasBg } = data.theme;
  return dim > 0 && dim === junction.relationships.length
    ? mix(canvasBg, relJunction, LINEAGE_DIM_ALPHA)
    : relJunction;
}

// @MX:NOTE: [AUTO] 노치 색 — 부모 쪽 금색(key.pk), 자식 쪽 초록(key.fk) (design-direction.md §6, REQ-ENG-008). 끝 기호는 관계선 색
/**
 * 기호 인스턴스와 끝 기호 선 부품을 다시 만든다. edgeSlots는 보이는 관계 칸(오름차순), tables는 보이는 테이블 칸(오름차순).
 * 같은 열쇠(key)로 이미 만들었으면 아무것도 하지 않는다.
 */
export function layoutSymbols(
  data: RenderData,
  atlas: SymbolAtlas,
  plan: LodPlan,
  notation: Notation,
  edgeSlots: readonly number[],
  tables: readonly number[],
  key: string,
  grid?: LineGrid,
): void {
  const { symbols, markers } = data;
  if (symbols.key === key) return;
  symbols.begin();
  markers.begin();
  // 선 규칙(SPEC-VIEW-001 design.md §5.1): 화면 격자가 있으면 끝 기호 기준점·‖ 막대·연결점 원을 관계선 보통 굵기의 그려진 중심에 맞춘다
  const baseX = grid ? deviceWidth(grid.edge, grid.rx) : 0;
  const baseY = grid ? deviceWidth(grid.edge, grid.ry) : 0;
  const snapX = (x: number, w: number): number =>
    grid ? snapWorld(x, grid.x, grid.zoom, grid.rx, w) : x;
  const snapY = (y: number, w: number): number =>
    grid ? snapWorld(y, grid.y, grid.zoom, grid.ry, w) : y;
  if (plan.endMarkers || plan.notches || plan.rows === 'bars') {
    for (const slot of edgeSlots) {
      const rel = data.relationshipAt(slot);
      const ends = data.edgeEnds(slot);
      if (!rel || !ends) continue;
      // 끝 기호 색·굵기는 관계선을 따른다(2026-11-21): 선택·호버·계보 강조면 강조색, 선택이면 획 두 배(선택선과 같음)
      const bits = data.edges.farStyle.array[slot] as number;
      const lit = (bits & (EDGE_STYLE_ACTIVE | EDGE_STYLE_SELECTED | EDGE_STYLE_HOVER)) !== 0;
      const endColor = lit ? data.theme.relActive : data.theme.relLine;
      const bold = (bits & EDGE_STYLE_SELECTED) !== 0;
      // 계보 밖(흐림)이고 강조가 아니면 관계선처럼 흐리게(2026-11-21)
      const dim = !lit && (bits & EDGE_STYLE_DIM) !== 0;
      // 계보 강조(선택 아님)는 관계선처럼 획 × LINEAGE_ACTIVE_WIDTH
      const thick = !bold && (bits & EDGE_STYLE_ACTIVE) !== 0;
      // ‖ 막대 획 굵기(장치 px): 끝 기호 획과 같은 배수(marker.ts)
      const strokeScale = bold ? 2 : thick ? LINEAGE_ACTIVE_WIDTH : 1;
      const strokeX = scaledWidth(baseX, strokeScale);
      for (const role of ['parent', 'child'] as const) {
        const end = ends[role];
        const right = end.side === 1;
        if (plan.endMarkers) {
          const cardinality = role === 'parent' ? rel.parentCardinality : rel.childCardinality;
          // 합친 선의 방향·카디널리티가 엇갈린 끝은 기호를 그리지 않는다(SPEC-EDIT-001 design.md §3.3)
          const kind = end.bare ? undefined : endMarkerKind(notation, role, cardinality);
          const parts = kind ? markerParts(kind) : [];
          const shapes = placeParts(parts, snapX(end.x, baseX), snapY(end.y, baseY), end.side);
          if (grid) {
            parts.forEach((p, k) => {
              const s = shapes[k];
              if (p.part === 'bar' && s?.type === 'line' && s.x0 === s.x1) {
                const x = snapX(s.x0, strokeX);
                shapes[k] = { ...s, x0: x, x1: x };
              } else if (p.part === 'bar' && s?.type === 'line' && s.y0 === s.y1) {
                const y = snapY(s.y0, scaledWidth(baseY, strokeScale));
                shapes[k] = { ...s, y0: y, y1: y };
              }
            });
          }
          for (let k = 0; k < END_SLOTS[role]; k++) {
            const shape = shapes[k];
            const part = parts[k]?.part;
            if (shape && part) {
              markers.push({
                relationshipId: rel.id,
                role,
                part,
                shape,
                color: endColor,
                ...(bold ? { bold } : {}),
                ...(dim ? { dim } : {}),
                ...(thick ? { lit: true } : {}),
              });
            } else markers.pushEmpty();
          }
        }
        // 접힌 그룹 제목 상자 끝에는 도킹 노치·막대 끝 표시가 없다(design.md §3.2)
        // 네 변에 나눠 붙인 끝은 컬럼 행에 붙은 것이 아니라 역시 없다
        if (end.group !== undefined || data.view.relationshipSides) continue;
        const color = role === 'parent' ? data.theme.keyPk : data.theme.keyFk;
        // 노치·막대 끝 표시는 붙은 테이블의 층에 든다(M9 design.md §3.1)
        const tableSlot = data.tables.indexOf(
          role === 'parent' ? rel.parentTableId : rel.childTableId,
        );
        if (plan.notches && grid) {
          pushNotch(data, atlas, rel.id, role, end, color, tableSlot, grid);
        } else if (plan.notches) {
          // 테두리 안쪽 3px, 도킹 행 세로 중심
          pushSprite(
            data,
            atlas,
            'notch',
            rel.id,
            role,
            right ? end.x - 3 : end.x,
            end.y,
            color,
            tableSlot,
          );
        } else if (plan.rows === 'bars') {
          // 중간 단계: 노치 대신 도킹 행 막대 끝 표시
          const t = data.tables.rect(tableSlot);
          const x = right ? t.x + t.w * BAR_END : t.x + BAR_START - 3;
          pushSprite(data, atlas, 'bar-end', rel.id, role, x, end.y, color, tableSlot);
        }
      }
      // 갈림점(가까이): 관계마다 자리 2칸을 고정해 두고 없으면(중간 단계 포함) 빈 칸으로 채운다
      if (plan.endMarkers) {
        const owned = plan.junctions ? data.junctionsOf(slot) : [];
        for (let k = 0; k < JUNCTION_SLOTS_PER_EDGE; k++) {
          const j = owned[k];
          if (j) {
            markers.push({
              relationshipId: rel.id,
              role: 'junction',
              part: 'junction',
              shape: grid
                ? {
                    type: 'disc',
                    cx: snapX(j.x, baseX),
                    cy: snapY(j.y, baseY),
                    r:
                      discDiameter(NOTATION.junctionDiameter, grid.zoom, grid.rx, grid.edge) /
                      (2 * grid.zoom * grid.rx),
                  }
                : { type: 'disc', cx: j.x, cy: j.y, r: NOTATION.junctionDiameter / 2 },
              color: junctionColor(data, j),
            });
          } else markers.pushEmpty();
        }
      }
    }
  }
  // 아이콘(T-070): FK 컬럼이면 PK 영역 안이라도 사슬, FK가 아닌 PK면 열쇠, 둘 다 아니면 없음(PF 아이콘 없음, design.md §3.3.1).
  // 키 표시 항목을 숨기면(보기 설정 visibleFields에 'pk' 없음) 아이콘도 그리지 않는다(T-049)
  if (plan.keyIcons && data.view.fields.pk) {
    const { rows } = data;
    for (const i of tables) {
      const table = data.tableAt(i);
      const range = rows.rangeOf(i);
      const columns = data.rowColumns(i);
      // 아이콘 칸 자리는 행 배치(칸 순서 목록, T-075)가 정한다
      const iconX = data.layoutAt(i)?.iconX ?? null;
      if (!table || !range || iconX === null) continue;
      const r = data.tables.rect(i);
      for (let j = 0; j < range.length; j++) {
        const kind = rows.kind.array[range.start + j] as number;
        const column = columns[j];
        if (!column) continue;
        const icon = kind & ROW_KIND_FK ? 'chain' : kind & ROW_KIND_PK ? 'key' : null;
        if (icon === null) continue;
        const cy = r.y + HEADER_HEIGHT + j * ROW_HEIGHT + ROW_HEIGHT / 2;
        const keyColor = icon === 'key' ? data.theme.keyPk : data.theme.keyFk;
        // 꾸밈 글자색(SPEC-STYLE-001 design.md §6.4): 칠한 바탕과 3:1(비트텍스트 표시) 미만이면 기본 아이콘 색
        const ink = paletteNumber(column.style?.color);
        const color =
          ink > 0
            ? styledColor(
                paletteOf(data.theme).text[ink - 1] as Rgb,
                paintedBackground(
                  data.theme,
                  data.rowPaint(table.id, column.id),
                  paletteNumber(column.style?.fill),
                  column.primaryKey,
                ),
                keyColor,
                true,
              )
            : keyColor;
        pushSprite(
          data,
          atlas,
          icon,
          column.id,
          'column',
          r.x + iconX,
          cy,
          color,
          i,
          ICON_ANCHOR_Y[icon],
        );
      }
    }
  }
  symbols.finish(key);
  markers.finish(key);
}
