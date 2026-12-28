// AC-CORE-003 줄 단위 변경 (REQ-CORE-007).
//
// "명령 하나"와 "변경 이벤트의 변경 목록"은 실제 명령 계층(createStore → execute → ChangeEvent)이다.
// 변경 종류 7개(컬럼 타입, 위치 이동, 컬럼 추가, 자식 쪽 카디널리티, 부모 PK 타입 연쇄, 비식별 관계의 부모 쪽 카디널리티,
// 테이블 이름) 모두 실제 명령으로 판정한다. 부모 쪽 카디널리티는 M5 일관성 엔진의 NULL 동기화(design.md §6.3)를 거친다.
import { describe, expect, it } from 'vitest';
import {
  createStore,
  parseJsonSchema,
  serializeErd,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { ChangeEvent, Column, Command, Schema, Table } from '../../src/model/index.js';
import { createRng, randomSchema } from '../support/random-schema.js';
import type { Rng } from '../support/random-schema.js';

const SCHEMA_COUNT = 200;
const SEEDS = Array.from({ length: SCHEMA_COUNT }, (_, i) => 0x11e10000 + i);

type Kind =
  | 'columnType'
  | 'tableMove'
  | 'columnAdd'
  | 'childCardinality'
  | 'parentPkType'
  | 'parentCardinality'
  | 'tableRename';

interface Change {
  /** 변경 이벤트의 변경 목록에 든 요소 ID */
  changed: Set<string>;
  /** 명령이 직접 바꾼 요소 */
  direct: { kind: 'column' | 'table' | 'rel'; id: string };
  /** 테이블 이름 변경일 때 이전·새 물리명 */
  rename?: { tableId: string; from: string; to: string };
}

interface Plan {
  command: Command;
  direct: Change['direct'];
  rename?: Change['rename'];
}

function clone(schema: Schema): Schema {
  return parseJsonSchema(serializeJsonSchema(schema));
}

function allColumns(schema: Schema): { table: Table; column: Column }[] {
  return schema.tables.flatMap((table) => table.columns.map((column) => ({ table, column })));
}

function isParentColumn(schema: Schema, columnId: string): boolean {
  return schema.relationships.some((r) => r.parentColumnIds.includes(columnId));
}

/** 조건에 맞는 요소를 골라 명령 하나를 만든다. 없으면 null(건너뜀). 난수 소비 순서는 M3 판정과 같다. */
function planCommand(schema: Schema, kind: Kind, rng: Rng, seed: number): Plan | null {
  switch (kind) {
    case 'columnType': {
      const candidates = allColumns(schema).filter(
        ({ column }) => !isParentColumn(schema, column.id),
      );
      if (candidates.length === 0) return null;
      const { table, column } = rng.pick(candidates);
      const dataType = column.dataType === 'CHANGED' ? 'CHANGED2' : 'CHANGED';
      return {
        command: {
          type: 'updateColumn',
          tableId: table.id,
          columnId: column.id,
          set: { dataType },
        },
        direct: { kind: 'column', id: column.id },
      };
    }
    case 'tableMove': {
      if (schema.tables.length === 0) return null;
      const table = rng.pick(schema.tables);
      const old = table.position;
      // 위치만 넘긴다. 기존 위치의 모르는 필드는 명령 계층이 지킨다.
      const position = { x: (old?.x ?? 0) + 17, y: (old?.y ?? 0) - 3 };
      return {
        command: { type: 'updateTable', tableId: table.id, set: { position } },
        direct: { kind: 'table', id: table.id },
      };
    }
    case 'columnAdd': {
      if (schema.tables.length === 0) return null;
      const table = rng.pick(schema.tables);
      const name = `added_${seed}`;
      const column: Column = {
        id: rng.bool() ? `${table.id}.${name}` : `new-col-${seed}`,
        physicalName: name,
        dataType: 'INT',
        nullable: true,
        primaryKey: false,
      };
      return {
        command: {
          type: 'addColumn',
          tableId: table.id,
          column,
          index: rng.int(0, table.columns.length),
        },
        direct: { kind: 'column', id: column.id },
      };
    }
    case 'childCardinality': {
      if (schema.relationships.length === 0) return null;
      const rel = rng.pick(schema.relationships);
      const childCardinality = rel.childCardinality === 'oneOrMany' ? 'zeroOrOne' : 'oneOrMany';
      return {
        command: { type: 'updateRelationship', relationshipId: rel.id, set: { childCardinality } },
        direct: { kind: 'rel', id: rel.id },
      };
    }
    case 'parentPkType': {
      const candidates = allColumns(schema).filter(
        ({ column }) => column.primaryKey && isParentColumn(schema, column.id),
      );
      if (candidates.length === 0) return null;
      const { table, column } = rng.pick(candidates);
      return {
        command: {
          type: 'updateColumn',
          tableId: table.id,
          columnId: column.id,
          set: { dataType: `${column.dataType}_X`, length: 77 },
        },
        direct: { kind: 'column', id: column.id },
      };
    }
    case 'tableRename': {
      if (schema.tables.length === 0) return null;
      const table = rng.pick(schema.tables);
      const to = `renamed_${seed}`;
      return {
        command: { type: 'updateTable', tableId: table.id, set: { physicalName: to } },
        direct: { kind: 'table', id: table.id },
        rename: { tableId: table.id, from: table.physicalName, to },
      };
    }
    case 'parentCardinality': {
      // 비식별 관계 하나를 골라 부모 쪽 카디널리티를 뒤집는다. 연쇄(FK 컬럼 NULL 동기화)는 일관성 엔진이 한다.
      const candidates = schema.relationships.filter((r) => !r.identifying);
      if (candidates.length === 0) return null;
      const rel = rng.pick(candidates);
      // 무작위 스키마에는 같은 ID의 관계가 있을 수 있다. 명령은 그 ID의 첫 관계를 바꾸므로 그 관계의 값을 뒤집는다.
      const target = schema.relationships.find((r) => r.id === rel.id) ?? rel;
      const parentCardinality = target.parentCardinality === 'one' ? 'zeroOrOne' : 'one';
      return {
        command: { type: 'updateRelationship', relationshipId: rel.id, set: { parentCardinality } },
        direct: { kind: 'rel', id: rel.id },
      };
    }
  }
}

/** 변경 이벤트에 든 모든 요소 ID(종류 구분 없이) */
function eventIds(event: ChangeEvent): Set<string> {
  const ids = new Set<string>();
  for (const list of [event.tables, event.relationships, event.groups, event.subjectAreas]) {
    for (const id of [...list.added, ...list.updated, ...list.removed]) ids.add(id);
  }
  for (const list of [event.columns, event.indexes]) {
    for (const ref of [...list.added, ...list.updated, ...list.removed]) ids.add(ref.id);
  }
  return ids;
}

/** 실제 명령을 실행한다. 거부되거나 이벤트가 정확히 하나가 아니면 판정 실패다 */
function applyCommand(before: Schema, plan: Plan): { after: Schema; change: Change } {
  const store = createStore(before);
  const events: ChangeEvent[] = [];
  store.subscribe((e) => events.push(e));
  const result = store.execute(plan.command);
  if (!result.ok) throw new Error(`command rejected: ${result.reason.message}`);
  const event = events[0];
  if (events.length !== 1 || event === undefined || result.event !== event) {
    throw new Error(`expected exactly one change event, got ${events.length}`);
  }
  const change: Change = { changed: eventIds(event), direct: plan.direct };
  if (plan.rename !== undefined) change.rename = plan.rename;
  return { after: store.getSchema(), change };
}

/** 한 시드·한 종류의 변경을 실제 명령으로 만든다 */
function makeChange(
  before: Schema,
  kind: Kind,
  rng: Rng,
  seed: number,
): { after: Schema; change: Change } | null {
  const plan = planCommand(before, kind, rng, seed);
  return plan === null ? null : applyCommand(before, plan);
}

/** LCS 줄 diff. 지워진 줄 번호(이전 텍스트)와 더해진 줄 번호(새 텍스트)를 돌려준다. */
function lineDiff(before: string[], after: string[]): { removed: number[]; added: number[] } {
  const n = before.length;
  const m = after.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const row = dp[i] as number[];
      row[j] =
        before[i] === after[j]
          ? ((dp[i + 1] as number[])[j + 1] as number) + 1
          : Math.max((dp[i + 1] as number[])[j] as number, row[j + 1] as number);
    }
  }
  const removed: number[] = [];
  const added: number[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      i++;
      j++;
    } else if (((dp[i + 1] as number[])[j] as number) >= ((dp[i] as number[])[j + 1] as number)) {
      removed.push(i++);
    } else {
      added.push(j++);
    }
  }
  while (i < n) removed.push(i++);
  while (j < m) added.push(j++);
  return { removed, added };
}

