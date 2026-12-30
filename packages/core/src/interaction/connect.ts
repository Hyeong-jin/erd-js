// 관계 만들기 드래그 (SPEC-ENGINE-001 T-040, design.md §6.1, REQ-ENG-014; SPEC-REL-001 M2 REQ-REL-011·013, design.md §9.1·§9.2·§9.4).
// 컬럼 행 구역: 왼쪽 가장자리에서 HANDLE_INSET_PX 다음 HANDLE_ZONE_PX는 손잡이(순서 변경, reorder.ts), 나머지는 본문(테이블 드래그).
// 연결 손잡이는 테이블마다 좌우 하나씩, 높이 가운데의 바깥 상자다(2026-12-22 사용자 결정: 끌기 시작한 컬럼은 결과에 영향이 없어 행마다 두지 않는다).
// 포인터가 올라간 테이블과 고른 테이블 하나에만 있고, 보이는 상자만 눌린다(멀리 단계·읽기 전용에는 없음).
// 놓은 곳의 뜻(connectCommand): 끌기 시작한 테이블이 부모, 관계 종류는 관계 잇기 도구에서 고른 것(SPEC-CANVAS-001 K31,
// 기본 비식별 parentCardinality 'one', childCardinality 'zeroOrMany').
//  - 컬럼 행이고 부모 키(PK)가 1컬럼이면 그 컬럼을 자식 컬럼으로 고른다(childColumnIds). 그 컬럼을 쓸 수 없으면(타입 다름, 자식 PK 등)
//    테이블에 놓은 것과 같다(관계 잇기 도구로 컬럼을 누른 것과 같은 결과, 2026-12-22 사용자 결정).
//  - 헤더·본문·접힌 테이블이거나 부모 키가 2컬럼 이상이면 관계 만들기 규칙(REQ-CORE-013).
//  - 원본 테이블에 놓으면 원본 테이블을 벗어났다 돌아온 경우에만 자기 참조다. 벗어나지 않았으면 아무것도 하지 않는다.
import type { Command } from '../model/commands/types.js';
import {
  isManyEnd,
  precheckChildColumns,
  type ChildColumnRejection,
} from '../model/relationship-columns.js';
import type { ChildCardinality, ParentCardinality, Schema } from '../model/types.js';
import {
  facingSide,
  loopSide,
  routeFacing,
  routeLoop,
  type TableSide,
} from '../render/edges/route.js';
import type { Segment } from '../render/render-data/edges.js';
import type { Rect } from '../render/render-data/tables.js';

// @MX:NOTE: [AUTO] 연결 손잡이 상자 28×28 CSS px(REQ-REL-011의 24×24 이상)와 옆면에서 띄우는 거리. 배율과 무관하다
export const CONNECT_HANDLE_PX = 28;
export const CONNECT_GAP_PX = -9;
/** 옆면에서 손잡이 바깥 끝까지에 여유 4를 더한 띠: 이 안에서는 손잡이가 사라지지 않고, 원본 테이블을 벗어난 것도 아니다 */
export const CONNECT_BAND_PX = CONNECT_GAP_PX + CONNECT_HANDLE_PX + 4;
/** 손잡이에 머물면 펼치는 관계 종류 부채꼴: 손잡이 중심에서 아이콘 중심까지의 거리와 위아래 간격(CSS px) */
export const FAN_RADIUS_PX = 88;
export const FAN_STEP_PX = 28;
/** 부채꼴 아이콘 상자의 크기(CSS px) */
export const FAN_CHIP = { w: 46, h: 26 } as const;
/** 손잡이에 이만큼 머물러야 펼친다(스쳐 지나갈 때는 펼치지 않게, ms) */
export const FAN_DELAY_MS = 120;
export const HANDLE_INSET_PX = 12;
export const HANDLE_ZONE_PX = 12;
export const MIN_ZONE_TABLE_PX = 48;
/** 놓을 컬럼 행 스냅 거리(CSS px, design.md §9.4) */
export const CONNECT_SNAP_PX = 24;

/** 컬럼 행 안의 구역. rect는 테이블 칸(월드), worldX는 누른 점의 월드 x */
export function columnZone(rect: Rect, worldX: number, zoom: number): 'handle' | 'body' {
  const sx = (worldX - rect.x) * zoom - HANDLE_INSET_PX;
  return rect.w * zoom >= MIN_ZONE_TABLE_PX && sx >= 0 && sx < HANDLE_ZONE_PX ? 'handle' : 'body';
}

