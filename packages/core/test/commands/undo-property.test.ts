// 속성 시험 (REQ-CORE-010·011, design.md §12): 무작위 스키마에 무작위 명령 열을 적용한 뒤
// (1) 실행 취소를 끝까지 하면 원래 스키마와 같고, 다시 실행을 끝까지 하면 마지막 상태와 같다.
// (2) 각 단계마다 변경 이벤트가 정확히 하나 나온다.
// (3) 처음 스키마에 마지막 스키마로 외부 교체를 하면 마지막 스키마와 같아지고, 바뀌지 않은 테이블 객체는 그대로다.
// 실패하면 시드를 출력한다.
import { describe, expect, it } from 'vitest';
import { createErdWriter } from '../../src/formats/erd/index.js';
import { createStore, serializeErd, serializeJsonSchema } from '../../src/model/index.js';
import type { ChangeEvent, Command, Schema } from '../../src/model/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { createRng, randomSchema } from '../support/random-schema.js';
import type { Rng } from '../support/random-schema.js';

const SEEDS = Array.from({ length: 60 }, (_, i) => 0x0c0d0000 + i);
const STEPS = 12;

function randomCommand(s: Schema, rng: Rng, step: number): Command | null {
  const tables = s.tables;
  const pickTable = () => (tables.length === 0 ? null : rng.pick(tables));
  switch (rng.int(0, 11)) {
    case 0: {
      const t = pickTable();
      const c = t && t.columns.length > 0 ? rng.pick(t.columns) : null;
      if (t === null || c === null) return null;
      return {
        type: 'updateColumn',
        tableId: t.id,
        columnId: c.id,
        set: rng.bool()
          ? { dataType: `T${step}`, length: rng.bool() ? step + 1 : undefined }
          : { comment: rng.bool() ? `note ${step}` : undefined, nullable: rng.bool() },
      };
    }
    case 1: {
      const t = pickTable();
      if (t === null) return null;
      return {
        type: 'updateTable',
        tableId: t.id,
        set: rng.bool() ? { position: { x: step, y: -step } } : { physicalName: `ren_${step}` },
      };
    }
    case 2: {
      const t = pickTable();
      if (t === null) return null;
      return {
        type: 'addColumn',
        tableId: t.id,
        column: {
          id: `added-${step}-${t.columns.length}`,
          physicalName: `added_${step}`,
          dataType: 'INT',
          nullable: true,
          primaryKey: false,
          extra: { 'x-step': step },
        },
        index: rng.int(0, t.columns.length),
      };
    }
    case 3: {
      const t = pickTable();
      if (t === null || t.columns.length === 0) return null;
      const used = new Set(
        s.relationships.flatMap((r) => [...r.parentColumnIds, ...r.childColumnIds]),
      );
      const free = t.columns.filter((c) => !used.has(c.id));
      if (free.length === 0) return null;
      return { type: 'removeColumn', tableId: t.id, columnId: rng.pick(free).id };
    }
    case 4: {
      const t = pickTable();
      if (t === null || t.columns.length < 2) return null;
      return {
        type: 'moveColumn',
        tableId: t.id,
        columnId: rng.pick(t.columns).id,
        index: rng.int(0, t.columns.length - 1),
      };
    }
    case 5:
      return {
        type: 'addTable',
        table: {
          id: `new-${step}`,
          physicalName: `new_${step}`,
          columns: [
            {
              id: `new-${step}.id`,
              physicalName: 'id',
              dataType: 'INT',
              nullable: false,
              primaryKey: true,
            },
          ],
        },
        index: rng.int(0, tables.length),
      };
    case 6: {
      const t = pickTable();
      return t === null ? null : { type: 'removeTable', tableId: t.id };
    }
    case 7: {
      const parents = tables.filter((t) => t.columns.some((c) => c.primaryKey));
      if (parents.length === 0 || tables.length === 0) return null;
      const parent = rng.pick(parents);
      const child = rng.pick(tables);
      return {
        type: 'addRelationship',
        relationship: {
          id: `rel-${step}`,
          parentTableId: parent.id,
          childTableId: child.id,
          identifying: false,
          parentCardinality: rng.bool() ? 'one' : 'zeroOrOne',
          childCardinality: 'zeroOrMany',
          extra: { 'x-r': true },
        },
      };
    }
    case 8: {
      if (s.relationships.length === 0) return null;
      const r = rng.pick(s.relationships);
      return rng.bool()
        ? { type: 'removeRelationship', relationshipId: r.id }
        : {
            type: 'updateRelationship',
            relationshipId: r.id,
            set: { childCardinality: r.childCardinality === 'one' ? 'zeroOrMany' : 'one' },
          };
    }
    case 9:
      return s.groups.length > 0 && rng.bool()
        ? { type: 'removeGroup', groupId: rng.pick(s.groups).id }
        : { type: 'addGroup', group: { id: `grp-${step}`, name: `g${step}` } };
    case 10:
      return s.subjectAreas.length > 0 && rng.bool()
        ? { type: 'removeSubjectArea', subjectAreaId: rng.pick(s.subjectAreas).id }
        : { type: 'updateSchema', set: { meta: { step } } };
    default: {
      const t = pickTable();
      if (t === null) return null;
      return {
        type: 'batch',
        commands: [
          { type: 'updateTable', tableId: t.id, set: { color: `#${step}` } },
          { type: 'addGroup', group: { id: `bg-${step}`, name: 'b' } },
        ],
      };
    }
  }
}

/** SPEC-AREA-001 §12.1: 보기 설정에서 탭(subjectAreaId)을 뺀 스키마. 탭은 실행 취소 기록 밖이다(§3.1) */
function withoutTab(schema: Schema): Schema {
  if (schema.view?.subjectAreaId === undefined) return schema;
  const view = { ...schema.view };
  delete view.subjectAreaId;
  return { ...schema, view };
}

