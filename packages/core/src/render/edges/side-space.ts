// 옆면 공간과 통로 배정 (SPEC-ENGINE-001 T-077, design.md §3.4 "옆면 공간과 통로 배정"·"통로 간격", D-17).
// 옆면 공간 = 테이블 하나의 한 옆면 바깥, 그 옆면에서 거리를 재는 세로 통로들이 놓이는 곳. 줄기마다 통로 기준이 공간 하나를 정한다:
//  - 부모 옆면 기준(마주 보기 — 넓은 틈·좁은 틈 모두, 부모가 더 바깥이거나 같은 ㄷ자, 자기 참조) → 부모의 나가는 쪽 옆면 공간
//  - 더 바깥인 자식의 옆면 기준(자식이 더 바깥인 ㄷ자) → 그 자식의 같은 쪽 옆면 공간
// 공간마다 자리(칸)를 순번 열쇠 (1) 그 옆면 테이블 쪽 도킹 행 (2) 실선 먼저 (3) 부모 옆면 기준 먼저 (4) 상대 테이블 ID (5) 가장 작은 관계 ID
// (코드 포인트 순)로 늘어놓고, 통로 거리 o(0) = need(0), o(r) = max(o(r − 1) + 8, need(r))를 준다. 열쇠에 위치 값이 없으므로 공간에 드는
// 자리가 같으면 순번도 같다(이력 없음). 좁은 틈 줄기도 부모 옆면 공간에서 마주 보기 자리를 그대로 차지한다(좁은 틈 판정이 바뀌어도
// 그 공간의 다른 통로가 움직이지 않음). 순수 계산만 둔다(REQ-ENG-024).
import { NOTATION } from '../notation.config.js';
import type { Rect } from '../render-data/tables.js';
import { facingSide, loopSide, type DockSide } from './route.js';

/** 관계 하나의 공간 배정 입력 */
export interface SpaceInput {
  readonly id: string;
  readonly parentTableId: string;
  readonly childTableId: string;
  /** 부모 도킹 행 키(테이블#컬럼) */
  readonly parentDock: string;
  readonly p: Rect;
  readonly c: Rect;
  /** 부모·자식 도킹 행의 표시 순서 번호(접혀 헤더에 붙어도 그 컬럼의 번호) */
  readonly parentRow: number;
  readonly childRow: number;
  /** 자식 쪽 최소 길이 c(자식 끝 거리 + 12) */
  readonly childMin: number;
  /** 비식별 관계(점선) */
  readonly dashed: boolean;
  /** 그 표기법의 부모 쪽 통로 기본 거리 */
  readonly laneBase: number;
  /** 옆면 고정으로 정한 ㄷ자·자기 참조의 나가는 쪽(SPEC-REL-001 design.md §10.3). 없으면 자동 */
  readonly loop?: DockSide | undefined;
}

/** 관계 하나가 든 옆면 공간과 자리 */
export interface SpaceEntry {
  readonly id: string;
  /** 옆면 공간 키: `테이블 ID|옆면(1 오른쪽, -1 왼쪽)` */
  readonly space: string;
  /** 자리 열쇠: 같은 값이면 한 자리(한 통로)를 쓴다. 줄기 열쇠와 같고, 마주 보기는 좁은 틈이어도 부모 옆면 기준 열쇠다 */
  readonly slot: string;
  /** 기준 옆면 x */
  readonly refX: number;
  /** 이 관계가 요구하는 통로 거리 */
  readonly need: number;
  /** 순번 열쇠 (1) 그 옆면 테이블 쪽 도킹 행 */
  readonly row: number;
  readonly dashed: boolean;
  /** 순번 열쇠 (3) 더 바깥인 자식의 옆면 기준(아니면 부모 옆면 기준) */
  readonly childRef: boolean;
  /** 순번 열쇠 (4) 상대 테이블 ID(자기 참조는 자기 ID) */
  readonly counterpart: string;
}

/** 자리 하나의 순번과 통로 거리 */
export interface SlotLane {
  readonly slot: string;
  readonly rank: number;
  readonly offset: number;
}

/** 줄기 열쇠(= 자리 열쇠): 부모 도킹 행 | 나가는 쪽 | 선 모양 | 통로 기준 */
export const slotKey = (parentDock: string, side: 1 | -1, dashed: boolean, ref: string): string =>
  `${parentDock}|${side}|${dashed ? 'd' : 's'}|${ref}`;

