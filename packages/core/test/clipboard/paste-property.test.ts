// 붙여넣기 속성 시험: 일관된 원본에서 무작위로 고른 테이블의 조각을 일관된 대상(다른 문서 또는 같은 문서)에 붙이면
// (1) 불러오기 검사 결과가 0건이고 (2) 새 요소의 ID가 대상의 기존 ID와 겹치지 않으며
// (3) 실행 취소 한 번이면 붙이기 전과 깊은 비교로 같다. 실패하면 시드를 출력한다.
import { describe, expect, it } from 'vitest';
import {
  createClipboardFragment,
  createStore,
  pasteClipboard,
  validateSchema,
} from '../../src/model/index.js';
import type { Column, Schema, Store } from '../../src/model/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { createRng } from '../support/random-schema.js';
import type { Rng } from '../support/random-schema.js';

const SEEDS = Array.from({ length: 120 }, (_, i) => 0x9a57e000 + i);
const TYPES = [
  { dataType: 'INT' },
  { dataType: 'BIGINT' },
  { dataType: 'VARCHAR', length: 20 },
] as const;

function keyColumn(rng: Rng, tableId: string, name: string): Column {
  return {
    id: `${tableId}.${name}`,
    physicalName: name,
    ...rng.pick(TYPES),
    nullable: false,
    primaryKey: true,
  };
}

