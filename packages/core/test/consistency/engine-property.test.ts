// 일관성 엔진 속성 시험 (design.md §12 "규칙마다 속성 테스트"): 일관된 스키마에서 시작해 무작위 편집 명령을 이어 적용하면
// (1) 매 단계 뒤 불러오기 검사 결과가 0건이고 (2) 실행 취소를 끝까지 하면 처음 상태, 다시 실행을 끝까지 하면 마지막 상태다.
// 일관성 규칙이 거부하는 명령(식별 고리·자기 참조·식별 FK NULL·사용 중)은 건너뛴다. 실패하면 시드를 출력한다.
import { describe, expect, it } from 'vitest';
import { createStore, validateSchema } from '../../src/model/index.js';
import type { Column, Command, Schema } from '../../src/model/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { createRng } from '../support/random-schema.js';
import type { Rng } from '../support/random-schema.js';

const SEEDS = Array.from({ length: 80 }, (_, i) => 0xe9e90000 + i);
const STEPS = 30;
/**
 * 엔진이 일부러 남기는 경고(SPEC-REL-001). 일관성 위반이 아니다: 연결 컬럼 NULL 어긋남(결정 D3), 같은 부모에서 규칙으로 다시 만든
 * 관계의 쌍 중복(AC-REL-001 (바), REQ-REL-001 비고)
 */
const EXPECTED_WARNINGS: ReadonlySet<string> = new Set([
  'FK_LINKED_NULL_MISMATCH',
  'REL_DUPLICATE',
]);

