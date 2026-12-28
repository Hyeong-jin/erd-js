// 테이블 드래그 세션 (SPEC-ENGINE-001 T-038, design.md §5·§6.1, REQ-ENG-013·007).
// 드래그 중에는 모델을 바꾸지 않고 렌더링 데이터의 이동 경로(render/move.ts)로 움직인 테이블만 옮긴다(부분 갱신, AC-ENG-007).
// 끝날 때 SPEC-CORE-001 명령 하나(updateTable 위치들의 batch)를 실행해 드래그 하나가 실행 취소 한 단계가 된다(plan.md §D, B2).
// 취소하면 렌더링 데이터를 시작 위치로 되돌리고 명령을 실행하지 않는다.
import type { Command, CommandResult, Store } from '../model/commands/types.js';
import type { CanvasLineEnd } from '../model/types.js';
import { setOwn } from '../model/own-property.js';
import { activeArea, visiblePosition } from '../render/area-position.js';
import { moveTables, type TableMove } from '../render/move.js';
import type { RenderData } from '../render/render-data/index.js';
import type { Rect } from '../render/render-data/tables.js';
import { boundsOfRects } from './viewport.js';

export interface DragSession {
  /** 실제로 움직이는 테이블(없는 테이블을 뺀 목록) */
  readonly tableIds: readonly string[];
  /** 함께 움직이는 캔버스 물건 ID */
  readonly objectIds: readonly string[];
  /** 시작할 때 움직이는 테이블들의 경계 상자(월드). 테이블이 없으면 null */
  readonly startBounds: Rect | null;
  /** 시작 위치에서 (dx, dy)만큼(월드) 옮긴다. 실제로 움직인 테이블 수 */
  moveBy(dx: number, dy: number): number;
  /**
   * 위치 명령 하나를 실행한다. 움직이지 않았거나 이미 끝났으면 null.
   * groupId를 주면 같은 명령(실행 취소 한 단계) 안에서 움직인 테이블 모두를 그 그룹에 넣는다(놓아 넣기, SPEC-EDIT-001 REQ-EDIT-006)
   */
  commit(groupId?: string): CommandResult | null;
  /** 시작 위치로 되돌린다(명령 없음) */
  cancel(): void;
}

interface Start {
  readonly tableId: string;
  readonly x: number;
  readonly y: number;
}

/** 함께 옮길 캔버스 물건의 시작 자리(SPEC-CANVAS-001 §4.5: 잠긴 물건은 넣지 않는다) */
export interface ObjectStart {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** 선(M6): 시작 끝 한 쌍. x·y는 0이고, 옮기면 자유 끝만 옮긴다(붙은 끝은 대상에 남는다) */
  readonly ends?: { readonly from: CanvasLineEnd; readonly to: CanvasLineEnd };
}

/** 선 끝 한 쌍을 (dx, dy)만큼 옮긴다(붙은 끝은 그대로) */
export function shiftLineEnds(
  ends: { readonly from: CanvasLineEnd; readonly to: CanvasLineEnd },
  dx: number,
  dy: number,
): { from: CanvasLineEnd; to: CanvasLineEnd } {
  const shift = (e: CanvasLineEnd): CanvasLineEnd =>
    'ref' in e ? e : { x: e.x + dx, y: e.y + dy };
  return { from: shift(ends.from), to: shift(ends.to) };
}

/**
 * 드래그를 시작한다. 시작 위치는 모델 위치(없으면 렌더링 데이터의 임시 자리)다.
 * objects를 주면 같은 명령(실행 취소 한 단계) 안에서 그 물건들도 옮긴다. 끄는 동안은 preview로 그릴 자리만 알린다(모델 그대로)
 */