/** 이름을 erd 텍스트에서 보이는 모양의 후보로 바꾼다(식별자 그대로, 또는 백틱 이스케이프). */
function nameForms(name: string): string[] {
  const escaped = name.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\n/g, '\\n');
  return [name, `\`${escaped}\``];
}

interface LineOwner {
  /** 이 줄이 나타내는 요소 ID. 판정할 수 없으면 null */
  elementId: string | null;
  /** 이 줄이 속한 테이블 블록의 테이블 ID(테이블 블록 밖이면 null) */
  tableId: string | null;
}

/**
 * 표준 모양 텍스트의 각 줄이 어느 요소를 나타내는지 정한다. 스키마의 배열 순서로 줄을 맞춘다
 * (표준 모양은 모델 배열 순서를 따른다, plan.md §C.1).
 */
function lineOwners(schema: Schema, lines: string[]): LineOwner[] {
  const owners: LineOwner[] = [];
  let tableIndex = -1;
  let columnIndex = 0;
  let indexIndex = 0;
  let relIndex = 0;
  let inTable = false;
  for (const line of lines) {
    if (line.startsWith('table ')) {
      tableIndex++;
      columnIndex = 0;
      indexIndex = 0;
      inTable = true;
      const id = schema.tables[tableIndex]?.id ?? null;
      owners.push({ elementId: id, tableId: id });
    } else if (inTable && line === '}') {
      inTable = false;
      const id = schema.tables[tableIndex]?.id ?? null;
      owners.push({ elementId: id, tableId: id });
    } else if (inTable) {
      const table = schema.tables[tableIndex];
      const columnCount = table?.columns.length ?? 0;
      const id =
        columnIndex < columnCount
          ? (table?.columns[columnIndex++]?.id ?? null)
          : (table?.indexes?.[indexIndex++]?.id ?? null);
      owners.push({ elementId: id, tableId: table?.id ?? null });
    } else if (line.startsWith('rel ')) {
      owners.push({ elementId: schema.relationships[relIndex++]?.id ?? null, tableId: null });
    } else {
      owners.push({ elementId: null, tableId: null });
    }
  }
  return owners;
}