/** 손잡이의 세로 중심: 구간 top~bottom 가운데 화면(viewTop~viewBottom)에 보이는 부분의 가운데. 다 밖이면 구간의 가운데 */
export function connectCenterY(
  top: number,
  bottom: number,
  viewTop: number,
  viewBottom: number,
): number {
  const a = Math.max(top, viewTop);
  const b = Math.min(bottom, viewBottom);
  return a < b ? (a + b) / 2 : (top + bottom) / 2;
}

/** 테이블 한쪽 옆면(1 오른쪽, -1 왼쪽) 연결 손잡이 상자(월드). 화면에서 28×28이고 3분의 1이 테이블에 겹친다, 세로 중심 centerY */
export function connectHandleRect(rect: Rect, centerY: number, side: 1 | -1, zoom: number): Rect {
  const size = CONNECT_HANDLE_PX / zoom;
  const gap = CONNECT_GAP_PX / zoom;
  const x = side === 1 ? rect.x + rect.w + gap : rect.x - gap - size;
  return { x, y: centerY - size / 2, w: size, h: size };
}

/**
 * 미리보기 경로(SPEC-REL-001 design.md §9.3): 관계선과 같은 순수 경로 함수에 통로 x = 부모 옆면 ± laneBase를 넣은 3선분 이하.
 * 마주 보기는 통로가 틈의 가운데를 넘지 않게 줄이고, ㄷ자는 더 튀어나온 옆면 바깥으로 돈다. 줄기 묶기·옆면 공간 배정은 부르지 않는다
 */
export function previewRoute(
  p: Rect,
  c: Rect,
  parentY: number,
  childY: number,
  base: number,
): Segment[] {
  const facing = facingSide(p, c);
  if (facing === null) {
    const side = loopSide(p, c);
    const lane = side === 1 ? Math.max(p.x + p.w, c.x + c.w) + base : Math.min(p.x, c.x) - base;
    return routeLoop(p, c, parentY, childY, side, lane).segments;
  }
  const px = facing === 1 ? p.x + p.w : p.x;
  const cx = facing === 1 ? c.x : c.x + c.w;
  const lane = px + facing * Math.min(base, Math.abs(cx - px) / 2);
  return routeFacing(p, c, parentY, childY, facing, lane).segments;
}

/** 연결 드래그를 놓는 곳: 스냅한 컬럼 행, 또는 테이블(헤더·본문·접힌 테이블) */
export type ConnectDrop =
  | { readonly kind: 'row'; readonly tableId: string; readonly columnId: string }
  | { readonly kind: 'table'; readonly tableId: string };

/**
 * 놓기 전 거부 이유. 자식 컬럼 사전 검사(precheckChildColumns)의 이유, 또는 재연결 부모 끝의 "새 부모에 PK 없음"(noKey)·
 * 식별 관계를 자기 참조로 만드는 재연결(identifyingSelf). 문장은 명령 계층의 거부 문장과 같다
 */
export type DropRejection =
  ChildColumnRejection | { readonly kind: 'noKey' | 'identifyingSelf'; readonly message: string };

/** 놓았을 때 낼 명령. 명령이 없으면 null이고, 사전 검사가 거부했으면 그 이유가 rejection에 있다 */
export interface ConnectPlan {
  readonly command: Command | null;
  readonly rejection: DropRejection | null;
}

const NONE: ConnectPlan = { command: null, rejection: null };

/** 관계 잇기 도구가 만들 관계의 종류(SPEC-CANVAS-001 K31): 식별 여부와 부모·자식 카디널리티 */
export interface ConnectPresetValue {
  readonly identifying: boolean;
  readonly parentCardinality: ParentCardinality;
  readonly childCardinality: ChildCardinality;
}