function runSeed(seed: number): void {
  const rng = createRng(seed);
  const original = randomSchema(seed);
  const store = createStore(original);
  const start = store.getSchema();
  const events: ChangeEvent[] = [];
  // SPEC-AREA-001 §3.1·§12.1: 탭(활성 영역)만 바뀐 'view' 알림은 기록 단계가 아니라 세지 않는다
  store.subscribe((e) => void (e.cause !== 'view' && events.push(e)));

  const states: Schema[] = [start];
  for (let step = 0; step < STEPS; step++) {
    const command = randomCommand(store.getSchema(), rng, step);
    if (command === null) continue;
    const result = store.execute(command);
    if (!result.ok) throw new Error(`step ${step} rejected: ${result.reason.message}`);
    if (result.event === null) continue;
    states.push(store.getSchema());
    // 저장소 상태는 언제나 직렬화할 수 있어야 한다(값 검사가 빠지지 않았는지 확인).
    serializeJsonSchema(store.getSchema());
    serializeErd(store.getSchema());
  }
  const executed = states.length - 1;
  if (events.length !== executed) throw new Error(`events ${events.length} != steps ${executed}`);

  for (let i = executed; i > 0; i--) {
    if (store.undo() === null) throw new Error(`undo ${i} returned null`);
    // SPEC-AREA-001 §3.1·§12.1: 탭은 실행 취소와 무관하므로 view.subjectAreaId를 빼고 비교한다
    const diff = deepDiff(withoutTab(store.getSchema()), withoutTab(states[i - 1] as Schema));
    if (diff.length > 0) throw new Error(`undo to state ${i - 1}: ${diff.slice(0, 3).join('; ')}`);
  }
  if (store.undo() !== null) throw new Error('undo past the start');
  for (let i = 1; i <= executed; i++) {
    store.redo();
    // SPEC-AREA-001 §3.1·§12.1: 다시 실행도 탭을 되살리지 않는다
    const diff = deepDiff(withoutTab(store.getSchema()), withoutTab(states[i] as Schema));
    if (diff.length > 0) throw new Error(`redo to state ${i}: ${diff.slice(0, 3).join('; ')}`);
  }
  if (events.length !== executed * 3) throw new Error('missing undo/redo events');

  // 외부 교체: 처음 상태 저장소에 마지막 상태를 넣는다.
  const last = states[executed] as Schema;
  const fresh = createStore(start);
  const before = fresh.getSchema().tables;
  const text = (t: Schema['tables'][number]): string =>
    serializeJsonSchema({
      version: 1,
      tables: [t],
      relationships: [],
      groups: [],
      subjectAreas: [],
    });
  const lastById = new Map(last.tables.map((t) => [t.id, text(t)]));
  fresh.setSchema(last);
  const diff = deepDiff(fresh.getSchema(), last);
  if (diff.length > 0) throw new Error(`replace: ${diff.slice(0, 3).join('; ')}`);
  for (const t of before) {
    if (lastById.get(t.id) !== text(t)) continue;
    if (!fresh.getSchema().tables.includes(t)) {
      throw new Error(`replace lost identity of unchanged table ${t.id}`);
    }
  }
}

describe('명령 열 속성 시험 (실행 취소·다시 실행·외부 교체)', () => {
  it(`무작위 스키마 ${SEEDS.length}개 × 명령 ${STEPS}개: 실패 0`, () => {
    const failures: string[] = [];
    for (const seed of SEEDS) {
      try {
        runSeed(seed);
      } catch (error) {
        failures.push(`seed=0x${seed.toString(16)}: ${(error as Error).message}`);
      }
    }
    expect(failures).toEqual([]);
  });
});

describe('되풀이해 쓰는 .erd 직렬화기(createErdWriter)', () => {
  it('편집·이름 겹침·실행 취소마다 처음부터 쓴 글과 바이트까지 같다', () => {
    for (const seed of SEEDS) {
      const rng = createRng(seed);
      const store = createStore(randomSchema(seed));
      const write = createErdWriter();
      const check = (at: string): void => {
        const schema = store.getSchema();
        expect(write(schema), `seed ${seed} ${at}`).toBe(serializeErd(schema));
      };
      check('처음');
      for (let step = 0; step < STEPS; step++) {
        const command = randomCommand(store.getSchema(), rng, step);
        if (command !== null) store.execute(command);
        check(`편집 ${step}`);
        const { tables } = store.getSchema();
        if (tables.length > 1) {
          // 물리명이 겹치면 고치지 않은 다른 테이블의 참조 이름(`이름#2`)도 바뀐다
          const set = { physicalName: rng.pick(tables).physicalName };
          store.execute({ type: 'updateTable', tableId: rng.pick(tables).id, set });
          check(`이름 겹침 ${step}`);
        }
      }
      while (store.undo() !== null) check('실행 취소');
      while (store.redo() !== null) check('다시 실행');
    }
  });

  it('잘못된 값은 앞에서 쓴 적이 있어도 같은 오류로 거부한다', () => {
    const schema = createStore(randomSchema(SEEDS[0] as number)).getSchema();
    const write = createErdWriter();
    write(schema);
    const bad = { id: 'bad', physicalName: 'bad', columns: 3 } as unknown as Schema['tables'][0];
    const broken = { ...schema, tables: [...schema.tables, bad] };
    let expected = '';
    try {
      serializeErd(broken);
    } catch (error) {
      expected = (error as Error).message;
    }
    expect(expected).toContain(`$.tables[${schema.tables.length}].columns`);
    expect(() => write(broken)).toThrow(expected);
  });
});