function check(seed: number, kind: Kind): 'skip' | 'ok' | 'cascaded' {
  const rng = createRng(seed ^ (kind.length * 0x9e3779b1));
  const before = clone(randomSchema(seed));
  const made = makeChange(before, kind, rng, seed);
  if (made === null) return 'skip';
  const { after, change } = made;
  // (a)·(c): 연쇄가 없으므로 변경 이벤트의 변경 목록은 직접 바꾼 요소 하나뿐이다.
  if (kind !== 'parentPkType' && kind !== 'parentCardinality') {
    if (change.changed.size !== 1 || !change.changed.has(change.direct.id)) {
      throw new Error(
        `change list is not just the direct element: ${[...change.changed].join(', ')}`,
      );
    }
  }

  const beforeLines = serializeErd(before).split('\n');
  const afterLines = serializeErd(after).split('\n');
  const { removed, added } = lineDiff(beforeLines, afterLines);
  const beforeOwners = lineOwners(before, beforeLines);
  const afterOwners = lineOwners(after, afterLines);
  const changedLines = [
    ...removed.map((i) => ({ text: beforeLines[i] as string, owner: beforeOwners[i] })),
    ...added.map((i) => ({ text: afterLines[i] as string, owner: afterOwners[i] })),
  ];
  const describe = (): string =>
    `-${removed.map((i) => beforeLines[i]).join(' | ')} +${added.map((i) => afterLines[i]).join(' | ')}`;

  switch (kind) {
    case 'columnType':
    case 'childCardinality': {
      const prefix = kind === 'columnType' ? '  ' : 'rel ';
      if (removed.length !== 1 || added.length !== 1)
        throw new Error(`expected 1 line: ${describe()}`);
      const line = changedLines[1];
      if (line?.owner?.elementId !== change.direct.id || !line.text.startsWith(prefix)) {
        throw new Error(`wrong line: ${describe()}`);
      }
      return 'ok';
    }
    case 'tableMove': {
      const posLines = changedLines.filter((l) => l.text.startsWith('@pos '));
      if (removed.length > 1 || added.length !== 1 || posLines.length !== changedLines.length) {
        throw new Error(`expected 1 @pos line: ${describe()}`);
      }
      const table = after.tables.find((t) => t.id === change.direct.id) as Table;
      if (
        !posLines.every((l) =>
          nameForms(table.physicalName).some((f) => l.text.startsWith(`@pos ${f} `)),
        )
      ) {
        throw new Error(`wrong @pos line: ${describe()}`);
      }
      return 'ok';
    }
    case 'columnAdd': {
      const columnLines = changedLines.filter((l) => !l.text.startsWith('@id '));
      const idLines = changedLines.filter((l) => l.text.startsWith('@id '));
      if (removed.filter((i) => !(beforeLines[i] as string).startsWith('@id ')).length !== 0) {
        throw new Error(`column add removed a line: ${describe()}`);
      }
      if (columnLines.length !== 1 || columnLines[0]?.owner?.elementId !== change.direct.id) {
        throw new Error(`expected the added column line: ${describe()}`);
      }
      if (removed.length > 1 || added.length > 2 || idLines.length > 2) {
        throw new Error(`more than one @id line changed: ${describe()}`);
      }
      return 'ok';
    }
    case 'parentPkType':
    case 'parentCardinality': {
      if (!changedLines.some((l) => l.owner?.elementId === change.direct.id)) {
        throw new Error(`direct element line not changed: ${describe()}`);
      }
      for (const l of changedLines) {
        if (
          l.owner?.elementId === null ||
          l.owner === undefined ||
          !change.changed.has(l.owner.elementId)
        ) {
          throw new Error(`line outside the change list: ${l.text}`);
        }
      }
      // 연쇄가 실제로 다른 요소를 바꾼 경우(변경 목록 2개 이상)를 따로 센다.
      return change.changed.size > 1 ? 'cascaded' : 'ok';
    }
    case 'tableRename': {
      const rename = change.rename as NonNullable<Change['rename']>;
      const forms = [...nameForms(rename.from), ...nameForms(rename.to)];
      for (const l of changedLines) {
        const ownLine =
          l.owner?.tableId === rename.tableId || l.owner?.elementId === rename.tableId;
        if (!ownLine && !forms.some((f) => l.text.includes(f))) {
          throw new Error(`unrelated line changed: ${l.text}`);
        }
      }
      if (changedLines.length === 0) throw new Error('rename changed nothing');
      return 'ok';
    }
  }
}