const ALLOWED_REJECTIONS = new Set([
  'IDENTIFYING_CYCLE',
  'IDENTIFYING_SELF_REFERENCE',
  'IDENTIFYING_FK_NULLABLE',
  'IN_USE',
]);
const TYPES = [
  { dataType: 'INT' },
  { dataType: 'BIGINT' },
  { dataType: 'VARCHAR', length: 10 },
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

function isFk(s: Schema, tableId: string, columnId: string): boolean {
  return s.relationships.some(
    (r) => r.childTableId === tableId && r.childColumnIds.includes(columnId),
  );
}

function randomCommand(s: Schema, rng: Rng, step: number): Command | null {
  const tables = s.tables;
  const pickTable = () => (tables.length === 0 ? null : rng.pick(tables));
  switch (rng.int(0, 9)) {
    case 0: {
      const id = `t${step}`;
      return {
        type: 'addTable',
        table: { id, physicalName: id, columns: [keyColumn(rng, id, `k${step}`)] },
      };
    }
    case 1:
    case 2: {
      const parents = tables.filter((t) => t.columns.some((c) => c.primaryKey));
      const child = pickTable();
      if (parents.length === 0 || child === null) return null;
      return {
        type: 'addRelationship',
        relationship: {
          id: `r${step}`,
          parentTableId: rng.pick(parents).id,
          childTableId: child.id,
          identifying: rng.bool(0.4),
          parentCardinality: rng.bool() ? 'one' : 'zeroOrOne',
          childCardinality: 'zeroOrMany',
        },
      };
    }
    case 3: {
      if (s.relationships.length === 0) return null;
      const r = rng.pick(s.relationships);
      return {
        type: 'updateRelationship',
        relationshipId: r.id,
        set: rng.bool()
          ? { identifying: !r.identifying }
          : { parentCardinality: r.parentCardinality === 'one' ? 'zeroOrOne' : 'one' },
      };
    }
    case 4: {
      const t = pickTable();
      if (t === null) return null;
      // FK가 아닌 PK가 아닌 컬럼의 NULL 여부, 또는 FK 컬럼의 NULL 여부(관계 카디널리티 동기화)
      const candidates = t.columns.filter((c) => !c.primaryKey);
      if (candidates.length === 0) return null;
      const c = rng.pick(candidates);
      return {
        type: 'updateColumn',
        tableId: t.id,
        columnId: c.id,
        set: { nullable: !c.nullable },
      };
    }
    case 5: {
      // FK가 아닌 컬럼의 PK 여부 전환(PK 추가·제거 연쇄)
      const t = pickTable();
      if (t === null) return null;
      const candidates = t.columns.filter((c) => !isFk(s, t.id, c.id));
      if (candidates.length === 0) return null;
      const c = rng.pick(candidates);
      return {
        type: 'updateColumn',
        tableId: t.id,
        columnId: c.id,
        set: c.primaryKey ? { primaryKey: false } : { primaryKey: true, nullable: false },
      };
    }
    case 6: {
      // FK가 아닌 컬럼의 타입 변경(부모 컬럼이면 타입 연쇄)
      const t = pickTable();
      if (t === null) return null;
      const candidates = t.columns.filter((c) => !isFk(s, t.id, c.id));
      if (candidates.length === 0) return null;
      const c = rng.pick(candidates);
      return {
        type: 'updateColumn',
        tableId: t.id,
        columnId: c.id,
        set: { dataType: 'VARCHAR', length: step + 1 },
      };
    }
    case 7: {
      const t = pickTable();
      if (t === null) return null;
      return {
        type: 'addColumn',
        tableId: t.id,
        column: rng.bool()
          ? keyColumn(rng, t.id, `pk${step}`)
          : {
              id: `${t.id}.c${step}`,
              physicalName: `c${step}`,
              dataType: 'TEXT',
              nullable: true,
              primaryKey: false,
            },
      };
    }
    case 8: {
      const t = pickTable();
      if (t === null || t.columns.length === 0) return null;
      return { type: 'removeColumn', tableId: t.id, columnId: rng.pick(t.columns).id };
    }
    default: {
      if (rng.bool() && s.relationships.length > 0) {
        return { type: 'removeRelationship', relationshipId: rng.pick(s.relationships).id };
      }
      const t = pickTable();
      return t === null || rng.bool(0.6) ? null : { type: 'removeTable', tableId: t.id };
    }
  }
}

function runSeed(seed: number): { executed: number; rejected: number } {
  const rng = createRng(seed);
  const start: Schema = {
    version: 1,
    tables: ['a', 'b', 'c'].map((id) => ({
      id,
      physicalName: id,
      columns: [keyColumn(rng, id, `${id}_id`)],
    })),
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
  const store = createStore(start);
  const states: Schema[] = [store.getSchema()];
  let rejected = 0;
  /** FK_LINKED_NULL_MISMATCH로 한 번이라도 알린 (관계 ID/컬럼 ID). 소유권 이전 뒤 FK_NULL_RULE로 이어질 수 있다 */
  const carried = new Set<string>();
  for (let step = 0; step < STEPS; step++) {
    const command = randomCommand(store.getSchema(), rng, step);
    if (command === null) continue;
    const before = store.getSchema();
    const result = store.execute(command);
    if (!result.ok) {
      if (!ALLOWED_REJECTIONS.has(result.reason.code)) {
        throw new Error(
          `step ${step} ${command.type}: ${result.reason.code} ${result.reason.message}`,
        );
      }
      if (store.getSchema() !== before)
        throw new Error(`step ${step}: rejected command changed state`);
      rejected++;
      continue;
    }
    if (result.event === null) continue;
    // SPEC-REL-001 결정 D3: 연결 컬럼은 NULL 여부를 지키고 관계 규칙과 어긋나면 경고만 낸다(FK_LINKED_NULL_MISMATCH). 엔진이 일부러
    // 남기는 상태이므로 일관성 위반 불변식에서 뺀다. 그 연결 관계가 관계 삭제의 소유권 이전(REQ-CORE-016)으로 컬럼을 넘겨받으면 같은
    // 어긋남이 FK_NULL_RULE로 바뀌어 남는다(NULL 규칙은 만들기·식별·카디널리티 변경에만 적용, REQ-REL-002). 이어진 경고도 뺀다
    const all = validateSchema(store.getSchema());
    for (const f of all) {
      if (f.code === 'FK_LINKED_NULL_MISMATCH')
        for (const id of f.relatedIds) carried.add(`${f.elementId}/${id}`);
    }
    const findings = all.filter(
      (f) =>
        EXPECTED_WARNINGS.has(f.code) === false &&
        (f.code !== 'FK_NULL_RULE' ||
          f.relatedIds.some((id) => carried.has(`${f.elementId}/${id}`)) === false),
    );
    if (findings.length > 0) {
      const shown = findings.map((f) => `${f.code} ${f.elementId}`).join('; ');
      throw new Error(`step ${step} ${command.type} ${JSON.stringify(command)}: ${shown}`);
    }
    states.push(store.getSchema());
  }
  const executed = states.length - 1;
  for (let i = executed; i > 0; i--) {
    store.undo();
    const diff = deepDiff(store.getSchema(), states[i - 1]);
    if (diff.length > 0) throw new Error(`undo to ${i - 1}: ${diff.slice(0, 3).join('; ')}`);
  }
  for (let i = 1; i <= executed; i++) store.redo();
  const diff = deepDiff(store.getSchema(), states[executed]);
  if (diff.length > 0) throw new Error(`redo: ${diff.slice(0, 3).join('; ')}`);
  return { executed, rejected };
}

describe('일관성 엔진 속성 시험 (무작위 편집 열 → 검사 0건, 실행 취소 열 → 원래 상태)', () => {
  it(`시드 ${SEEDS.length}개 × 명령 ${STEPS}개`, () => {
    const failures: string[] = [];
    let executed = 0;
    let rejected = 0;
    for (const seed of SEEDS) {
      try {
        const r = runSeed(seed);
        executed += r.executed;
        rejected += r.rejected;
      } catch (error) {
        failures.push(`seed=0x${seed.toString(16)}: ${(error as Error).message}`);
      }
    }
    console.info(`engine property: executed=${executed} rejected=${rejected}`);
    expect(failures).toEqual([]);
    expect(executed).toBeGreaterThan(SEEDS.length * 10);
  });
});
