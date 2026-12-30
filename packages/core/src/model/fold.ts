// 접기·펴기의 한 곳. 테이블·그룹의 collapsed가 기본값("전체" 탭)이고, 주제 영역은 기본값과 다른 것만 따로 적는다.
// 그리기·편집·내장 UI·CLI가 모두 이 규칙으로 읽고 쓴다. 순수 계산만 둔다.
import type { Command } from './commands/types.js';
import { getOwn, setOwn } from './own-property.js';
import type { Schema, SubjectArea } from './types.js';

export type FoldKind = 'table' | 'group';

interface Foldable {
  readonly id: string;
  readonly collapsed?: boolean;
}

const FIELD = { table: 'collapsedTables', group: 'collapsedGroups' } as const;

/** 지금 탭(활성 주제 영역). "전체"이거나 그 ID의 영역이 모델에 없으면 undefined */
export function activeArea(schema: Schema): SubjectArea | undefined {
  const id = schema.view?.subjectAreaId;
  return id === undefined ? undefined : schema.subjectAreas.find((a) => a.id === id);
}

/** 그 탭(영역, 없으면 "전체")에서 접혀 있는가 */
export function isFolded(kind: FoldKind, item: Foldable, area: SubjectArea | undefined): boolean {
  return getOwn(area?.[FIELD[kind]], item.id) ?? item.collapsed === true;
}

/** 지금 탭에서 접혀 있는가 */
export const isFoldedNow = (schema: Schema, kind: FoldKind, item: Foldable): boolean =>
  isFolded(kind, item, activeArea(schema));

/** 접힘이 기본값과 다른 요소의 사본. 같은 요소에는 늘 같은 객체를 돌려준다(그리기가 객체로 바뀜을 가린다) */
const copies = new WeakMap<object, object>();

/** 그 탭에서 보이는 접힘을 collapsed에 담은 요소. 기본값과 같으면 받은 객체 그대로다 */
export function foldedAs<T extends Foldable>(
  kind: FoldKind,
  item: T,
  area: SubjectArea | undefined,
): T {
  const collapsed = isFolded(kind, item, area);
  if (collapsed === (item.collapsed === true)) return item;
  let copy = copies.get(item) as T | undefined;
  if (!copy) copies.set(item, (copy = { ...item, collapsed }));
  return copy;
}

// @MX:ANCHOR: [AUTO] 접기·펴기 명령 — 테이블 머리 단추, 그룹 삼각형, 메뉴, 속성 패널, 검색이 부른다
// @MX:REASON: collapsed를 바로 바꾸면 따로 적지 않은 영역 탭도 함께 접힌다. 기본값을 바꿀 때 그 영역들에 지금 상태를 적어 두어야 탭끼리 영향이 없다
/** 지금 탭에서만 접거나 펴는 명령. 다른 탭의 보이는 상태는 그대로다. 영역에는 기본값과 다를 때만 적는다 */
export function foldCommand(
  schema: Schema,
  kind: FoldKind,
  id: string,
  collapsed: boolean,
): Command {
  const items: readonly Foldable[] = kind === 'table' ? schema.tables : schema.groups;
  const item = items.find((e) => e.id === id) ?? { id };
  const field = FIELD[kind];
  const write = (area: SubjectArea, value: boolean, base: boolean): Command => {
    const map = { ...area[field] };
    if (value === base) Reflect.deleteProperty(map, id);
    else setOwn(map, id, value);
    return { type: 'updateSubjectArea', subjectAreaId: area.id, set: { [field]: map } };
  };
  const active = activeArea(schema);
  if (active) return write(active, collapsed, item.collapsed === true);
  const set = { collapsed: collapsed || undefined };
  const base: Command =
    kind === 'table'
      ? { type: 'updateTable', tableId: id, set }
      : { type: 'updateGroup', groupId: id, set };
  const members = new Set(
    schema.tables.filter((t) => (kind === 'table' ? t.id : t.groupId) === id).map((t) => t.id),
  );
  const others = schema.subjectAreas.flatMap((area) => {
    if (!area.tableIds.some((tableId) => members.has(tableId))) return [];
    const shown = isFolded(kind, item, area);
    const written = getOwn(area[field], id) !== undefined;
    return written === (shown !== collapsed) ? [] : [write(area, shown, collapsed)];
  });
  return others.length === 0 ? base : { type: 'batch', commands: [base, ...others] };
}