describe('AC-CORE-003 줄 단위 변경 (erd 표준 모양, 무작위 스키마 200개)', () => {
  const kinds: { kind: Kind; label: string }[] = [
    { kind: 'columnType', label: '(a) 부모 컬럼이 아닌 컬럼의 타입 변경 → 그 컬럼 줄 1줄' },
    { kind: 'tableMove', label: '(a) 테이블 위치 이동 → 그 테이블의 @pos 줄 1줄' },
    {
      kind: 'columnAdd',
      label: '(a) PK가 아닌 컬럼 추가 → 추가된 컬럼 줄 1줄 (+ @id 줄 1줄 허용)',
    },
    { kind: 'childCardinality', label: '(a) 자식 쪽 카디널리티 변경 → 그 rel 줄 1줄' },
    { kind: 'parentPkType', label: '(b) 부모 PK 컬럼 타입 변경 → 변경 목록 요소의 줄만' },
    {
      kind: 'parentCardinality',
      label: '(b) 비식별 관계의 부모 쪽 카디널리티 변경 → 변경 목록 요소의 줄만',
    },
    {
      kind: 'tableRename',
      label: '(c) 테이블 물리명 변경 → 그 테이블의 줄 또는 그 이름을 가리키는 줄만',
    },
  ];

  for (const { kind, label } of kinds) {
    it(label, () => {
      const failures: string[] = [];
      let skipped = 0;
      let cascaded = 0;
      for (const seed of SEEDS) {
        try {
          const outcome = check(seed, kind);
          if (outcome === 'skip') skipped++;
          else if (outcome === 'cascaded') cascaded++;
        } catch (error) {
          failures.push(`seed=0x${seed.toString(16)}: ${(error as Error).message}`);
        }
      }
      // 건너뛴 수를 기록한다(acceptance.md AC-CORE-003 When).
      console.info(
        `AC-CORE-003 ${kind} (command): checked=${SCHEMA_COUNT - skipped} skipped=${skipped} cascaded=${cascaded}`,
      );
      expect(failures).toEqual([]);
      expect(SCHEMA_COUNT - skipped).toBeGreaterThanOrEqual(40);
      // (b)는 연쇄가 있는 변경이다. 연쇄가 실제로 일어난 사례가 있어야 판정이 의미를 가진다.
      if (kind === 'parentPkType' || kind === 'parentCardinality') {
        expect(cascaded).toBeGreaterThan(0);
      }
    });
  }
});
