// 선택 (SPEC-ENGINE-001 T-037, design.md §6.1·§8.1, REQ-ENG-013·021).
// 선택은 요소 목록이고 선택한 순서를 지킨다(getSelection, 거부 이유 위치의 "선택 순서가 가장 이른 요소"가 쓴다).
// 클릭: 누를 때 그 요소만(이미 선택했으면 유지해 여럿을 끌 수 있게), 끌지 않고 놓으면 그 요소만.
// Shift 클릭: 없으면 끝에 더하고, 있으면 뺀다. 빈 곳 클릭: 선택 해제(Shift면 그대로). 영역 선택: 결과로 바꾸거나(Shift) 더한다.
// 선택은 엔진 상태이며 모델을 바꾸지 않는다.
import type { PointerTarget } from './state-machine.js';

export type SelectedElement =
  | { readonly kind: 'table'; readonly id: string }
  /** 컬럼 ID는 테이블 안에서만 고유할 수 있어 테이블 ID를 함께 둔다 */
  | { readonly kind: 'column'; readonly id: string; readonly tableId: string }
  | { readonly kind: 'relationship'; readonly id: string }
  | { readonly kind: 'group'; readonly id: string }
  /** 캔버스 물건(메모·도형·글자, SPEC-CANVAS-001 §4) */
  | { readonly kind: 'canvasObject'; readonly id: string };

export interface Selection {
  /** 바뀔 때마다 는다 */
  readonly version: number;
  /** 선택한 순서의 사본 */
  items(): SelectedElement[];
  /** 선택한 요소 ID(선택한 순서) — 공개 API getSelection */
  ids(): string[];
  has(element: SelectedElement): boolean;
  /** 아래 변경 함수는 실제로 바뀌었을 때만 true */
  replace(elements: readonly SelectedElement[]): boolean;
  /** 없는 요소만 끝에 더한다 */
  add(elements: readonly SelectedElement[]): boolean;
  remove(element: SelectedElement): boolean;
  clear(): boolean;
  /** keep이 거짓인 요소를 뺀다(지운 요소 정리) */
  retain(keep: (element: SelectedElement) => boolean): boolean;
}

const keyOf = (e: SelectedElement): string =>
  e.kind === 'column' ? `column:${e.tableId}:${e.id}` : `${e.kind}:${e.id}`;

export function createSelection(): Selection {
  let list: SelectedElement[] = [];
  let keys = new Set<string>();
  let version = 0;

  const set = (next: SelectedElement[]): boolean => {
    const same =
      next.length === list.length &&
      next.every((e, i) => keyOf(e) === keyOf(list[i] as SelectedElement));
    if (same) return false;
    list = next;
    keys = new Set(next.map(keyOf));
    version++;
    return true;
  };

  const unique = (elements: readonly SelectedElement[], seen: Set<string>): SelectedElement[] => {
    const out: SelectedElement[] = [];
    for (const e of elements) {
      const k = keyOf(e);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(e);
    }
    return out;
  };

  return {
    get version() {
      return version;
    },
    items: () => [...list],
    ids: () => list.map((e) => e.id),
    has: (e) => keys.has(keyOf(e)),
    replace: (elements) => set(unique(elements, new Set())),
    add: (elements) => set([...list, ...unique(elements, new Set(keys))]),
    remove(e) {
      const k = keyOf(e);
      return keys.has(k) && set(list.filter((x) => keyOf(x) !== k));
    },
    clear: () => set([]),
    retain: (keep) => set(list.filter(keep)),
  };
}

/** 포인터 대상 → 선택 요소. 빈 곳은 null, 컬럼 행은 그 컬럼 */
export function elementOfTarget(target: PointerTarget): SelectedElement | null {
  switch (target.kind) {
    case 'empty':
      return null;
    case 'table':
    case 'connect':
      return { kind: 'table', id: target.tableId };
    case 'column':
      return { kind: 'column', id: target.columnId, tableId: target.tableId };
    case 'relationship':
    case 'reconnect':
      return { kind: 'relationship', id: target.relationshipId };
    case 'group':
      return { kind: 'group', id: target.groupId };
    case 'canvasObject':
    case 'canvasHandle':
      return { kind: 'canvasObject', id: target.objectId };
  }
}

/**
 * 요소를 누를 때의 선택. 이미 선택한 요소면 그대로 둔다(여럿 끌기). 아니면 Shift는 더하고, 아니면 그 요소만.
 * 누를 때 새로 더했는가를 돌려준다(Shift 클릭이 놓을 때 빼야 하는지 판단).
 */
export function applyPress(
  selection: Selection,
  element: SelectedElement,
  shift: boolean,
): boolean {
  if (selection.has(element)) return false;
  if (shift) selection.add([element]);
  else selection.replace([element]);
  return true;
}

/** 끌지 않고 놓았을 때의 선택. element가 null이면 빈 곳 클릭 */
export function applyClick(
  selection: Selection,
  element: SelectedElement | null,
  shift: boolean,
  addedOnPress: boolean,
): void {
  if (element === null) {
    if (!shift) selection.clear();
    return;
  }
  if (!shift) selection.replace([element]);
  else if (!addedOnPress) selection.remove(element);
}

/** 영역 선택 결과(테이블 ID) 반영 */
export function applyMarquee(
  selection: Selection,
  tableIds: readonly string[],
  additive: boolean,
): void {
  const elements = tableIds.map((id): SelectedElement => ({ kind: 'table', id }));
  if (additive) selection.add(elements);
  else selection.replace(elements);
}