// @MX:NOTE: [AUTO] 관계 잇기 종류 일곱(부모 : 자식, K31, 다대다는 2026-12-31 사용자 요청). 차례가 곧 고르기 메뉴의 차례이고 첫 종류가 기본(예전 고정 값 one / zeroOrMany 비식별)이다
export const CONNECT_PRESETS = {
  oneToMany: { identifying: false, parentCardinality: 'one', childCardinality: 'zeroOrMany' },
  oneToOneOrMany: { identifying: false, parentCardinality: 'one', childCardinality: 'oneOrMany' },
  oneToOne: { identifying: false, parentCardinality: 'one', childCardinality: 'one' },
  oneToZeroOrOne: { identifying: false, parentCardinality: 'one', childCardinality: 'zeroOrOne' },
  identifying: { identifying: true, parentCardinality: 'one', childCardinality: 'zeroOrMany' },
  optionalToMany: {
    identifying: false,
    parentCardinality: 'zeroOrOne',
    childCardinality: 'zeroOrMany',
  },
  manyToMany: {
    identifying: false,
    parentCardinality: 'zeroOrMany',
    childCardinality: 'zeroOrMany',
  },
} as const satisfies Record<string, ConnectPresetValue>;

export type ConnectPreset = keyof typeof CONNECT_PRESETS;

export const DEFAULT_CONNECT_PRESET: ConnectPreset = 'oneToMany';

/** 부채꼴 아이콘 중심의 손잡이 중심 기준 자리(오른쪽 손잡이). 모두 반지름 위에 있고 위에서 아래로 같은 간격이다 */
export function fanOffsets(): { preset: ConnectPreset; x: number; y: number }[] {
  const names = Object.keys(CONNECT_PRESETS) as ConnectPreset[];
  return names.map((preset, k) => {
    const y = (k - (names.length - 1) / 2) * FAN_STEP_PX;
    return { preset, x: Math.sqrt(FAN_RADIUS_PX ** 2 - y ** 2), y };
  });
}

/** 이름이 종류 가운데 하나인가 */
export function isConnectPreset(name: unknown): name is ConnectPreset {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(CONNECT_PRESETS, name);
}

// @MX:ANCHOR: [AUTO] 연결 드래그를 놓는 곳의 뜻 — 놓기(connectEnd), 놓기 전 행 표시·이유 문구(스냅 대상이 바뀔 때), 시험이 같은 함수를 쓴다
// @MX:REASON: 놓기 전 표시와 놓았을 때의 명령이 다르게 판정하면 놓을 수 있다고 보인 곳에서 명령이 거부된다(REQ-REL-013 "the same precheck as the command")
/**
 * 연결 드래그를 drop에 놓았을 때의 명령. left는 포인터가 원본 테이블(손잡이 띠 포함)을 한 번이라도 벗어났는가.
 * 사전 검사(precheckChildColumns)는 관계 만들기 명령이 쓰는 함수 그대로다. preset은 만들 관계의 종류(K31, 없으면 첫 종류)이고,
 * 식별 종류의 자기 참조는 명령 계층과 같은 문장으로 놓기 전에 거부한다
 */
export function connectCommand(
  schema: Schema,
  sourceTableId: string,
  drop: ConnectDrop | null,
  left: boolean,
  preset: ConnectPresetValue = CONNECT_PRESETS[DEFAULT_CONNECT_PRESET],
): ConnectPlan {
  if (!drop) return NONE;
  const self = drop.tableId === sourceTableId;
  if (self && !left) return NONE;
  const parent = schema.tables.find((t) => t.id === sourceTableId);
  const child = schema.tables.find((t) => t.id === drop.tableId);
  if (!parent || !child) return NONE;
  if (self && preset.identifying) {
    const message = `A self-relationship of table "${parent.id}" cannot be identifying`;
    return { command: null, rejection: { kind: 'identifyingSelf', message } };
  }
  const relationship = {
    parentTableId: parent.id,
    childTableId: child.id,
    identifying: preset.identifying,
    parentCardinality: preset.parentCardinality,
    childCardinality: preset.childCardinality,
  };
  const key = parent.columns.filter((c) => c.primaryKey);
  const byRule: ConnectPlan = {
    command: { type: 'addRelationship', relationship: { ...relationship } },
    rejection: null,
  };
  if (drop.kind === 'table' || key.length !== 1 || isManyEnd(preset.parentCardinality))
    return byRule;
  const rejection = precheckChildColumns({
    parentColumns: key,
    child,
    choices: [drop.columnId],
    selfReference: self,
    identifying: preset.identifying,
  });
  // 고른 컬럼을 FK로 쓸 수 없으면 거부하지 않고 관계 만들기 규칙으로 새 FK 컬럼을 만든다
  if (rejection) return byRule;
  return {
    command: {
      type: 'addRelationship',
      relationship: { ...relationship, childColumnIds: [drop.columnId] },
    },
    rejection: null,
  };
}