export function startDrag(
  store: Store,
  data: RenderData,
  tableIds: readonly string[],
  objects: readonly ObjectStart[] = [],
  preview?: (moves: Map<string, { x: number; y: number }> | null) => void,
): DragSession {
  const schema = store.getSchema();
  const byId = new Map(schema.tables.map((t) => [t.id, t]));
  const area = activeArea(schema);
  const starts: Start[] = [];
  const rects: Rect[] = [];
  const boxes = new Set<string>();
  for (const id of tableIds) {
    const i = data.tables.indexOf(id);
    const table = byId.get(id);
    if (i < 0 || !table) continue;
    const r = data.tables.rect(i);
    // 보이는 자리(영역 탭이면 탭 자리, SPEC-AREA-001 design.md §3.2). 없으면 렌더링 데이터의 자동 자리
    const pos = visiblePosition(table, area) ?? { x: r.x, y: r.y };
    starts.push({ tableId: id, x: pos.x, y: pos.y });
    // 접힌 그룹의 숨은 소속 대신 그려진 제목 상자로 보조선을 맞춘다(SPEC-EDIT-001 REQ-EDIT-003)
    const box = data.collapsedGroupOf(id);
    if (box === null) rects.push({ x: pos.x, y: pos.y, w: r.w, h: r.h });
    else if (!boxes.has(box)) {
      boxes.add(box);
      rects.push(data.groups.rect(data.groups.indexOf(box)));
    }
  }
  let dx = 0;
  let dy = 0;
  let open = true;

  const objectAt = (o: ObjectStart, ox: number, oy: number) => ({
    x: Math.round(o.x + ox),
    y: Math.round(o.y + oy),
  });
  const place = (ox: number, oy: number): number => {
    const moved = moveTables(
      data,
      starts.map((s): TableMove => ({ tableId: s.tableId, x: s.x + ox, y: s.y + oy })),
    );
    if (objects.length === 0) return moved;
    preview?.(
      ox === 0 && oy === 0 ? null : new Map(objects.map((o) => [o.id, objectAt(o, ox, oy)])),
    );
    return moved + objects.length;
  };
  /** 물건 자리 명령(물건이 없으면 빈 목록) */
  const objectCommands = (): Command[] =>
    objects.map((o) => {
      const at = objectAt(o, dx, dy);
      const set = o.ends ? shiftLineEnds(o.ends, at.x, at.y) : at;
      return { type: 'updateCanvasObject', objectId: o.id, set };
    });

  return {
    tableIds: starts.map((s) => s.tableId),
    objectIds: objects.map((o) => o.id),
    startBounds: boundsOfRects(rects),
    moveBy(nx, ny) {
      if (!open) return 0;
      dx = nx;
      dy = ny;
      return place(dx, dy);
    },
    commit(groupId) {
      if (!open) return null;
      open = false;
      if (objects.length > 0) preview?.(null);
      if ((dx === 0 && dy === 0) || starts.length + objects.length === 0) return null;
      if (starts.length === 0) return store.execute({ type: 'batch', commands: objectCommands() });
      // 영역 탭이면 자리는 탭 자리(updateSubjectArea positions)로, 그룹 넣기만 updateTable로 같은 batch에 담는다(한 단계,
      // SPEC-AREA-001 design.md §3.3). 바탕 자리는 그대로다
      const area = activeArea(store.getSchema());
      if (area) {
        const members = new Set(area.tableIds);
        const positions = { ...area.positions };
        for (const s of starts)
          // 자기 속성으로 쓴다(테이블 이름이 __proto__여도, SPEC-AREA-001 감사 F1)
          if (members.has(s.tableId)) setOwn(positions, s.tableId, { x: s.x + dx, y: s.y + dy });
        const commands: Command[] = [
          { type: 'updateSubjectArea', subjectAreaId: area.id, set: { positions } },
        ];
        if (groupId)
          for (const s of starts)
            commands.push({ type: 'updateTable', tableId: s.tableId, set: { groupId } });
        commands.push(...objectCommands());
        return store.execute({ type: 'batch', commands });
      }
      const commands: Command[] = starts.map((s) => ({
        type: 'updateTable',
        tableId: s.tableId,
        set: { position: { x: s.x + dx, y: s.y + dy }, ...(groupId ? { groupId } : {}) },
      }));
      commands.push(...objectCommands());
      return store.execute({ type: 'batch', commands });
    },
    cancel() {
      if (!open) return;
      open = false;
      place(0, 0);
      if (objects.length > 0) preview?.(null);
    },
  };
}
