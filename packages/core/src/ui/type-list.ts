// 타입 칸 편집기의 타입 목록 (SPEC-UI-003 design.md §6.4, REQ-TED-012, 가정 A1). 입력칸은 콤보 상자, 아래 목록 상자에 논리 타입 17개.
// 친 글자가 없으면 모두 보이고 지금 논리 타입을 강조한다. 글자를 치면 그 글자(앞뒤 공백 뺀 대문자)를 포함하는 항목만, 첫 항목 강조.
// 강조 항목을 고르면 논리 타입을 쓰고 인자 규칙은 속성 패널 논리 타입 선택기와 같다(SPEC-DB-001 U-41). 맞는 항목이 없으면 친 글자 그대로.
// 대상 DB가 있고 이름 보기가 물리·둘 다면 "DDL: <물리 타입>" 줄(재정의가 있으면 안내 문구와 재정의 값)을 둔다. 모델 physicalTypes는 고치지 않는다.
import { physicalTypeText } from '../dialects/index.js';
import type { ColumnPatch } from '../model/commands/types.js';
import { interpretColumnType, LOGICAL_TYPES, type DatabaseId } from '../model/data-types.js';
import { el, uniqueDomId } from './dom.js';
import type { UiLabels } from './labels.js';
import type { Column } from './model.js';

export interface TypeList {
  /** 목록 묶음(목록 상자 + 맞는 타입 없음 줄 + DDL 줄). 편집기가 입력칸 아래에 둔다 */
  readonly node: HTMLElement;
  /** ↑·↓를 목록 강조 이동으로 쓴다(끝에서 처음으로 돈다). 쓴 키면 true */
  key(event: KeyboardEvent): boolean;
  /** 확정할 패치. 결과가 지금 컬럼과 같으면 null */
  patch(value: string): ColumnPatch | null;
}

// @MX:NOTE: [AUTO] 항목 누름은 mousedown 기본 동작을 막아 입력칸 초점을 지키고, click에서 pick을 부른다(편집기가 확정하고 닫는다)
/** 입력칸에 타입 목록을 붙인다. target은 DDL 줄의 대상 DB(없거나 논리 보기면 null) */
export function typeList(
  input: HTMLInputElement,
  column: Column,
  labels: UiLabels,
  target: DatabaseId | null,
  pick: () => void,
): TypeList {
  const doc = input.ownerDocument;
  const node = el(doc, 'div', { 'data-erd-type-list': true });
  const list = el(doc, 'div', {
    role: 'listbox',
    id: uniqueDomId('types'),
    'aria-label': labels.typeList,
  });
  const none = el(doc, 'div', { 'data-erd-no-match': true }, labels.noTypeMatch);
  const ddl = el(doc, 'div', { 'data-erd-ddl': true, 'aria-label': labels.ddlType });
  node.append(list, none);
  if (target) node.append(ddl);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-autocomplete', 'list');

  const current = interpretColumnType(column);
  let items: string[] = [...LOGICAL_TYPES];
  let at = current.kind === 'logical' ? items.indexOf(current.type) : 0;
  /** 글자를 쳤거나 강조를 옮겼거나 항목을 눌렀다. 아니면 확정할 것이 없다(연 그대로 Enter는 명령 없음) */
  let touched = false;

  const chosen = (): string => items[at] ?? input.value.trim();

  const render = (): void => {
    const options = items.map((name, i) => {
      const option = el(
        doc,
        'div',
        {
          role: 'option',
          id: `${list.id}-${i}`,
          'aria-selected': String(i === at),
        },
        name,
      );
      option.addEventListener('mousedown', (event) => event.preventDefault());
      option.addEventListener('click', () => {
        at = i;
        touched = true;
        pick();
      });
      return option;
    });
    list.replaceChildren(...options);
    none.hidden = items.length > 0;
    const active = options[at];
    if (active) {
      input.setAttribute('aria-activedescendant', active.id);
      active.scrollIntoView?.({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
    if (target) {
      const override = column.physicalTypes?.[target];
      ddl.replaceChildren(
        ...(override === undefined
          ? [`DDL: ${physicalTypeText({ ...column, dataType: chosen() }, target)}`]
          : [`${labels.typeOverrideNote} `, el(doc, 'code', {}, override)]),
      );
    }
  };

  input.addEventListener('input', () => {
    touched = true;
    const q = input.value.trim().toUpperCase();
    items = LOGICAL_TYPES.filter((name) => name.includes(q));
    at = items.length > 0 ? 0 : -1;
    render();
  });
  render();

  return {
    node,
    key(event) {
      if ((event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || items.length === 0)
        return false;
      event.preventDefault();
      touched = true;
      at = (at + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
      render();
      return true;
    },
    patch(value) {
      if (!touched) return null;
      const name = items[at];
      if (name === undefined) {
        const text = value.trim();
        return text === '' || text === column.dataType ? null : { dataType: text };
      }
      // @MX:NOTE: [AUTO] 확정 인자 규칙 — 속성 패널 논리 타입 선택기와 같다(SPEC-DB-001 U-41, SPEC-UI-003 design.md §6.4). 저장 글자 안의
      // 인자만(필드 없이 해석) 그 필드가 비어 있을 때 필드로 옮긴다. 결과가 지금과 같으면 명령을 만들지 않는다(U-56)
      const fromText = interpretColumnType({ dataType: column.dataType }).args;
      const patch: ColumnPatch = { dataType: name };
      for (const arg of ['length', 'precision', 'scale'] as const) {
        if (column[arg] === undefined && fromText[arg] !== undefined) patch[arg] = fromText[arg];
      }
      return Object.keys(patch).length === 1 && name === column.dataType ? null : patch;
    },
  };
}