// ── 재연결 손잡이 (SPEC-REL-001 REQ-REL-015, design.md §9.2·§9.4) ──────────

/** 재연결 손잡이 가운데가 옆면에서 끝 기호 끝보다 더 나간 거리(월드 px, design.md §9.2) */
export const RECONNECT_HANDLE_GAP = 4;
/** 재연결·통로 손잡이의 판정 영역(CSS px) */
export const RECONNECT_HANDLE_PX = 24;

/**
 * 관계 한쪽 끝의 재연결 손잡이 판정 사각형(월드, 화면 24×24). (x, y)는 그 끝이 붙은 점, side는 붙은 옆면(1 오른쪽, -1 왼쪽),
 * distance는 끝 기호가 옆면에서 끝나는 거리다
 */
export function reconnectHandleRect(
  x: number,
  y: number,
  side: TableSide,
  distance: number,
  zoom: number,
): Rect {
  const half = RECONNECT_HANDLE_PX / 2 / zoom;
  const out = Math.sign(side) * (distance + RECONNECT_HANDLE_GAP);
  const [cx, cy] = Math.abs(side) === 2 ? [x, y + out] : [x + out, y];
  return { x: cx - half, y: cy - half, w: 2 * half, h: 2 * half };
}

// @MX:ANCHOR: [AUTO] 재연결 손잡이를 놓는 곳의 뜻 — 놓기(connectEnd), 놓기 전 행 표시·이유 문구, 시험이 같은 함수를 쓴다
// @MX:REASON: 놓기 전 표시와 놓았을 때의 명령이 다르게 판정하면 놓을 수 있다고 보인 곳에서 명령이 거부된다. 자식 끝 사전 검사는 명령과 같은 precheckChildColumns다
/**
 * 재연결 손잡이를 drop에 놓았을 때의 명령(REQ-REL-015). 자식 끝: 컬럼 행이고 부모 키가 1컬럼이면 그 컬럼 하나를 고르고(사전 검사),
 * 아니면 관계 만들기 규칙. 부모 끝: 테이블 어디에 놓아도 새 부모 PK이고 놓은 컬럼은 쓰지 않는다(대체 키는 범위 밖). 지금 끝의 테이블에 놓으면 명령이 없다
 */
export function reconnectCommand(
  schema: Schema,
  relationshipId: string,
  end: 'parent' | 'child',
  drop: ConnectDrop | null,
): ConnectPlan {
  const rel = schema.relationships.find((r) => r.id === relationshipId);
  if (!drop || !rel) return NONE;
  if (drop.tableId === (end === 'child' ? rel.childTableId : rel.parentTableId)) return NONE;
  const target = schema.tables.find((t) => t.id === drop.tableId);
  if (!target) return NONE;
  const command = {
    type: 'reconnectRelationship',
    id: rel.id,
    end,
    tableId: target.id,
  } as const;
  const other = end === 'child' ? rel.parentTableId : rel.childTableId;
  if (rel.identifying && target.id === other) {
    const message = `A self-relationship of table "${target.id}" cannot be identifying`;
    return { command: null, rejection: { kind: 'identifyingSelf', message } };
  }
  if (end === 'parent') {
    if (rel.parentColumnIds.length === 0 || target.columns.some((c) => c.primaryKey))
      return { command, rejection: null };
    const message = `Table "${target.id}" has no primary key to reference`;
    return { command: null, rejection: { kind: 'noKey', message } };
  }
  const parent = schema.tables.find((t) => t.id === rel.parentTableId);
  const key = rel.parentColumnIds.flatMap((id) => parent?.columns.find((c) => c.id === id) ?? []);
  if (drop.kind === 'table' || key.length !== 1) return { command, rejection: null };
  const rejection = precheckChildColumns({
    parentColumns: key,
    child: target,
    choices: [drop.columnId],
    selfReference: target.id === rel.parentTableId,
    identifying: rel.identifying,
  });
  if (rejection) return { command: null, rejection };
  return { command: { ...command, columnIds: [drop.columnId] }, rejection: null };
}
