// 선 끝 규칙과 연쇄 (SPEC-CANVAS-001 design.md §3·D5, REQ-CAN-006, M6).
// 붙은 끝은 선의 탭에서 보이는 테이블·메모·도형만 가리킨다. 대상이 사라지거나(지우기) 탭에서 안 보이게 되면(영역에서 빠짐, 탭 옮김)
// 그 끝을 같은 명령 단계 안에서 자유 끝으로 바꾼다. 자유 끝의 점 = 바꾸기 직전에 그린 끝점(render/canvas-geometry.ts 같은 식).
import { lineSegment, type TargetBox } from '../../render/canvas-geometry.js';
import { isLineObject, lineEndRef, lineTargetVisible, sameLineEnds } from '../canvas-objects.js';
import type { CanvasLineEnd, CanvasLineObject, Schema } from '../types.js';
import { reject } from './context.js';
import type { CommandContext } from './context.js';

/** 렌더 값이 없을 때 테이블 외곽 어림 크기(월드 px) */
const FALLBACK_TABLE = { w: 200, h: 40 };

/** 모델 값만으로 본 대상 외곽(헤드리스 어림). 메모·도형은 정확하고, 테이블은 자리 + 어림 크기 */
export function modelBox(schema: Schema, id: string, area: string | undefined): TargetBox | null {
  const object = schema.canvasObjects?.find((o) => o.id === id);
  if (object) {
    if (object.kind !== 'note' && object.kind !== 'shape') return null;
    const shape = object.kind === 'shape' ? (object.shape ?? 'rect') : 'rect';
    return { x: object.x, y: object.y, w: object.w, h: object.h ?? 0, shape };
  }
  const table = schema.tables.find((t) => t.id === id);
  if (!table) return null;
  const tab = area === undefined ? undefined : schema.subjectAreas.find((a) => a.id === area);
  const pos =
    (tab?.positions && Object.hasOwn(tab.positions, id) ? tab.positions[id] : undefined) ??
    table.position;
  return { x: pos?.x ?? 0, y: pos?.y ?? 0, ...FALLBACK_TABLE, shape: 'rect' };
}

const round = (v: number): number => Math.round(v * 100) / 100 || 0;

/**
 * 선의 붙은 끝 가운데 free(ref)가 참인 것을 지금 그린 끝점의 자유 끝으로 바꾼 끝 한 쌍. 바꿀 끝이 없으면 null.
 * 두 끝이 같은 점이 되면(겹친 대상) 끝을 1px 비켜 모델 규칙(두 끝은 다르다)을 지킨다
 */
export function freedLineEnds(
  line: CanvasLineObject,
  free: (ref: string) => boolean,
  boxOf: (id: string) => TargetBox | null,
): { from: CanvasLineEnd; to: CanvasLineEnd } | null {
  const keys = (['from', 'to'] as const).filter((key) => {
    const ref = lineEndRef(line[key]);
    return ref !== null && free(ref);
  });
  if (keys.length === 0) return null;
  const seg = lineSegment(line, boxOf);
  const next: Record<'from' | 'to', CanvasLineEnd> = { from: line.from, to: line.to };
  for (const key of keys) {
    const x = seg ? (key === 'from' ? seg.x0 : seg.x1) : 0;
    const y = seg ? (key === 'from' ? seg.y0 : seg.y1) : 0;
    next[key] = { x: round(x), y: round(y) };
  }
  if (sameLineEnds(next.from, next.to) && 'x' in next.to)
    next.to = { x: next.to.x + 1, y: next.to.y };
  return next;
}

/**
 * pick이 참인 붙은 끝을 자유 끝으로 바꾼다. 지금(바꾸기 전) 상태로 그린 끝점을 쓰므로, 대상을 지우거나 옮기기 전에 부른다
 */
export function detachLineEnds(
  ctx: CommandContext,
  pick: (line: CanvasLineObject, ref: string) => boolean,
): void {
  const schema = ctx.schema;
  for (const line of schema.canvasObjects ?? []) {
    if (!isLineObject(line)) continue;
    const boxOf = (id: string): TargetBox | null =>
      ctx.drawnBox?.(id, line.area) ?? modelBox(schema, id, line.area);
    const next = freedLineEnds(line, (ref) => pick(line, ref), boxOf);
    if (next === null) continue;
    for (const key of ['from', 'to'] as const) {
      if (next[key] !== line[key]) ctx.set({ kind: 'canvasObject', id: line.id }, key, next[key]);
    }
  }
}

/** 선의 붙은 끝이 그 탭에서 보이는 테이블·메모·도형인지 본다. 아니면 거부 */
export function requireLineTargets(ctx: CommandContext, line: CanvasLineObject): void {
  for (const key of ['from', 'to'] as const) {
    const ref = lineEndRef(line[key]);
    if (ref === null || ref === line.id) {
      if (ref === line.id) reject('INVALID_VALUE', 'A line cannot attach to itself');
      continue;
    }
    if (!lineTargetVisible(ctx.schema, line.area, ref)) {
      reject('INVALID_VALUE', `Line end "${ref}" is not a visible table, note, or shape`);
    }
  }
}
