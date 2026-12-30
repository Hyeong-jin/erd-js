// SPEC-CANVAS-001 K31(2026-12-10 사용자 결정): 관계 잇기 도구의 종류 고르기 여섯(까마귀발 부모 : 자식). 놓는 곳의 뜻(connectCommand)은
// 고른 종류의 부모·자식 카디널리티와 식별 여부를 쓰고, 놓기 전 사전 검사(precheckChildColumns)와 자기 참조 규칙도 같은 식별 여부로 판정한다.
// 종류를 넘기지 않으면 첫 종류(1 : 0..N, 비식별)라 예전과 같다
import { describe, expect, it } from 'vitest';
import {
  CONNECT_PRESETS,
  DEFAULT_CONNECT_PRESET,
  connectCommand,
  type ConnectPreset,
} from '../../src/interaction/connect.js';
import { createStore } from '../../src/model/store.js';
import { connectSchema } from '../support/keyboard-schema.js';

const schema = connectSchema();

const expected: Record<
  ConnectPreset,
  { identifying: boolean; parentCardinality: string; childCardinality: string }
> = {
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
};

describe('K31 관계 종류 — 놓는 곳의 뜻', () => {
  it('종류 일곱이 이 차례이고 기본은 첫 종류(예전 고정 값)', () => {
    expect(Object.keys(CONNECT_PRESETS)).toEqual(Object.keys(expected));
    expect(DEFAULT_CONNECT_PRESET).toBe('oneToMany');
    expect(CONNECT_PRESETS.oneToMany).toEqual(expected.oneToMany);
  });

  for (const preset of Object.keys(expected) as ConnectPreset[]) {
    it(`${preset}: 테이블에 놓으면 그 종류의 관계 필드`, () => {
      const plan = connectCommand(
        schema,
        'A',
        { kind: 'table', tableId: 'C' },
        false,
        CONNECT_PRESETS[preset],
      );
      expect(plan).toEqual({
        command: {
          type: 'addRelationship',
          relationship: { parentTableId: 'A', childTableId: 'C', ...expected[preset] },
        },
        rejection: null,
      });
      // 명령이 실제로 받아들여진다(모델 규칙)
      const store = createStore(connectSchema());
      expect(store.execute(plan.command as NonNullable<typeof plan.command>).ok).toBe(true);
      const rel = store
        .getSchema()
        .relationships.find((r) => r.parentTableId === 'A' && r.childTableId === 'C');
      expect(rel).toMatchObject(expected[preset]);
    });
  }

  it('사전 검사는 고른 식별 여부를 받는다: 자식 PK 행은 비식별이면 규칙(새 FK 컬럼), 식별이면 그 컬럼을 고른다', () => {
    const drop = { kind: 'row', tableId: 'C', columnId: 'C.id' } as const;
    expect(connectCommand(schema, 'A', drop, false, CONNECT_PRESETS.oneToMany)).toEqual({
      command: {
        type: 'addRelationship',
        relationship: { parentTableId: 'A', childTableId: 'C', ...expected.oneToMany },
      },
      rejection: null,
    });
    const plan = connectCommand(schema, 'A', drop, false, CONNECT_PRESETS.identifying);
    expect(plan.rejection).toBeNull();
    expect(plan.command).toEqual({
      type: 'addRelationship',
      relationship: {
        parentTableId: 'A',
        childTableId: 'C',
        ...expected.identifying,
        childColumnIds: ['C.id'],
      },
    });
  });

  it('식별 종류를 같은 테이블에 놓으면(벗어났다 돌아옴) 명령 계층과 같은 identifyingSelf 거부', () => {
    for (const drop of [
      { kind: 'table', tableId: 'A' } as const,
      { kind: 'row', tableId: 'A', columnId: 'A.name' } as const,
    ]) {
      expect(connectCommand(schema, 'A', drop, true, CONNECT_PRESETS.identifying)).toEqual({
        command: null,
        rejection: {
          kind: 'identifyingSelf',
          message: 'A self-relationship of table "A" cannot be identifying',
        },
      });
    }
    // 벗어나지 않았으면 여전히 아무것도 하지 않는다
    expect(
      connectCommand(
        schema,
        'A',
        { kind: 'table', tableId: 'A' },
        false,
        CONNECT_PRESETS.identifying,
      ),
    ).toEqual({
      command: null,
      rejection: null,
    });
    // 비식별 종류의 자기 참조는 그대로 된다
    expect(
      connectCommand(schema, 'A', { kind: 'table', tableId: 'A' }, true, CONNECT_PRESETS.oneToOne)
        .command,
    ).toMatchObject({
      relationship: { parentTableId: 'A', childTableId: 'A', childCardinality: 'one' },
    });
  });
});