/** 관계가 든 옆면 공간과 그 관계의 need(design.md §3.4 "필요 거리 need") */
export function classifySpace(r: SpaceInput): SpaceEntry {
  const common = { id: r.id, dashed: r.dashed };
  if (r.parentTableId === r.childTableId) {
    // 자기 참조: 오른쪽 옆면(옆면 고정이면 그 쪽), 두 끝 모두 기준 옆면에 붙어 d = 0
    const s = r.loop ?? 1;
    return {
      ...common,
      space: `${r.parentTableId}|${s}`,
      slot: slotKey(r.parentDock, s, r.dashed, 'p'),
      refX: s === 1 ? r.p.x + r.p.w : r.p.x,
      need: Math.max(r.laneBase, r.childMin),
      row: r.parentRow,
      childRef: false,
      counterpart: r.parentTableId,
    };
  }
  const facing = facingSide(r.p, r.c);
  if (facing !== null) {
    // 마주 보기: 자식 끝은 틈 건너편이라 넣지 않는다(좁은 틈 판정이 맡음)
    return {
      ...common,
      space: `${r.parentTableId}|${facing}`,
      slot: slotKey(r.parentDock, facing, r.dashed, 'p'),
      refX: facing === 1 ? r.p.x + r.p.w : r.p.x,
      need: r.laneBase,
      row: r.parentRow,
      childRef: false,
      counterpart: r.childTableId,
    };
  }
  // ㄷ자: 기준 옆면은 더 바깥 옆면(같으면 부모). d = 그 끝이 붙은 옆면에서 기준 옆면까지
  const side = r.loop ?? loopSide(r.p, r.c);
  const pEdge = side === 1 ? r.p.x + r.p.w : r.p.x;
  const cEdge = side === 1 ? r.c.x + r.c.w : r.c.x;
  const parentOuter = side === 1 ? pEdge >= cEdge : pEdge <= cEdge;
  const refX = parentOuter ? pEdge : cEdge;
  const need = Math.max(r.laneBase - Math.abs(refX - pEdge), r.childMin - Math.abs(refX - cEdge));
  return parentOuter
    ? {
        ...common,
        space: `${r.parentTableId}|${side}`,
        slot: slotKey(r.parentDock, side, r.dashed, 'p'),
        refX,
        need,
        row: r.parentRow,
        childRef: false,
        counterpart: r.childTableId,
      }
    : {
        ...common,
        space: `${r.childTableId}|${side}`,
        slot: slotKey(r.parentDock, side, r.dashed, `c:${r.childTableId}`),
        refX,
        need,
        row: r.childRow,
        childRef: true,
        counterpart: r.parentTableId,
      };
}

/** 문자열을 코드 포인트 순으로 비교한다(UTF-16 코드 단위 순이 아님) */
export function compareCodePoints(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  const n = Math.min(x.length, y.length);
  for (let k = 0; k < n; k++) {
    const d =
      ((x[k] as string).codePointAt(0) as number) - ((y[k] as string).codePointAt(0) as number);
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

interface Slot {
  readonly slot: string;
  row: number;
  readonly dashed: boolean;
  readonly childRef: boolean;
  counterpart: string;
  minId: string;
  need: number;
}

// @MX:ANCHOR: [AUTO] 옆면 공간 통로 배정 — 렌더링 데이터의 경로 쓰기(처음 만들기, 드래그, 관계 추가·삭제, 보기 변경)가 모두 거친다
// @MX:REASON: 순번 열쇠에 위치 값을 넣거나 좁은 틈 줄기의 자리를 빼면 같은 모델이 다른 그림을 내고 부분 갱신 범위(REQ-ENG-007)가 이웃 밖으로 번진다(D-17)
/** 한 옆면 공간에 든 관계들의 자리마다 순번과 통로 거리 */
export function allocateSpace(entries: readonly SpaceEntry[]): Map<string, SlotLane> {
  const slots = new Map<string, Slot>();
  for (const e of entries) {
    const s = slots.get(e.slot);
    if (!s) {
      slots.set(e.slot, {
        slot: e.slot,
        row: e.row,
        dashed: e.dashed,
        childRef: e.childRef,
        counterpart: e.counterpart,
        minId: e.id,
        need: e.need,
      });
      continue;
    }
    s.row = Math.min(s.row, e.row);
    if (compareCodePoints(e.counterpart, s.counterpart) < 0) s.counterpart = e.counterpart;
    if (compareCodePoints(e.id, s.minId) < 0) s.minId = e.id;
    s.need = Math.max(s.need, e.need);
  }
  const ordered = [...slots.values()].sort(
    (a, b) =>
      a.row - b.row ||
      Number(a.dashed) - Number(b.dashed) ||
      Number(a.childRef) - Number(b.childRef) ||
      compareCodePoints(a.counterpart, b.counterpart) ||
      compareCodePoints(a.minId, b.minId) ||
      compareCodePoints(a.slot, b.slot),
  );
  const out = new Map<string, SlotLane>();
  let o = 0;
  ordered.forEach((s, rank) => {
    o = rank === 0 ? s.need : Math.max(o + NOTATION.laneSpacing, s.need);
    out.set(s.slot, { slot: s.slot, rank, offset: o });
  });
  return out;
}