/** 명령만으로 만든 일관된 스키마(테이블, PK, 일반 컬럼, 인덱스, 식별·비식별·자기 참조 관계, 그룹, 주제 영역) */
function consistentStore(rng: Rng, prefix: string): Store {
  const store = createStore({
    version: 1,
    tables: [],
    relationships: [],
    groups: [],
    subjectAreas: [],
  });
  store.execute({ type: 'addGroup', group: { id: `${prefix}g`, name: '그룹' } });
  const count = rng.int(1, 7);
  for (let i = 0; i < count; i++) {
    const id = `${prefix}t${i}`;
    const columns = [keyColumn(rng, id, 'id')];
    if (rng.bool(0.3)) columns.push(keyColumn(rng, id, 'k2'));
    columns.push({
      id: `${id}.note`,
      physicalName: 'note',
      dataType: 'VARCHAR',
      nullable: true,
      primaryKey: false,
    });
    store.execute({
      type: 'addTable',
      table: {
        id,
        physicalName: `name${i}`,
        logicalName: `테이블${i}`,
        columns,
        ...(rng.bool(0.7) ? { position: { x: rng.int(0, 900), y: rng.int(0, 900) } } : {}),
        ...(rng.bool(0.3) ? { groupId: `${prefix}g` } : {}),
        ...(rng.bool(0.3)
          ? { indexes: [{ id: `${id}:ix:n`, name: 'n', columnIds: [`${id}.note`] }] }
          : {}),
      },
    });
  }
  const tables = store.getSchema().tables;
  const rels = rng.int(0, count + 2);
  for (let i = 0; i < rels; i++) {
    const parent = rng.pick(tables);
    const child = rng.pick(tables);
    store.execute({
      type: 'addRelationship',
      relationship: {
        parentTableId: parent.id,
        childTableId: child.id,
        identifying: parent.id !== child.id && rng.bool(0.4),
        parentCardinality: rng.bool() ? 'one' : 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
    });
  }
  const area = store
    .getSchema()
    .tables.filter(() => rng.bool())
    .map((t) => t.id);
  store.execute({
    type: 'addSubjectArea',
    subjectArea: { id: `${prefix}a`, name: '영역', tableIds: area },
  });
  return store;
}

function ids(s: Schema): Set<string> {
  return new Set([
    ...s.tables.map((t) => `t:${t.id}`),
    ...s.tables.flatMap((t) => t.columns.map((c) => `c:${c.id}`)),
    ...s.tables.flatMap((t) => (t.indexes ?? []).map((ix) => `i:${ix.id}`)),
    ...s.relationships.map((r) => `r:${r.id}`),
  ]);
}

/**
 * 엔진이 일부러 남기는 경고(SPEC-REL-001)를 뺀 불러오기 검사 결과: 연결 컬럼 NULL 어긋남(결정 D3), 같은 부모에서 규칙으로 다시 만든
 * 관계의 쌍 중복(AC-REL-001 (바))
 */
const EXPECTED_WARNINGS: ReadonlySet<string> = new Set([
  'FK_LINKED_NULL_MISMATCH',
  'REL_DUPLICATE',
]);
function problems(schema: Schema): ReturnType<typeof validateSchema> {
  return validateSchema(schema).filter((f) => EXPECTED_WARNINGS.has(f.code) === false);
}

describe('붙여넣기 속성 — 일관된 원본 + 일관된 대상 → 검사 0건, ID 충돌 없음, 실행 취소 한 번', () => {
  it(`시드 ${SEEDS.length}개 × (다른 문서, 같은 문서, text/plain만)`, () => {
    const failures: string[] = [];
    let pastedTables = 0;
    let pastedRelationships = 0;
    for (const seed of SEEDS) {
      try {
        const rng = createRng(seed);
        const source = consistentStore(rng, '');
        const sourceSchema = source.getSchema();
        if (problems(sourceSchema).length > 0) throw new Error('source is not consistent');
        const selection = sourceSchema.tables.filter(() => rng.bool(0.6)).map((t) => t.id);
        const fragment = createClipboardFragment(sourceSchema, selection);

        const other = consistentStore(rng, 'x');
        const targets: [string, Store, Parameters<typeof pasteClipboard>[1]][] = [
          ['other', other, fragment],
          ['same', source, fragment],
          ['textOnly', consistentStore(createRng(seed ^ 0xffff), 'y'), fragment.text],
        ];
        for (const [label, store, input] of targets) {
          const before = store.getSchema();
          const beforeIds = ids(before);
          const result = pasteClipboard(store, input, {
            at: { x: rng.int(-50, 500), y: rng.int(-50, 500) },
          });
          if (!result.ok)
            throw new Error(`${label}: ${result.reason.code} ${result.reason.message}`);
          const after = store.getSchema();
          const findings = problems(after);
          if (findings.length > 0)
            throw new Error(`${label}: ${findings.map((f) => f.code).join(',')}`);
          const added = [...ids(after)].filter((id) => !beforeIds.has(id));
          const expectedNew =
            after.tables.length -
            before.tables.length +
            (after.relationships.length - before.relationships.length);
          if (added.length < expectedNew)
            throw new Error(`${label}: pasted id collides with an existing id`);
          if (ids(after).size !== beforeIds.size + added.length)
            throw new Error(`${label}: duplicate ids`);
          for (const t of after.tables.slice(before.tables.length)) {
            if (t.groupId !== undefined) throw new Error(`${label}: group membership pasted`);
          }
          if (label === 'other') {
            pastedTables += after.tables.length - before.tables.length;
            pastedRelationships += after.relationships.length - before.relationships.length;
          }
          // 빈 선택은 아무것도 바꾸지 않는다(이벤트 없음, 실행 취소 기록 없음). 그 밖에는 실행 취소 한 번.
          if (selection.length > 0 !== (result.event !== null))
            throw new Error(`${label}: event mismatch`);
          if (result.event !== null) store.undo();
          const back = deepDiff(store.getSchema(), before);
          if (back.length > 0)
            throw new Error(`${label}: undo differs ${back.slice(0, 2).join('; ')}`);
        }
      } catch (error) {
        failures.push(`seed=0x${seed.toString(16)}: ${(error as Error).message.split('\n')[0]}`);
      }
    }
    expect(failures).toEqual([]);
    // 시험이 실제로 관계까지 붙였는지 확인한다(빈 붙여넣기만으로 통과하지 않게).
    expect(pastedTables).toBeGreaterThan(200);
    expect(pastedRelationships).toBeGreaterThan(50);
  });
});
